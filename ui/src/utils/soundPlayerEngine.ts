/**
 * SoundPlayer engine — the ONE place that touches `$falcon.soundPlayer`.
 *
 * [2.1.0 REWRITE] Ported from BetterPenNcm `src/services/player/engine/soundplayer.js`
 * + `src/services/player/sound.js` (GPL-3.0, github.com/hxabcd/BetterPenNcm), the
 * same model PenMusic uses. Replaces the previous in-app engine stack
 * (native gst AudioBridge pipeline + silent-playback watchdog + PCM acquire/
 * release hand-shake + route watcher), which was four layers of patches over
 * a single problem: the speaker exposes one hw PCM, the firmware has no dmix,
 * and the runtime's own soundPlayer holds that PCM for the life of the
 * process. Any second pipeline in the same process is fighting the platform
 * player for the device — and losing. The only engine that never has to fight
 * is the platform player itself, so that is the only engine we keep. Output
 * routing (speaker / wired / Bluetooth) is the system's job; we no longer
 * touch amixer or bluealsa at all.
 *
 * Platform facts (verified on device by PenMusic's probe page and by our own
 * earlier builds):
 *  - `soundPlayer` is a process-wide singleton and its media events are
 *    broadcast for EVERY task in the system, so every event must be filtered
 *    by the uuid `playFile()` returned.
 *  - `stop()` emits both `mediaPlayerEndChanged` and
 *    `mediaPlayerEndWithErrorChanged`. Those echoes must not be taken as
 *    "the track finished" or a deliberate stop would trigger auto-advance.
 *  - `playFile(url, positionMs, rate, interruptPowerOff, reportPosition)`:
 *    the 5th argument MUST be true or no position/duration events arrive.
 *    Local `file://` and http(s) URLs are both accepted (it is a uridecodebin).
 *  - There is no pause(): pause is `stop()` + remembering the position; seek
 *    is `stop()` + `playFile(url, positionMs)` ("reopen").
 *  - Signal objects must be subscribed with `.on(cb)`; property assignment
 *    never fires. Callbacks run 20–25×/s, so they must stay trivial.
 */

const EVENTS = [
    'mediaPlayerPositionChanged',
    'mediaPlayerDurationChanged',
    'mediaPlayerEndChanged',
    'mediaPlayerEndWithErrorChanged'
];

/** Near-end tolerance separating "finished naturally" from "stopped". */
const NEAR_END_MS = 3000;
/** Events arriving this soon after our own stop() are echoes of that stop. */
const STOP_WINDOW_MS = 2000;

export type EngineEvent =
    | { type: 'started'; locator: string; session: number }
    | { type: 'position'; positionMs: number }
    | { type: 'duration'; durationMs: number }
    | { type: 'ended'; reason: 'natural' | 'interrupted'; positionMs: number; durationMs: number }
    | { type: 'error'; message: string; positionMs: number };

export interface OpenRequest {
    locator: string;
    positionMs?: number;
    rate?: number;
}

export const ENGINE_CAPABILITIES = Object.freeze({
    pause: 'stop' as const,
    seek: 'reopen' as const,
    rate: 'native' as const,
    volume: 'none' as const,
    route: 'none' as const
});

export interface EngineCapabilities {
    pause: string;
    seek: string;
    rate: string;
    volume: string;
    route: string;
}

/** The contract every playback backend implements (see `penMusicEngine.ts`). */
export interface PlayerEngine {
    on(listener: (event: EngineEvent) => void): () => void;
    open(req: OpenRequest): Promise<number>;
    stop(): Promise<void>;
    sessionId(): number;
    describe(): { id: string; capabilities: EngineCapabilities };
}

type Listener = (event: EngineEvent) => void;

function pickUuid(args: any[]): string {
    for (let i = 0; i < args.length; i += 1) {
        const value = args[i];
        if (typeof value === 'string' && /^[0-9a-f]{8,}$/.test(value)) return value;
    }
    return '';
}

function lastNum(args: any[]): number {
    for (let i = args.length - 1; i >= 0; i -= 1) {
        const n = Number(args[i]);
        if (isFinite(n)) return n;
    }
    return NaN;
}

let inst: any = null;
let instPromise: Promise<any> | null = null;
let wired = false;

/**
 * Resolve the platform SoundPlayer exactly the way BetterPenNcm does
 * (`sound.js`): `await import('soundPlayer')` → `new SoundPlayer()`. We used
 * to read `$falcon.soundPlayer` instead, which is undefined during the early
 * app start and must never be cached — that is exactly what produced
 * "找不到播放器" in 2.1.0 (init() ran before the runtime had attached the
 * global and the null stuck forever). The native module import is the
 * documented path and has no such window. `null` means truly unavailable.
 */
async function getInstance(): Promise<any> {
    if (inst) return inst;
    if (!instPromise) {
        instPromise = (async () => {
            try {
                const m: any = await import('soundPlayer');
                const M = (m && m.default) || m;
                const K = M.SoundPlayer || M;
                const created = typeof K === 'function' ? new K() : K;
                inst = created || null;
            } catch (error) {
                console.warn('[soundPlayerEngine] import soundPlayer failed:', String(error));
                inst = null;
            }
            return inst;
        })();
    }
    return instPromise;
}

