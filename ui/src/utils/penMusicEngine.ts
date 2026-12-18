/**
 * PenMusic engine — the second selectable playback backend.
 *
 * [2.1.44] Ported from PenMusic (https://github.com/yuzechen45/PenMusic @ 3ed2c89,
 * v1.9.5, MIT License, Copyright (c) 2026 yuzechen45). PenMusic plays by
 * piping `ffmpeg` into `aplay` and controlling the child process itself
 * (fork/kill, restart-from-offset for pause/seek/rate). Its native side is
 * ported verbatim to `jsapi/src/PenAudio/` and exposed as `sixi.PenAudio`.
 *
 * This file adapts that bridge to the same contract `soundPlayerEngine.ts`
 * implements (`on` / `open` / `stop` / `sessionId` / `describe`), so
 * `musicPlayer.ts` can switch between the two engines with a setting.
 *
 * Differences from the platform player worth knowing:
 *  - pause / resume / seek / rate are real operations on the bridge, but the
 *    player contract only uses `open()` / `stop()`, so pause is still a stop
 *    plus a remembered position (a reopen).
 *  - there are no push events: the bridge is polled every 250 ms with
 *    `getState()`, which is also where the native side reaps the child
 *    process and classifies how it exited.
 *  - end of stream is classified natively: `endReason === 'eos'` is a natural
 *    end; `'aborted'` means the pipeline died mid-track (Bluetooth gone,
 *    device busy) — reported as `interrupted`, never as "finished".
 */

import sixi from 'sixi';
import type { EngineEvent, OpenRequest, PlayerEngine } from './soundPlayerEngine';

/** Poll period for `getState()`. 250 ms is PenMusic's own cadence. */
const POLL_MS = 250;
/** Position tolerance for treating a silent exit as "played to the end". */
const END_TOLERANCE_MS = 1500;

export const PENMUSIC_CAPABILITIES = Object.freeze({
    pause: 'stop',
    seek: 'reopen',
    rate: 'native',
    volume: 'none',
    route: 'bridge'
});

function getBridge(): any {
    const mod: any = sixi as any;
    const bridge = mod && mod.PenAudio;
    if (!bridge || typeof bridge.play !== 'function') return null;
    return bridge;
}

/** `file:///a/b.mp3` -> `/a/b.mp3`; http(s) locators are passed through. */
function toFsPath(locator: string): string {
    if (locator.indexOf('file://') === 0) {
        const raw = locator.slice(7);
        try {
            return decodeURI(raw);
        } catch (_) {
            return raw;
        }
    }
    return locator;
}

/**
 * Create the engine. Same shape as `createSoundPlayerEngine()`; `musicPlayer.ts`
 * owns the instance and only one engine is active at a time.
 */
export function createPenMusicEngine(): PlayerEngine {
    const listeners: Array<(event: EngineEvent) => void> = [];
    let session = 0;
    let generation = 0;
    let timer: any = null;
    let lastPosMs = 0;
    let lastDurMs = 0;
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

    function stopPolling(): void {
        if (timer !== null) {
            try {
                clearInterval(timer);
            } catch (_) {
                // ignore
            }
            timer = null;
        }
    }

    async function tick(gen: number): Promise<void> {
        if (closed || gen !== generation) return;
        const bridge = getBridge();
        if (!bridge || typeof bridge.getState !== 'function') return;
        let state: any = null;
        try {
            state = await bridge.getState();
        } catch (_) {
            return;
        }
        if (closed || gen !== generation) return;
        if (!state) return;

        const pos = Number(state.position);
        const dur = Number(state.duration);
        if (isFinite(pos) && pos >= 0) {
            const ms = Math.round(pos * 1000);
            if (ms !== lastPosMs) {
                lastPosMs = ms;
                emit({ type: 'position', positionMs: ms });
            }
        }
        if (isFinite(dur) && dur > 0) {
            const ms = Math.round(dur * 1000);
            if (ms !== lastDurMs) {
                lastDurMs = ms;
                emit({ type: 'duration', durationMs: ms });
            }
        }

        const playing = state.playing === true;
        const paused = state.paused === true;
        const reason = String(state.endReason || '');

        // Mid-track abort: the native side leaves the bridge paused at the
        // current offset and sets `endReason = "aborted"`.
        if (paused && reason === 'aborted') {
            stopPolling();
            emit({
                type: 'ended',
                reason: 'interrupted',
                positionMs: lastPosMs,
                durationMs: lastDurMs
            });
            return;
        }
        if (playing || paused) return;

        // Child process gone without an explicit stop: classify how it ended.
        stopPolling();
        const natural = reason === 'eos'
            || (!reason && lastDurMs > 0 && lastPosMs >= lastDurMs - END_TOLERANCE_MS);
        if (natural) {
            emit({
                type: 'ended',
                reason: 'natural',
                positionMs: lastPosMs,
                durationMs: lastDurMs
            });
            return;
        }
        const message = String(state.error || '');
        emit({
            type: 'ended',
            reason: 'interrupted',
            positionMs: lastPosMs,
            durationMs: lastDurMs
        });
        if (message) {
            emit({ type: 'error', message: message.slice(0, 120), positionMs: lastPosMs });
        }
    }

    function startPolling(gen: number): void {
        stopPolling();
        let busy = false;
        timer = setInterval(() => {
            if (busy || closed || gen !== generation) return;
            busy = true;
            tick(gen).catch(() => { /* polling must never throw */ }).then(() => {
                busy = false;
            });
        }, POLL_MS);
    }

    return {
        on(listener: (event: EngineEvent) => void): () => void {
            listeners.push(listener);
            return () => {
                const i = listeners.indexOf(listener);
                if (i >= 0) listeners.splice(i, 1);
            };
        },

        /** Start playing; throws when the native pipeline refuses to start so
         *  the caller can try the next candidate locator. */
        async open(req: OpenRequest): Promise<number> {
            const bridge = getBridge();
            if (!bridge) {
                throw new Error('PenMusic 引擎不可用');
            }
            const id = ++session;
            const gen = ++generation;
            stopPolling();
            const path = toFsPath(req.locator);
            const startSec = Math.max(0, req.positionMs || 0) / 1000;
            const rate = req.rate || 1;
            const ok = await bridge.play(path, String(startSec), String(rate));
            if (closed || gen !== generation) return 0;
            if (ok === false) {
                let message = '';
                try {
                    const st = await bridge.getState();
                    message = String((st && st.error) || '');
                } catch (_) {
                    // fall through to the generic message
                }
                throw new Error(message || 'PenMusic 引擎启动失败');
            }
            lastPosMs = Math.round(startSec * 1000);
            lastDurMs = 0;
            emit({ type: 'started', locator: req.locator, session: id });
            startPolling(gen);
            return id;
        },

        async stop(): Promise<void> {
            generation += 1;
            stopPolling();
            const bridge = getBridge();
            if (!bridge || typeof bridge.stop !== 'function') return;
            try {
                await bridge.stop();
            } catch (_) {
                // stopping must never throw
            }
        },

        sessionId(): number {
            return session;
        },

        describe(): { id: string; capabilities: typeof PENMUSIC_CAPABILITIES } {
            return { id: 'penmusic', capabilities: PENMUSIC_CAPABILITIES };
        }
    };
}