/** Subscribe our handler to every media signal on the instance (idempotent). */
async function wire(onEvent: (name: string, args: any[]) => void): Promise<void> {
    const sp = await getInstance();
    if (!sp || wired) return;
    let ok = 0;
    for (const name of EVENTS) {
        const signal = sp[name];
        if (!signal || typeof signal.on !== 'function') continue;
        try {
            signal.on(function (this: any) {
                try {
                    // eslint-disable-next-line prefer-rest-params
                    onEvent(name, Array.prototype.slice.call(arguments));
                } catch (_) {
                    // Exceptions here pollute the framework's onAppError channel.
                }
            });
            wired = true;
            ok += 1;
        } catch (_) {
            // the next wire() will retry the unwired ones
        }
    }
    if (ok) {
        console.warn(`[soundPlayerEngine] subscribed ${ok}/${EVENTS.length} media signals`);
    }
}

function playFile(url: string, positionMs: number, rate: number): Promise<string> {
    return (async () => {
        const sp = await getInstance();
        if (!sp || typeof sp.playFile !== 'function') {
            throw new Error('soundPlayer unavailable');
        }
        const result: any = sp.playFile(url, positionMs, rate, true, true);
        const uuid = result && typeof result.then === 'function' ? await result : result;
        return String(uuid || '');
    })();
}

function stopPlayer(): Promise<void> {
    return (async () => {
        try {
            const sp = await getInstance();
            if (!sp || typeof sp.stop !== 'function') return;
            const result: any = sp.stop();
            if (result && typeof result.then === 'function') await result;
        } catch (_) {
            // stopping must never throw
        }
    })();
}

/**
 * Create the engine. Exactly one should exist per app (the platform object is
 * a singleton anyway); `musicPlayer.ts` owns it.
 */
export function createSoundPlayerEngine(): PlayerEngine {
    const listeners: Listener[] = [];
    let session = 0;
    let uuid = '';
    let lastPos = 0;
    let lastDur = 0;
    let expectingStopAt = 0;
    let closed = false;

    function emit(event: EngineEvent): void {
        if (closed) return;
        for (let i = 0; i < listeners.length; i += 1) {
            try {
                listeners[i](event);
            } catch (_) {
                // a listener bug must not break the others
            }
        }
    }

    /** Is this event about OUR task? (uuid matches; a missing uuid counts only
     *  while we hold a task). */
    function mine(args: any[]): boolean {
        const u = pickUuid(args);
        if (!u) return !!uuid;
        return !!uuid && u === uuid;
    }

    function onPlatformEvent(name: string, args: any[]): void {
        if (expectingStopAt && Date.now() - expectingStopAt < STOP_WINDOW_MS) {
            if (name === 'mediaPlayerEndChanged' || name === 'mediaPlayerEndWithErrorChanged') {
                return;
            }
        }

        if (name === 'mediaPlayerPositionChanged') {
            if (!mine(args)) return;
            const ms = lastNum(args);
            if (!isFinite(ms) || ms < 0) return;
            lastPos = ms;
            emit({ type: 'position', positionMs: ms });
            return;
        }

        if (name === 'mediaPlayerDurationChanged') {
            if (!mine(args)) return;
            const v = Math.round(lastNum(args) || 0);
            if (!(v > 0)) return;
            // Sanity window: only accept 0.5x–2x of a known duration (some
            // firmments report "remaining" here and would pin the bar full).
            if (lastDur && (v < lastDur * 0.5 || v > lastDur * 2)) return;
            lastDur = v;
            emit({ type: 'duration', durationMs: v });
            return;
        }

        if (name === 'mediaPlayerEndChanged') {
            if (!mine(args)) return;
            uuid = '';
            const natural = !lastDur || lastPos >= lastDur - NEAR_END_MS;
            emit({
                type: 'ended',
                reason: natural ? 'natural' : 'interrupted',
                positionMs: lastPos,
                durationMs: lastDur
            });
            return;
        }

        if (name === 'mediaPlayerEndWithErrorChanged') {
            if (!mine(args)) return;
            uuid = '';
            emit({
                type: 'error',
                message: String(args[args.length - 1] || '').slice(0, 120),
                positionMs: lastPos
            });
        }
    }

    void wire(onPlatformEvent);

    return {
        on(listener: Listener): () => void {
            listeners.push(listener);
            return () => {
                const i = listeners.indexOf(listener);
                if (i >= 0) listeners.splice(i, 1);
            };
        },

        /** Start playing. The old task is stopped first; `stop()`'s echo is
         *  swallowed inside the stop window so it cannot trigger auto-advance.
         *  Returns the session token (0 = superseded/closed). Resolves 0 when the
         *  platform player is unavailable. */
        async open(req: OpenRequest): Promise<number> {
            const sp = await getInstance();
            if (!sp) {
                console.warn('[soundPlayerEngine] open refused: soundPlayer unavailable');
                return 0;
            }
            const id = ++session;
            expectingStopAt = Date.now();
            uuid = '';
            await stopPlayer();
            if (closed) return 0;
            const u = await playFile(req.locator, req.positionMs || 0, req.rate || 1);
            if (closed) return 0;
            uuid = u || '';
            lastPos = req.positionMs || 0;
            lastDur = 0;
            expectingStopAt = 0;
            emit({ type: 'started', locator: req.locator, session: id });
            return id;
        },

        async stop(): Promise<void> {
            expectingStopAt = Date.now();
            uuid = '';
            await stopPlayer();
        },

        sessionId(): number {
            return session;
        },

        describe(): { id: string; capabilities: EngineCapabilities } {
            return { id: 'soundplayer', capabilities: ENGINE_CAPABILITIES };
        }
    };
}
