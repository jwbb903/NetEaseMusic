/**
 * [RECOVERED] ui/src/utils/musicPlayer.ts
 *
 * PulseBox v1.6.56. The source tree was lost between v1.6.39 and v1.6.56; this
 * file is the surviving v1.6.39 source plus every delta proven by the shipped
 * bytecode `musicPlayer-681e9f9c.js.bin` (QuickJS, bytecode version 1).
 *
 * Evidence: amr_recovery/disasm/musicPlayer-681e9f9c.txt
 *   308 atoms, 108 functions, 9 value exports, bytecode version 1.
 *
 * Ground truth order used (see RECONSTRUCTION_RULES.md §2):
 *   opcodes > string literals > property names > surviving v1.6.39 source >
 *   sibling modules > native layer (amr_recovery/native/FINDINGS.md).
 *
 * Confidence markers used inline:
 *   [RECOVERED] exact  - opcode / string-literal / property-name evidence
 *   [INFERRED]         - behaviour certain, identifier chosen by this recovery
 *   [GUESS]            - structural guess, must be verified against the device
 *
 * ---------------------------------------------------------------------------
 * Mangled -> chosen name
 * ---------------------------------------------------------------------------
 * Only names that are NOT property names are mangled. Every `obj.foo`, class
 * field and `define_method`/`define_field` operand below is byte-exact, so the
 * whole public surface (`setForeground`, `appendNextTrack`, `activeCandidates`,
 * `BACKGROUND_QUEUE_TARGET`, …) is verbatim from the bytecode.
 *
 *   module helper l  -> trimText                     (String(x||'').replace)
 *   module helper h  -> parseLrcTimestamp
 *   module helper d  -> isCjkCodePoint
 *   module helper y  -> expandWordTimings
 *   module helper g  -> measureTextWidth
 *   module helper p  -> countWrappedLines
 *   module helper f  -> parseLyricContent
 *   module helper P  -> isBackgroundPlaybackEnabled
 *   module helper b  -> loadBackgroundPlaybackSetting
 *   module helper S  -> setBackgroundPlaybackEnabled
 *   module helper A  -> stopLeftoverAudio
 *   module let    v  -> _backgroundPlaybackEnabled  (init true  : !0)
 *   module let    M  -> _preferAudioBridge          (init false : !1)
 *   module const  k  -> PLAYER_STATE_KEY            atom[38]
 *   module const  m  -> BACKGROUND_PLAYBACK_KEY     atom[39]
 *   module const  B  -> LYRIC_TIME_OFFSET           atom[106], 0.2
 *   module const  T  -> shellInstance
 *   module const  x  -> audioBridgeInstance
 *   module const  u  -> LRC_TIME_RE                 atom[37]
 *   module const  I  -> MusicPlayerService
 *   module const  R  -> musicPlayer
 *   module const  w  -> backgroundPlayback          (the Object.freeze bundle)
 *
 *   musicApi import r -> reportNeteasePlayback       [GUESS]  `/scrobble` caller
 *   musicApi import m -> musicConfig                 [INFERRED] has `.load()`
 *   musicApi import g -> getNeteaseSession           [INFERRED] returns {cookie}
 *   musicApi import N -> NETEASE_QUALITY_OPTIONS     [RECOVERED] `.find`/`.code`/`.level`
 *   musicApi import a -> getNeteaseSourceId          [GUESS]  5th resolver arg, 1 arg (mid)
 *   musicApi import b -> getSongUrlInfo              [RECOVERED] (mid, quality, source, forceStandard)
 *   musicApi import c -> getLyric                    [RECOVERED] (mid, source)
 *   musicService import s -> storage
 *
 *   export L -> LYRIC_TIME_OFFSET                (fullscreenPlayer adds it to word start times)
 *   export m -> musicPlayer                      (every page)
 *   export i -> isBackgroundPlaybackEnabled      (app.js onHide)
 *   export l -> loadBackgroundPlaybackSetting    (app.js onLaunch, settingsPage)
 *   export s -> stopLeftoverAudio                (app.js onLaunch when background playback is off)
 *   export c -> setBackgroundPlaybackEnabled     (settingsPage toggleBackgroundPlayback)
 *   export d -> backgroundPlayback bundle        (app.js reads `.setPreferAudioBridge`)
 *   export a -> measureTextWidth                 [GUESS] only consumed by fullscreenPlayer
 *   export b -> countWrappedLines                [GUESS] only consumed by fullscreenPlayer
 *
 * `measureTextWidth`/`countWrappedLines` are the only two helpers in the module
 * that are never referenced internally (they form a closed pair), which is why
 * they are the best candidates for the two otherwise-unattributable exports
 * `a` and `b` that fullscreenPlayer imports. [GUESS]
 *
 * `getNeteaseSourceId` is the 5th positional argument handed to the native
 * resolver (`appendNextTrack(url, mid, level, apiBase, cookie, <sourceId>)`);
 * its exact musicApi implementation was not recovered here. [GUESS]
 *
 * What could not be recovered: the original identifier names (mangled), all
 * TypeScript types (erased), and the exact musicApi identities of the two
 * imports marked [GUESS].
 */

import sixi from 'sixi';
import {
    getSongUrlInfo,
    getLyric,
    isCreditLine,
    NETEASE_QUALITY_OPTIONS,
    getNeteaseSession,
    getNeteaseSourceId,
    reportNeteasePlayback
} from './musicApi';
import { storage, saveLocalTrackDuration } from './musicService';
import {
    AUDIO_OUTPUT_DEVICE_KEY,
    AudioRouteEvent,
    connectBluetoothHeadset,
    getBluetoothAudioPolicy,
    isBluetoothDeviceName,
    startAudioRouteMonitor
} from './bluetoothAudio';
import { musicConfig } from './musicConfig';
import { createMediaKeyController } from './mediaKeys';
import { createSleepTimer } from './sleepTimer';

const PLAYER_STATE_KEY = 'player_last_state';

/** Endless feeds keep appending; past this length the played head is dropped.
 *
 *  Each entry can carry a resolved `streamUrl` and the whole lyric text, so an
 *  unbounded 私人FM queue was the app's largest long-lived allocation. */
const MAX_QUEUE_LENGTH = 120;

/** Tracks kept before the current one when the head is trimmed, so 上一首 still
 *  has somewhere to go. */
const QUEUE_KEEP_BEFORE = 20;
/**
 * [NetEaseMusic] Diagnostics that must reach the device log.
 *
 * Measured on the pen: the runtime's log file (`/userdata/applog/DictPen_*.log`,
 * the stdout of `/usr/bin/miniapp`) records `console.warn` and `console.error`
 * ONLY — `console.log` is silently dropped (0 occurrences vs 10,784 `console.warn`
 * in one capture). Every `[MP]` line was therefore invisible on the device, which
 * is why a request storm (544 `/api/song/enhance/player/url/v1` calls in a single
 * minute) went unnoticed for so long. All player diagnostics go through here.
 */
function mpLog(...args: any[]): void {
    // The on-device log writer (DictPen_*.log) only records the FIRST argument
    // of console.warn, so multi-arg calls came out truncated ("pcm state =" with
    // no value). Join into one string.
    const line = args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
    console.warn(line);
}

const BACKGROUND_PLAYBACK_KEY = 'background_playback_enabled';

/** [NetEaseMusic] Setting: tear the audio device down before every play.
 *
 * Symptom it addresses: "在某个时刻播放不了音乐", no error anywhere. On this device
 * there is a single `/usr/bin/miniapp` runtime process hosting every miniapp and it
 * keeps `/dev/snd/pcmC1D0p` open for its whole lifetime (verified with
 * `ls -l /proc/<pid>/fd`), so "a process is occupying the sound card" cannot be
 * fixed by killing a process — the only process holding a PCM device IS the runtime
 * that runs this app. What does go stale is the GStreamer pipeline inside that
 * process: the previous track's sink stays attached and the next `play()` silently
 * produces nothing. Releasing the device first (stopAudio + soundPlayer.stop) hands
 * it back cleanly, which is the safe equivalent of the requested "每次播放之前杀进程".
 * Default on; it is a no-op when nothing is playing. */
const RELEASE_AUDIO_KEY = 'release_audio_before_play';

// [RECOVERED] atom[37]; global flag `g` is part of the RegExp construction.
const LRC_TIME_RE = /\[(\d{2}:\d{2}(?:[.:]\d{1,3})?)\]/g;

export interface PlayableTrack {
    name: string;
    path: string;
    size: number;
    artist?: string;
    alias?: string;
    cover?: string;
    lyricText?: string;
    streamUrl?: string;
    streamFallbackUrls?: string[];
    streamQuality?: string;
    forceStandardStream?: boolean;
    sourceId?: string;
    duration?: number;
    sourceType?: 'local' | 'stream';
}

export type DownloadedTrack = PlayableTrack;

/** [RECOVERED] per-character word timing produced by `expandWordTimings`. */
export interface ParsedWordTiming {
    text: string;
    startTime: number;
    endTime: number;
}

export interface ParsedLyricLine {
    time: number;
    text: string;
    translation?: string;
    wordTimings?: ParsedWordTiming[];
}

export type PlayMode = 'list_loop' | 'list_seq' | 'single' | 'shuffle';

export interface PlayerState {
    currentTrack: PlayableTrack | null;
    isPlaying: boolean;
    position: number;
    duration: number;
    lyricLines: ParsedLyricLine[];
    currentLyricIndex: number;
    error: string;
    playMode: PlayMode;
    playlist: PlayableTrack[];
    playlistIndex: number;
}

const shellInstance = (sixi as any).Shell;
const audioBridgeInstance = (sixi as any).AudioBridge;
export const LYRIC_TIME_OFFSET = 0.2;

// ---------------------------------------------------------------------------
// module-level background-playback flag (bytecode `v`, init !0 === true)
// ---------------------------------------------------------------------------

// [FIXED 1.0.87] Default OFF: the speaker is a single hw PCM with no mixer, so
// a backgrounded pipeline blocks the system music player — its one open attempt
// fails with EBUSY and it never retries. Users can still opt in via settings.
let _backgroundPlaybackEnabled = false;
let _releaseAudioBeforePlay = true;
// 蓝牙音频标志：非 default 设备时优先使用 AudioBridge (bytecode `M`, init false)
// [FIXED 1.0.90] Bridge-first. The runtime's $falcon.soundPlayer native player
// keeps the hw PCM open even after stop() (observed on-device: state RUNNING,
// owner = our own pid, minutes after pause) and exposes no close/release, so
// every soundPlayer playback permanently blocks the home-screen system player.
// Our gst bridge closes the device in stopAudio() (verified), so it is now the
// DEFAULT engine; the platform player is only a fallback when the bridge fails
// to start. Routing (bluetooth etc.) is still done via setAudioDevice().
let _preferAudioBridge = true;

// ---------------------------------------------------------------------------
// lyric helpers (top-level functions l/h/d/y/g/p/f)
// ---------------------------------------------------------------------------

/** [RECOVERED] `l` — atom[0] `^\s+|\s+$`, non-global: first match only. */
function trimText(value: any): string {
    return String(value || '').replace(/^\s+|\s+$/, '');
}

/** [RECOVERED] `h` — `mm:ss[.:]mmm` -> seconds; 0 when unparsable. */
function parseLrcTimestamp(raw: any): number {
    const match = String(raw).match(/^(\d{2}):(\d{2})(?:[.:](\d{1,3}))?$/);
    if (!match) return 0;
    let ms = match[3] || '0';
    while (ms.length < 3) ms += '0';
    if (ms.length > 3) ms = ms.substring(0, 3);
    return Number(match[1]) * 60 + Number(match[2]) + Number(ms) / 1000;
}

/** [RECOVERED] `d` — CJK / fullwidth code-point ranges, exact bounds. */
function isCjkCodePoint(code: number): boolean {
    return (code >= 11904 && code <= 40959)
        || (code >= 44032 && code <= 55215)
        || (code >= 63744 && code <= 64255)
        || (code >= 65072 && code <= 65103)
        || (code >= 65280 && code <= 65376)
        || (code >= 65504 && code <= 65510);
}

/** [RECOVERED] `y` — expands karaoke word spans into per-character timings. */
function expandWordTimings(lines: any[]): ParsedWordTiming[] {
    const out: ParsedWordTiming[] = [];
    lines.forEach((line) => {
        const chars = Array.from(String(line.text || ''));
        if (chars.length <= 1) {
            out.push(line);
            return;
        }
        const weights = chars.map((ch: string) => {
            const code = ch.codePointAt(0) || 0;
            if (isCjkCodePoint(code)) return 1;
            if (/[0-9a-zA-Z]/.test(ch)) return 0.55;
            if (/\s/.test(ch)) return 0.18;
            return 0.3;
        });
        const total = weights.reduce((sum: number, w: number) => sum + w, 0) || chars.length;
        const span = Math.max(0, line.endTime - line.startTime);
        let cursor = line.startTime;
        chars.forEach((ch: string, index: number) => {
            const end = index === chars.length - 1 ? line.endTime : cursor + span * (weights[index] / total);
            out.push({
                text: ch,
                startTime: cursor,
                endTime: Math.max(end, cursor)
            });
            cursor = end;
        });
    });
    return out;
}

/** [RECOVERED] `g` — weighted width of `text` at the given font size. */
export function measureTextWidth(text: any, fontSize: number): number {
    let width = 0;
    Array.from(String(text || '')).forEach((ch: string) => {
        const code = ch.codePointAt(0) || 0;
        if (isCjkCodePoint(code)) {
            width += fontSize;
            return;
        }
        if (/\s/.test(ch)) {
            width += 0.32 * fontSize;
            return;
        }
        if (/[0-9a-zA-Z]/.test(ch)) {
            width += 0.55 * fontSize;
            return;
        }
        width += 0.5 * fontSize;
    });
    return width;
}

/** [RECOVERED] `p` — number of wrapped lines for `text` at width `maxWidth`. */
export function countWrappedLines(text: any, fontSize: number, maxWidth: number): number {
    let lines = 1;
    let used = 0;
    Array.from(String(text || '')).forEach((ch: string) => {
        const width = measureTextWidth(ch, fontSize);
        if (used > 0 && used + width > maxWidth) {
            lines += 1;
            used = width;
            return;
        }
        used += width;
    });
    return lines;
}

/** [RECOVERED] `f` — full LRC parser (plain, timestamped and karaoke lines). */
function parseLyricContent(content: any): ParsedLyricLine[] {
    if (!content) return [];
    const parsed: any[] = [];
    content.split('\n').forEach((rawLine: any) => {
        const line = String(rawLine || '');
        if (!trimText(line) || isMetaOrCredit(line)) return;

        const karaoke = parseKaraokeLine(line);
        if (karaoke) {
            parsed.push(karaoke);
            return;
        }

        const text = cleanLyricLine(line) || '...';
        Array.from(line.matchAll(new RegExp(LRC_TIME_RE.source, 'g'))).forEach((match: any) => {
            parsed.push({ time: parseLrcTimestamp(match[1]), text });
        });
    });

    if (!parsed.length) {
        // [RECOVERED] fallback: untimed lyrics get 3-second synthetic stamps.
        let counter = 0;
        content.split('\n').forEach((rawLine: any) => {
            const text = trimText(rawLine);
            if (text) {
                parsed.push({ time: 3 * counter, text });
                counter += 1;
            }
        });
    }

    parsed.sort((a, b) => a.time - b.time);

    const merged: any[] = [];
    parsed.forEach((line) => {
        const previous = merged[merged.length - 1];
        if (previous && Math.abs(previous.time - line.time) < 0.12) {
            if (line.text === previous.text) return;
            if (previous.translation) return;
            previous.translation = line.text;
            return;
        }
        merged.push({ time: line.time, text: line.text, wordTimings: line.wordTimings });
    });
    return merged;
}

/** [RECOVERED] metadata / credit lines are dropped before parsing. */
function isMetaOrCredit(rawLine: string): boolean {
    if (/^\[(ti|ar|al|by|offset):/.test(rawLine)) return true;
    const text = trimText(
        rawLine
            .replace(/^\[\d+,\d+\]/, '')
            .replace(/\(\d+,\d+,\d+\)/, '')
            .replace(LRC_TIME_RE, '')
            .replace(/<[^>]+>/, '')
    );
    // Shared with `mergeLyrics()` — see the note on `isCreditLine`.
    return isCreditLine(text);
}

/** [RECOVERED] strips timestamp/tag noise from a plain lyric line. */
function cleanLyricLine(rawLine: string): string {
    return trimText(
        rawLine
            .replace(/^\[\d+,\d+\]/, '')
            .replace(/\(\d+,\d+,\d+\)/, '')
            .replace(LRC_TIME_RE, '')
            .replace(/<[^>]+>/, '')
    );
}

/**
 * [RECOVERED] karaoke line: `[startMs,endMs](w,d,0)text...`.
 * Returns `{ time, text, wordTimings }` or `null` when the shape does not match.
 */
function parseKaraokeLine(rawLine: string): ParsedLyricLine | null {
    const head = rawLine.match(/^\[(\d+),(\d+)\](.*)$/);
    if (!head) return null;
    const spans: any[] = [];
    const spanRe = /\((\d+),(\d+),\d+\)([^()]*)/g;
    let match: any;
    while ((match = spanRe.exec(head[3])) !== null) {
        const text = match[3];
        if (!text) continue;
        const start = Number(match[1]) / 1000;
        const end = Number(match[2]) / 1000;
        if (!isFinite(start) || !isFinite(end) || end < 0) continue;
        spans.push({ text, startTime: start, endTime: start + end });
    }
    if (!spans.length) return null;
    const timings = expandWordTimings(spans);
    return {
        time: Number(head[1]) / 1000,
        text: timings.map((timing) => timing.text).join(''),
        wordTimings: timings
    };
}

// ---------------------------------------------------------------------------
// module-level background playback setting (bytecode P / b / S / A)
// ---------------------------------------------------------------------------

/** [RECOVERED] `P` — returns the module flag `v`. */
export function isBackgroundPlaybackEnabled(): boolean {
    return _backgroundPlaybackEnabled;
}

/** [RECOVERED] `b` — async load; accepts only booleans. */
export async function loadBackgroundPlaybackSetting(): Promise<boolean> {
    try {
        const stored = await storage.get(BACKGROUND_PLAYBACK_KEY);
        if (typeof stored === 'boolean') {
            _backgroundPlaybackEnabled = stored;
        }
    } catch (error) {
        mpLog('[MusicPlayerService] background playback load error:', error);
    }
    return _backgroundPlaybackEnabled;
}

/** [RECOVERED] `S` — async save; in-memory value is updated before persisting. */
export async function setBackgroundPlaybackEnabled(enabled: any): Promise<void> {
    _backgroundPlaybackEnabled = !!enabled;
    try {
        await storage.set(BACKGROUND_PLAYBACK_KEY, _backgroundPlaybackEnabled);
    } catch (error) {
        mpLog('[MusicPlayerService] background playback save error:', error);
    }
}

/** [NetEaseMusic] Load / save the `播放前释放音频` toggle. */
export async function loadReleaseAudioSetting(): Promise<boolean> {
    try {
        const stored = await storage.get(RELEASE_AUDIO_KEY);
        if (typeof stored === 'boolean') {
            _releaseAudioBeforePlay = stored;
        }
    } catch (error) {
        mpLog('[MusicPlayerService] release audio load error:', error);
    }
    return _releaseAudioBeforePlay;
}

export async function setReleaseAudioBeforePlay(enabled: any): Promise<void> {
    _releaseAudioBeforePlay = !!enabled;
    try {
        await storage.set(RELEASE_AUDIO_KEY, _releaseAudioBeforePlay);
    } catch (error) {
        mpLog('[MusicPlayerService] release audio save error:', error);
    }
}

/** Hand the sound card back before starting a new stream.
 *
 * Stops both playback paths (the native bridge and `$falcon.soundPlayer`) and waits
 * briefly for the sink to reach NULL. Never kills anything: see `RELEASE_AUDIO_KEY`. */
export async function releaseAudioDevice(): Promise<void> {
    // [FIXED] 1.0.85 — explicit device hand-over with the native bridge.
    // Before: stopAudio() + soundPlayer.stop() + a FIXED 80 ms sleep, then
    // open our sink. The speaker is one hw PCM with no dmix, so if the
    // platform sink was still PREPARED after those 80 ms we opened onto EBUSY
    // (every pipeline attempt failing with "state change failed"). The
    // native release now polls the kernel's PCM status until it is really
    // closed, and whatever state it ends in is logged — that is the fact that
    // was missing whenever the system player refused to play after us.
    let pcmState = '';
    try {
        const bridge = (sixi as any).AudioBridge;
        if (bridge && typeof bridge.stopAudio === 'function') {
            bridge.stopAudio();
        }
        if (bridge && typeof bridge.releaseAudioDevice === 'function') {
            pcmState = String(bridge.releaseAudioDevice() || '');
        }
    } catch (_) { /* no bridge */ }
    try {
        const player = ($falcon as any)?.soundPlayer;
        if (player && typeof player.stop === 'function') {
            player.stop();
        }
    } catch (_) { /* no platform player */ }
    await new Promise<void>((resolve) => setTimeout(resolve, 80));
    // The platform player's stop is asynchronous and may have re-opened the
    // device in the meantime; take a second native reading so the log reflects
    // the final owner of the PCM, not an intermediate one.
    try {
        const bridge = (sixi as any).AudioBridge;
        if (bridge && typeof bridge.getAudioDeviceState === 'function') {
            pcmState = String(bridge.getAudioDeviceState() || pcmState);
        }
    } catch (_) { /* no bridge */ }
    if (pcmState) {
        mpLog('[MP] audio device released, pcm state =', pcmState);
    }
}

/** Wait for the speaker PCM to be free before we open our own sink. */
export async function acquireAudioDevice(): Promise<string> {
    try {
        const bridge = (sixi as any).AudioBridge;
        if (bridge && typeof bridge.acquireAudioDevice === 'function') {
            const state = String(bridge.acquireAudioDevice() || '');
            mpLog('[MP] audio device acquire, pcm state =', state);
            return state;
        }
    } catch (_) { /* no bridge */ }
    return '';
}

/** Which PIDs hold an ALSA PCM device — diagnostics for a stuck sink. */
async function logAudioDeviceHolders(tag: string): Promise<void> {
    try {
        const output = String(await shellInstance.exec(
            'for p in /proc/[0-9]*; do ls -l $p/fd 2>/dev/null | grep -q "/dev/snd/pcm" '
            + '&& echo "${p#/proc/}"; done'
        ) || '');
        mpLog('[MP] audio holders', tag, JSON.stringify(output.trim()));
    } catch (error) {
        mpLog('[MP] audio holders probe failed:', String(error));
    }
}

/** Make sure the codec actually routes audio to a transducer.
 *
 * Measured on the pen while a track was decoding normally
 * (`[MP] tick {"position":35.2,"duration":163.03,"isPlaying":true,
 * "bridgePlaying":true}`) and yet nothing came out of the speaker:
 *
 *     $ amixer -c 0 sget 'Playback Path'
 *     Item0: 'OFF'
 *
 * rk817-codec keeps its mixer route in `Playback Path`; the platform parks it on
 * OFF when a stream closes and nothing puts it back, so the next `play()` decodes
 * into a dead route — the classic "某一时刻突然没声音" with no error anywhere. Only
 * an OFF route is corrected here: RCV/SPK/HP/BT are left alone so headphones and
 * Bluetooth keep working. */
/** Where the user wants sound to go. `auto` keeps whatever route the
 *  platform/Bluetooth already selected and only repairs an OFF route (the
 *  historical behaviour); the other two pin the mixer route explicitly. */
export type WiredOutputMode = 'auto' | 'speaker' | 'wired';

const WIRED_OUTPUT_KEY = 'wired_output_mode';
let wiredOutputMode: WiredOutputMode = 'auto';

export function setWiredOutputMode(mode: WiredOutputMode): void {
    wiredOutputMode = mode;
}

export function getWiredOutputMode(): WiredOutputMode {
    return wiredOutputMode;
}

/** Mixer value for `Playback Path` that matches the chosen mode, or '' to leave
 *  the route alone. */
function routeForMode(mode: WiredOutputMode): string {
    if (mode === 'speaker') return 'SPK';
    if (mode === 'wired') return 'HP';
    return '';
}

async function readPlaybackPath(): Promise<string> {
    return String(await shellInstance.exec(
        'amixer -c 0 sget \'Playback Path\' 2>/dev/null | tail -1'
    ) || '').trim();
}

async function ensureSpeakerRoute(): Promise<void> {
    try {
        const current = await readPlaybackPath();
        if (!current) {
            return; // amixer missing: nothing we can do, do not spam logs
        }
        const wanted = routeForMode(wiredOutputMode);
        if (wanted) {
            // Pinned: only act when the route is not already the pinned one, so a
            // headset unplugged/replugged by the platform does not fight us every
            // tick. Bluetooth is a separate sink (bluealsa), not a `Playback Path`.
            if (current.indexOf("'" + wanted + "'") < 0) {
                await shellInstance.exec(
                    'amixer -c 0 sset \'Playback Path\' ' + wanted + ' 2>/dev/null'
                );
                mpLog('[MP] audio route pinned ->', wanted);
            }
            return;
        }
        if (current.indexOf("'OFF'") < 0) {
            return;
        }
        await shellInstance.exec('amixer -c 0 sset \'Playback Path\' SPK 2>/dev/null');
        const after = await readPlaybackPath();
        mpLog('[MP] audio route was OFF ->', JSON.stringify(after));
    } catch (error) {
        mpLog('[MP] audio route check failed:', String(error));
    }
}

/** [RECOVERED] `A` — best-effort native stop, used on app launch. */
export function stopLeftoverAudio(): void {
    try {
        const bridge = (sixi as any).AudioBridge;
        if (bridge && typeof bridge.stopAudio === 'function') {
            bridge.stopAudio();
        }
    } catch (error) {
        mpLog('[MusicPlayerService] leftover audio stop error:', error);
    }
}

/** [RECOVERED] standalone setter, exported on its own and inside the bundle. */
export function setPreferAudioBridge(prefer: boolean) {
    _preferAudioBridge = prefer;
}

// ---------------------------------------------------------------------------
// the service
// ---------------------------------------------------------------------------

class MusicPlayerService {
    // [RECOVERED] exact static field (bytecode `define_field BACKGROUND_QUEUE_TARGET`).
    private static readonly BACKGROUND_QUEUE_TARGET = 3;

    private listeners: Map<string, Function[]> = new Map();
    private progressTimer: number | null = null;
    private lastSeekPosition: number | null = null;
    private lastSeekAt = 0;
    private isNextTrackPrefetching = false;
    /** Last prefetch target, so a stuck playhead cannot refetch every tick.
     *  The tick calls `prefetchNextTrack()` on every 480 ms pass while the
     *  playhead sits inside the last 50 s, and the anti-thrash guard lets the
     *  queue advance only once per 1.5 s — without this key that combination
     *  produced ~9 stream-URL requests per second on the device. */
    private lastPrefetchKey = '';

    /** [NetEaseMusic] Private-FM support.
     *
     * FM is an endless radio: the queue must grow instead of stopping at the end
     * of the 12 tracks that happened to be fetched. The page installs this hook
     * when playback starts from the FM feed and `setPlaylist()` clears it, so a
     * normal album/playlist queue can never be silently extended. */
    private queueExtender: (() => Promise<PlayableTrack[]>) | null = null;
    private isQueueExtending = false;
    /** Counts progress ticks between `Playback Path` re-checks (see ensureSpeakerRoute). */
    private routeCheckTicks = 0;

    /** Load the pinned wired-output preference. Called once from `init()`. */
    private async loadWiredOutputMode(): Promise<void> {
        try {
            const saved = String((await storage.get(WIRED_OUTPUT_KEY)) || 'auto');
            if (saved === 'speaker' || saved === 'wired' || saved === 'auto') {
                wiredOutputMode = saved;
                if (saved !== 'auto') {
                    void ensureSpeakerRoute();
                }
            }
        } catch (error) {
            mpLog('[MP] wired output mode load failed:', String(error));
        }
    }

    /** Persist and apply the wired-output preference. */
    async setWiredOutput(mode: WiredOutputMode): Promise<void> {
        setWiredOutputMode(mode);
        try {
            await storage.set(WIRED_OUTPUT_KEY, mode);
        } catch (error) {
            mpLog('[MP] wired output mode save failed:', String(error));
        }
        await ensureSpeakerRoute();
    }

    /** Consecutive auto-advances where the track died almost instantly.
     *
     * Measured on device: with a dead sink (`Playback Path` = OFF) every track
     * reports end-of-stream at position ~0, so the tick advances, the next track
     * dies the same way, and the loop runs at the 1.5 s anti-thrash cadence — one
     * minute of that produced 544 `/api/song/enhance/player/url/v1` calls. Three
     * instant failures in a row means the output path is broken, not the songs, so
     * playback stops and says so instead of grinding through the queue. */
    private consecutiveEarlyEnds = 0;
    private playbackReportTrackPath = '';
    private playbackReportSourceId = '';
    private playbackReportSentSeconds = 0;
    private playbackReportPending = false;
    private playbackRequestId = 0;

    /**
     * [NetEaseMusic] Token for the silent-playback watchdog.
     *
     * `$falcon.soundPlayer.play()` resolves as soon as the stream is handed to
     * the sink, so the service cannot tell from the return value whether audio
     * actually reached the speaker. Bumping this token cancels any probe that
     * belongs to a superseded playback.
     */
    private silentProbeToken = 0;

    /** Diagnostics for the auto-advance loop (see `play()` / `noteAutoAdvance()`). */
    private playInvokeCount = 0;
    private lastAutoAdvanceAt = 0;
    private skipAutoAdvanceUntil = 0;
    /**
     * [NetEaseMusic] Output-failure circuit breaker.
     *
     * When the audio device is taken (the system player, 随身听, another
     * miniapp), every `play()` throws. The progress tick saw "ended early",
     * asked for the next candidate, that threw too, the tick fired again 80 ms
     * later, and so on: a tight loop of eapi requests + gst pipeline builds
     * that eventually took the whole runtime down. Failures are now counted
     * within a sliding window; past the limit, auto-advance and candidate
     * retries stop until the user presses play (which resets the counter).
     */
    private outputFailures: number[] = [];
    private static readonly OUTPUT_FAILURE_LIMIT = 4;
    private static readonly OUTPUT_FAILURE_WINDOW_MS = 20000;
    private tickLogCount = 0;

    /** [PERF] last whole second pushed through `updateState`. The lyric clock
     *  runs on its own 80 ms timer and interpolates from `syncPlayerState`, so
     *  the 200 ms progress poll does not need to emit sub-second updates — each
     *  emit re-runs the whole fullscreen-player render function. */
    private lastEmittedSecond = -1;
    private playbackPrepared = false;
    private needsStreamRefresh = false;
    private activeCandidates: string[] = [];
    private activeCandidateIndex = 0;
    private activeTrack: PlayableTrack | null = null;
    private pendingSeekAfterPlay = 0;
    private seekWatchTarget = 0;

    /** [PENMUSIC-PORT 1.0.95] Headset media-key controller + bind state. */
    private mediaKeyController: { bind(raw: any): Promise<boolean>; dispose(): Promise<any> } | null = null;
    private mediaKeysReady = false;

    /** [PENMUSIC-PORT 1.0.95] Sleep timer (PenMusic 定时播放). */
    readonly sleepTimer = createSleepTimer(() => {
        mpLog('[MusicPlayerService] sleep timer fired');
        void this.pause();
    });
    private seekWatchDeadline = 0;
    private seekRecoveryDone = false;
    private audioBridgeObservedPlaying = false;
    private backgroundAdvanceArmed = false;
    private backgroundAdvanceBaseline = 0;
    private backgroundQueueTracks: PlayableTrack[] = [];
    private lastBackgroundCheck = 0;
    private backgroundResolver: { apiBase: string; cookie: string; level: string } = {
        apiBase: '',
        cookie: '',
        level: 'lossless'
    };
    private foreground = false;
    private streamResolvers: Array<(track: PlayableTrack) => Promise<PlayableTrack | null | undefined> | PlayableTrack | null | undefined> = [];
    private state: PlayerState = {
        currentTrack: null,
        isPlaying: false,
        position: 0,
        duration: 0,
        lyricLines: [],
        currentLyricIndex: -1,
        error: '',
        playMode: 'list_loop',
        playlist: [],
        playlistIndex: -1
    };

    private get soundPlayer(): any | null {
        // [FIXED] Bytecode (disasm/musicPlayer-681e9f9c.txt lines 2103-2118, 23 bytes):
        //   get_var_ref_check 0: M; if_false8 7; null; return
        //   7: get_var $falcon; get_field soundPlayer; dup; if_true8 22; drop; null; 22: return
        // M is the module-level `_preferAudioBridge` flag. The getter returns NULL
        // while the bridge is preferred, and hands out $falcon.soundPlayer only when
        // the flag is false. Reversing this is what made a paused track snap back to
        // playing: the background advance timer then saw a live soundPlayer and
        // re-armed playback even though the audio bridge owned the stream.
        if (_preferAudioBridge) {
            return null;
        }
        return $falcon.soundPlayer || null;
    }

    private get audioBridge(): any | null {
        return audioBridgeInstance || null;
    }

    /** [RECOVERED] getter (`define_method ...,1`), used by the background queue.
     *
     *  [FIXED 1.0.90] FORCED OFF. Once the native bridge exposes
     *  appendNextTrack/setAutoAdvanceArmed this returns true and the
     *  refreshBackgroundQueue <-> reconcileBackgroundAdvance pair runs away in
     *  a loop (each side calls the other; every adoption does
     *  updateState(isPlaying=true) + startProgressTimer), which overrides pause()
     *  within seconds — the UI flips back to "playing" and music never stops.
     *  The in-app JS progress timer already auto-advances the playlist, so the
     *  native queue adds nothing we need; re-enable only after the native
     *  getAutoAdvanceArmed/count semantics are audited against the original
     *  bytecode. */
    private get backgroundQueueAvailable(): boolean {
        return false;
    }

    private get backgroundQueueAvailableNative(): boolean {
        const bridge = this.audioBridge;
        return !!bridge
            && typeof bridge.appendNextTrack === 'function'
            && typeof bridge.setAutoAdvanceArmed === 'function';
    }

    getState(): PlayerState {
        return {
            ...this.state,
            lyricLines: [...this.state.lyricLines],
            playlist: [...this.state.playlist]
        };
    }

    async savePlayerState(): Promise<void> {
        try {
            if (!this.state.currentTrack) return;
            const snapshot = {
                currentTrack: {
                    name: this.state.currentTrack.name,
                    path: this.state.currentTrack.path,
                    artist: this.state.currentTrack.artist,
                    cover: this.state.currentTrack.cover,
                    sourceType: this.state.currentTrack.sourceType,
                    streamUrl: this.state.currentTrack.streamUrl || '',
                    streamFallbackUrls: this.state.currentTrack.streamFallbackUrls || [],
                    forceStandardStream: !!this.state.currentTrack.forceStandardStream,
                    sourceId: this.state.currentTrack.sourceId || '',
                    duration: this.state.currentTrack.duration || 0,
                    size: this.state.currentTrack.size || 0
                },
                playlist: this.state.playlist.map((t) => ({
                    name: t.name,
                    path: t.path,
                    artist: t.artist,
                    cover: t.cover,
                    sourceType: t.sourceType,
                    streamUrl: t.streamUrl || '',
                    streamFallbackUrls: t.streamFallbackUrls || [],
                    forceStandardStream: !!t.forceStandardStream,
                    sourceId: t.sourceId || '',
                    duration: t.duration || 0,
                    size: t.size || 0
                })),
                playlistIndex: this.state.playlistIndex,
                playMode: this.state.playMode,
                savedAt: Date.now()
            };
            await storage.set(PLAYER_STATE_KEY, snapshot);
        } catch (_) {}
    }

    /** Rehydrate the player after the JS process was recreated.
     *
     *  Background playback keeps the native pipeline running while the guest
     *  process may be torn down and rebuilt. The queue alone is not enough to
     *  make the UI correct: the fullscreen page reads lyrics, cover, position
     *  and duration, so all of those have to come back too — restoring only
     *  `playlist`/`currentTrack` left it blank while audio was audible.
     */
    /**
     * Make sure the current track has lyrics, fetching them when it does not.
     *
     * Called from `restorePlayerState()`, from `play()`, and lazily by the
     * fullscreen page. Three separate entry points because the lyric fetch can
     * lose its race against a cold start: on the pen the guest is suspended the
     * instant the app is backgrounded, so the `getLyric` issued during `onLaunch`
     * can fail (or be dropped) even though the same call succeeds a second
     * later. Retrying from the page that actually needs the text is what turns
     * "获取歌词失败" into lyrics.
     *
     * @returns true when lyric lines are available.
     */
    async ensureLyricsForCurrentTrack(): Promise<boolean> {
        const track = this.state.currentTrack;
        if (!track) return false;
        if (this.state.lyricLines.length) return true;

        // 1. On-disk `.lrc` next to a downloaded track.
        try {
            const lyricContent = await this.readLyricFile(track);
            if (lyricContent) {
                const lines = await this.parseLyrics(lyricContent);
                if (lines.length) {
                    this.state.lyricLines = lines;
                    this.emit('stateChanged', this.getState());
                    return true;
                }
            }
        } catch (_) { /* no file, or unreadable */ }

        // 2. Network. A stream track has no `.lrc` at all, and a download made
        //    before the sidecar feature has none either, so the mid is worth
        //    one request even for a local file.
        const mid = this.neteaseMidOf(track);
        if (!mid) return false;
        try {
            const lyric = track.lyricText || await getLyric(mid, 'netease');
            if (!lyric) return false;
            track.lyricText = lyric;
            const lines = await this.parseLyrics(lyric);
            if (!lines.length) return false;
            this.state.lyricLines = lines;
            this.state.currentLyricIndex = this.findCurrentLyricIndex(this.state.position, lines);
            this.emit('stateChanged', this.getState());
            return true;
        } catch (_) {
            return false;
        }
    }

    /** NetEase song id carried by a track, from its path or its source id. */
    neteaseMidOf(track: PlayableTrack | null): string {
        if (!track) return '';
        const path = String(track.path || '');
        if (path.startsWith('netease:')) return path.replace('netease:', '');
        const sourceId = String((track as any).sourceId || '');
        if (sourceId) return sourceId;
        return '';
    }

    async restorePlayerState(): Promise<boolean> {
        try {
            const saved = await storage.get(PLAYER_STATE_KEY);
            if (!saved || !saved.currentTrack) {
                console.warn('[MP] restore: no snapshot');
                return false;
            }
            // A snapshot with a track but an empty queue is still worth
            // restoring: the track is what the UI needs. The old guard bailed
            // out entirely (`!saved.playlist.length`), which is one way the
            // fullscreen page came back completely blank.
            const savedPlaylist = Array.isArray(saved.playlist) ? saved.playlist : [];
            this.state.playlist = savedPlaylist.length ? savedPlaylist : [saved.currentTrack];
            this.state.playMode = saved.playMode || 'list_loop';
            const savedIndex = typeof saved.playlistIndex === 'number' ? saved.playlistIndex : 0;
            this.state.playlistIndex = (savedIndex >= 0 && savedIndex < this.state.playlist.length) ? savedIndex : 0;
            this.state.currentTrack = this.state.playlist[this.state.playlistIndex]
                || saved.currentTrack
                || this.state.playlist[0];

            this.playbackPrepared = false;
            this.needsStreamRefresh = true;
            const bridge = this.audioBridge;
            // The bridge may not be attached yet on a cold start; probing it
            // must not abort the restore.
            let bridgePlaying = false;
            try {
                bridgePlaying = !!(bridge && bridge.isPlaying && bridge.isPlaying());
            } catch (_) { bridgePlaying = false; }
            if (bridgePlaying) {
                this.playbackPrepared = true;
                this.needsStreamRefresh = false;
                this.audioBridgeObservedPlaying = true;
                this.state.isPlaying = true;
            } else {
                this.state.isPlaying = false;
            }

            this.state.position = 0;
            this.state.duration = 0;
            this.state.lyricLines = [];
            this.state.currentLyricIndex = -1;
            this.state.error = '';

            const track = this.state.currentTrack;
            if (!track) return false;

            // Cover: the saved snapshot keeps the URL, but a track downloaded
            // after the snapshot was written may only have the on-disk image.
            if (!track.cover) {
                try {
                    const cover = await this.resolveLocalCover(track);
                    if (cover) {
                        track.cover = this.normalizeCoverSource(cover);
                    }
                } catch (_) { /* cover is cosmetic */ }
            }

            // Lyrics: without these the fullscreen page renders an empty column
            // even though the track name is correct.
            await this.ensureLyricsForCurrentTrack();

            // Live position/duration. The saved snapshot has none (it is written
            // on track change), and the pipeline has been running the whole
            // time, so read it from whichever backend owns the audio now.
            const player = this.soundPlayer;
            try {
                if (player && typeof player.getPosition === 'function') {
                    this.state.position = Number(player.getPosition() || 0);
                    this.state.duration = Number(player.getDuration?.() || 0) || Number(track.duration || 0);
                } else if (bridge && typeof bridge.getPosition === 'function') {
                    this.state.position = Number(bridge.getPosition() || 0) / 1000;
                    this.state.duration = Number(bridge.getDuration?.() || 0) / 1000 || Number(track.duration || 0);
                }
            } catch (_) { /* keep zeros; the timer corrects them */ }
            if (!this.state.duration) {
                this.state.duration = Number(track.duration || 0);
            }

            this.state.currentLyricIndex = this.findCurrentLyricIndex(this.state.position, this.state.lyricLines);
            console.warn('[MP] restore: ok track=' + (this.state.currentTrack && this.state.currentTrack.name)
                + ' queue=' + this.state.playlist.length
                + ' bridgePlaying=' + bridgePlaying
                + ' lyrics=' + this.state.lyricLines.length);
            this.emit('stateChanged', this.getState());
            if (this.state.isPlaying) {
                this.startProgressTimer();
                this.reconcileBackgroundAdvance();
                // The native next-track queue belongs to the previous JS
                // context, so rebuild it — otherwise auto-advance stalls at the
                // end of the current track after a restore.
                void this.refreshBackgroundQueue();
            }
            mpLog('[MP] restore', JSON.stringify({
                track: String(track.name || '').substring(0, 24),
                queue: this.state.playlist.length,
                playing: this.state.isPlaying,
                lyrics: this.state.lyricLines.length,
                position: Math.round(this.state.position)
            }));
            return true;
        } catch (_) {
            return false;
        }
    }

    on(event: string, callback: Function) {
        if (!this.listeners.has(event)) {
            this.listeners.set(event, []);
        }
        this.listeners.get(event)!.push(callback);
        return () => this.off(event, callback);
    }

    off(event: string, callback: Function) {
        const list = this.listeners.get(event);
        if (!list) return;
        const index = list.indexOf(callback);
        if (index !== -1) {
            list.splice(index, 1);
        }
    }

    private emit(event: string, payload?: any) {
        const list = this.listeners.get(event);
        if (!list) return;
        list.forEach((callback) => {
            try {
                callback(payload);
            } catch (error) {
                mpLog('[MusicPlayerService] listener error:', error);
            }
        });
    }

    private updateState(updates: Partial<PlayerState>) {
        this.state = {
            ...this.state,
            ...updates
        };
        this.state.currentLyricIndex = this.findCurrentLyricIndex(this.state.position, this.state.lyricLines);
        this.emit('stateChanged', this.getState());
    }

    /** [RECOVERED] resets the netease scrobble bookkeeping for a track. */
    resetPlaybackReport(track?: PlayableTrack | null) {
        this.playbackReportTrackPath = track?.path || '';
        this.playbackReportSourceId = track?.sourceId || '';
        this.playbackReportSentSeconds = 0;
        this.playbackReportPending = false;
    }

    /** True once the track has been listened to enough to count as a play. */
    private listeningThresholdReached(): boolean {
        const position = Number(this.state.position) || 0;
        const duration = Number(this.state.duration) || 0;
        if (duration > 0 && position >= duration * 0.5) return true;
        return position >= 60;
    }

    /** Sends the scrobble when the threshold is crossed. Idempotent: the
     *  `playbackReportSentSeconds` guard keeps a long track from being reported
     *  on every tick after the halfway point. */
    private maybeReportListening(): void {
        const track = this.state.currentTrack;
        if (!track || !this.state.isPlaying) return;
        if (track.sourceType !== 'stream' || !track.path.startsWith('netease:')) return;
        if (this.playbackReportSentSeconds > 0 || this.playbackReportPending) return;
        if (this.playbackReportTrackPath !== track.path) return;
        if (!this.listeningThresholdReached()) return;
        this.reportNeteaseFullDuration(track, this.state.duration);
    }

    /** [RECOVERED] reports the full netease duration once per track. */
    reportNeteaseFullDuration(track: PlayableTrack, fallbackDuration?: number) {
        if (track.sourceType !== 'stream' || !track.path.startsWith('netease:')) return;
        const sourceId = track.sourceId || '';
        const seconds = Math.floor(Number(track.duration || fallbackDuration || 0));
        if (!sourceId || seconds < 5 || this.playbackReportPending) return;
        const mid = track.path.substring(8);
        this.playbackReportPending = true;
        reportNeteasePlayback(mid, sourceId, seconds)
            .then((sent: any) => {
                if (sent && this.playbackReportTrackPath === track.path && this.playbackReportSourceId === sourceId) {
                    this.playbackReportSentSeconds = seconds;
                }
            })
            .catch((error: any) => mpLog('[MusicPlayerService] playback report error:', error))
            .finally(() => {
                this.playbackReportPending = false;
            });
    }

    private startProgressTimer() {
        this.stopProgressTimer();
        this.progressTimer = setInterval(() => {
            let position = 0;
            let duration = this.state.duration;

            // The platform parks `Playback Path` on OFF at arbitrary moments (not
            // only between tracks), which silences an otherwise healthy stream.
            // Re-check the route every ~15 s while playing; it is one cheap shell
            // call and it is the only way to notice from JS. See ensureSpeakerRoute.
            this.routeCheckTicks = (this.routeCheckTicks || 0) + 1;
            if (this.state.isPlaying && this.routeCheckTicks >= 15) {
                this.routeCheckTicks = 0;
                void ensureSpeakerRoute();
            }

            // Listening-history sync: the official clients only credit a play
            // after 60 s or half the track, so a skip is not a "listen". The
            // report is sent once the threshold is crossed (and the call at
            // play-start remains as the fallback for tracks shorter than a tick).
            this.maybeReportListening();

            const player = this.soundPlayer;
            if (player) {
                position = Number(player.getPosition?.() || 0);
                duration = Number(player.getDuration?.() || 0);
                if (duration > 0 && position >= duration - 1 && !this.state.error) {
                    mpLog('[MP] advance from soundPlayer tick', JSON.stringify({ position, duration }));
                    if (this.noteEarlyEnd(position)) return;
                    this.playNextModeAction();
                    return;
                }
            } else if (this.audioBridge && this.audioBridge.getPosition) {
                position = Number(this.audioBridge.getPosition() || 0) / 1000;
                duration = Number(this.audioBridge.getDuration?.() || 0) / 1000;
                if (this.audioBridge.isPlaying?.()) {
                    this.audioBridgeObservedPlaying = true;
                }

                if (this.seekWatchTarget > 0 && Date.now() > this.seekWatchDeadline) {
                    const target = this.seekWatchTarget;
                    this.seekWatchTarget = 0;
                    if (Math.abs(position - target) > 5) {
                        mpLog('[MusicPlayerService] seek did not take effect', JSON.stringify({ target, position }));
                        if (this.seekRecoveryDone) {
                            // Playback continues from wherever the pipeline is; a
                            // banner saying "unsupported" was wrong (local files
                            // seek fine through the system player, and streams
                            // only miss the jump, not the audio).
                            mpLog('[MusicPlayerService] giving up on seek', JSON.stringify({ target }));
                            return;
                        }
                        this.seekRecoveryDone = true;
                        if (!this.playNextCandidate(target)) {
                            this.restartAtCandidate(this.activeCandidateIndex, target);
                        }
                        return;
                    }
                }

                if (this.audioBridgeObservedPlaying && this.audioBridge.checkAudioEOS?.()) {
                    if (this.seekWatchTarget > 0) return;
                    mpLog('[MP] advance from bridge EOS tick', JSON.stringify({ position, duration }));
                    if (this.retryAfterEarlyEnd(duration, position)) return;
                    if (this.noteEarlyEnd(position)) return;
                    this.playNextModeAction();
                    return;
                }
            } else {
                return;
            }

            const now = Date.now();
            if (this.foreground && now - this.lastBackgroundCheck >= 1000) {
                this.lastBackgroundCheck = now;
                this.reconcileBackgroundAdvance();
            }

            if (this.lastSeekPosition !== null) {
                if (position <= 1 && this.lastSeekPosition > 1 && now - this.lastSeekAt < 1600) {
                    position = this.lastSeekPosition;
                } else if (Math.abs(position - this.lastSeekPosition) <= 2 || now - this.lastSeekAt >= 1600) {
                    this.lastSeekPosition = null;
                } else if (position < this.lastSeekPosition && now - this.lastSeekAt < 1600) {
                    position = this.lastSeekPosition;
                }
            }

            if (duration > 0 && duration - position <= 50 && !this.isNextTrackPrefetching && !this.state.error) {
                this.prefetchNextTrack();
            }

            this.tickLogCount += 1;
            if (this.tickLogCount % 10 === 0) {
                mpLog('[MP] tick', JSON.stringify({
                    position,
                    duration,
                    isPlaying: this.state.isPlaying,
                    error: this.state.error,
                    bridge: !!this.audioBridge,
                    device: this.audioBridge?.getAudioDevice ? String(this.audioBridge.getAudioDevice() || '') : '',
                    bridgePlaying: this.audioBridge?.isPlaying ? !!this.audioBridge.isPlaying() : null
                }));
            }
            const emitSecond = Math.floor(position);
            if (emitSecond !== this.lastEmittedSecond || duration !== this.state.duration) {
                this.lastEmittedSecond = emitSecond;
                this.updateState({ position, duration });
            }
        }, 480) as unknown as number;
    }

    /** Count an auto-advance; trip after three instant failures in a row.
     *
     * @returns true when playback was stopped because the output path is dead. */
    private noteEarlyEnd(position: number): boolean {
        if (position < 3) {
            this.consecutiveEarlyEnds += 1;
        } else {
            this.consecutiveEarlyEnds = 0;
        }
        if (this.consecutiveEarlyEnds < 3) {
            return false;
        }
        this.consecutiveEarlyEnds = 0;
        mpLog('[MP] three instant end-of-streams in a row — stopping', JSON.stringify({ position }));
        this.stop();
        this.updateState({ isPlaying: false, error: '音频输出异常，请重新播放' });
        return true;
    }

    /** Sliding-window record of `play()` failures; see `outputFailures`. */
    private noteOutputFailure(): void {
        const now = Date.now();
        this.outputFailures.push(now);
        this.outputFailures = this.outputFailures.filter((t) => now - t < MusicPlayerService.OUTPUT_FAILURE_WINDOW_MS);
        mpLog('[MP] output failure', JSON.stringify({ count: this.outputFailures.length }));
    }

    private noteOutputSuccess(): void {
        this.outputFailures = [];
    }

    private outputTripped(): boolean {
        const now = Date.now();
        this.outputFailures = this.outputFailures.filter((t) => now - t < MusicPlayerService.OUTPUT_FAILURE_WINDOW_MS);
        return this.outputFailures.length >= MusicPlayerService.OUTPUT_FAILURE_LIMIT;
    }

    /** [RECOVERED] returns true when the stream legitimately reached its end. */
    private retryAfterEarlyEnd(duration: number, position: number): boolean {
        if (this.outputTripped()) {
            this.stopProgressTimer();
            this.updateState({ isPlaying: false, error: '音频输出被占用，已停止自动重试' });
            return true;
        }
        if (!(this.activeTrack && duration > 20 && position >= duration - 15)) {
            mpLog('[MusicPlayerService] audio ended early, restarting the stream', JSON.stringify({
                position,
                duration,
                candidate: this.activeCandidateIndex
            }));
            if (!this.playNextCandidate()) {
                this.updateState({ isPlaying: false, error: '音频提前结束' });
                this.stopProgressTimer();
            }
            return false;
        }
        return true;
    }

    /** [RECOVERED] re-plays `activeTrack` starting from candidate `index`. */
    private restartAtCandidate(index: number = 0, position: number = 0): boolean {
        if (!this.activeTrack || !this.activeCandidates.length) return false;
        const start = Math.max(0, Math.min(index, this.activeCandidates.length - 1));
        const candidates = this.activeCandidates.slice(start);
        const track = {
            ...this.activeTrack,
            streamUrl: candidates[0],
            streamFallbackUrls: candidates.slice(1)
        };
        this.activeCandidateIndex = start;
        this.pendingSeekAfterPlay = position > 0 ? position : 0;
        this.needsStreamRefresh = false;
        this.play(track).catch(() => {});
        return true;
    }

    /** [RECOVERED] advances to the next resolved stream candidate. */
    private playNextCandidate(position: number = 0) {
        const next = this.activeCandidateIndex + 1;
        if (this.activeTrack && next < this.activeCandidates.length) {
            return this.restartAtCandidate(next, position);
        }
        return undefined;
    }

    private stopProgressTimer() {
        if (this.progressTimer !== null) {
            clearInterval(this.progressTimer);
            this.progressTimer = null;
        }
    }

    /** Candidate lyric sidecars, richest first.
     *
     *  Downloads write two files (see `getLyricBundle` in `utils/musicApi.ts`):
     *  `.nelrc` holds the karaoke timeline + translations for this app, `.lrc`
     *  is the plain line-level track the pen's system player understands. */
    private getLyricPaths(trackPath: string): string[] {
        const base = trackPath.replace(/\.[^.]+$/, '');
        return [`${base}.nelrc`, `${base}.lrc`];
    }

    private normalizeCoverSource(path: string): string {
        if (!path) {
            return '';
        }
        if (path.startsWith('/') && !path.startsWith('file://')) {
            return `file://${path}`;
        }
        if (/^https?:\/\//.test(path) && /music\.126\.net/.test(path) && !/[?&]param=\d+y\d+/.test(path)) {
            return `${path}${path.includes('?') ? '&' : '?'}param=400y400`;
        }
        return path;
    }

    private async resolveLocalCover(track: PlayableTrack): Promise<string> {
        if (track.cover || track.sourceType === 'stream' || !shellInstance) {
            return this.normalizeCoverSource(track.cover || '');
        }
        const basePath = track.path.replace(/\.[^.]+$/, '');
        const candidates = [
            `${basePath}.jpg`,
            `${basePath}.jpeg`,
            `${basePath}.png`,
            `${basePath}.webp`
        ];
        try {
            await shellInstance.initialize();
            for (const coverPath of candidates) {
                const exists = await shellInstance.fileExists(coverPath);
                if (exists) {
                    return this.normalizeCoverSource(coverPath);
                }
            }
        } catch (error) {
            mpLog('[MusicPlayerService] resolve cover error:', error);
        }
        return '';
    }

    private async readLyricFile(track: PlayableTrack): Promise<string> {
        if (track.lyricText) {
            return track.lyricText;
        }
        if (track.sourceType === 'stream') {
            return '';
        }
        const lyricPaths = this.getLyricPaths(track.path);
        if (!shellInstance) return '';
        try {
            await shellInstance.initialize();
            for (const lyricPath of lyricPaths) {
                const exists = await shellInstance.fileExists(lyricPath);
                if (!exists) continue;
                const result = await shellInstance.readFile(lyricPath);
                if (result) return result;
            }
            return '';
        } catch (error) {
            mpLog('[MusicPlayerService] read lyric error:', error);
            return '';
        }
    }

    private async parseLyrics(content: string): Promise<ParsedLyricLine[]> {
        if (!content) return [];
        try {
            return parseLyricContent(content);
        } catch (error) {
            mpLog('[MusicPlayerService] parse lyric error:', error);
            return [];
        }
    }

    private findCurrentLyricIndex(position: number, lines: ParsedLyricLine[]): number {
        if (!lines.length) return -1;
        const targetPosition = Math.max(0, position + LYRIC_TIME_OFFSET);
        let index = -1;
        for (let currentIndex = 0; currentIndex < lines.length; currentIndex += 1) {
            if (targetPosition >= lines[currentIndex].time) {
                index = currentIndex;
            } else {
                break;
            }
        }
        return index;
    }

    setPlaylist(tracks: PlayableTrack[], currentTrackPath?: string, options?: { keepExtender?: boolean }) {
        // Any explicit queue replaces the previous one, including its extender.
        // Callers that are only re-mapping the queue they just built (song detail
        // enriching entries with streamUrl) pass keepExtender so an endless feed
        // does not lose its top-up hook halfway through.
        if (!options || !options.keepExtender) {
            this.queueExtender = null;
        }
        const playlist = Array.isArray(tracks) ? tracks.slice() : [];
        let playlistIndex = -1;
        if (currentTrackPath) {
            playlistIndex = playlist.findIndex((item) => item.path === currentTrackPath || item.streamUrl === currentTrackPath);
        }
        if (playlistIndex < 0 && this.state.currentTrack) {
            playlistIndex = playlist.findIndex((item) => item.path === this.state.currentTrack?.path || item.streamUrl === this.state.currentTrack?.streamUrl);
        }
        this.updateState({ playlist, playlistIndex });
        this.savePlayerState();
    }

    /** Install (or clear) the endless-queue hook. See `queueExtender`. */
    setQueueExtender(extender: (() => Promise<PlayableTrack[]>) | null) {
        this.queueExtender = extender;
    }

    getQueueExtender(): (() => Promise<PlayableTrack[]>) | null {
        return this.queueExtender;
    }

    /** Append more tracks when the playhead reaches the tail of the queue.
     *
     * Called from `playNextModeAction()` (so `list_seq` does not stop) and from
     * `prefetchNextTrack()` (so the next URL is resolved before it is needed). */
    private async maybeExtendQueue(): Promise<void> {
        if (!this.queueExtender || this.isQueueExtending) {
            return;
        }
        const playlist = this.state.playlist;
        if (playlist.length === 0) {
            return;
        }
        if (this.state.playlistIndex < playlist.length - 2) {
            return;
        }
        this.isQueueExtending = true;
        try {
            const extra = await this.queueExtender();
            if (!extra || !extra.length) {
                return;
            }
            const known: Record<string, boolean> = {};
            for (const track of this.state.playlist) {
                known[track.path] = true;
            }
            const fresh = extra.filter((track) => !known[track.path]);
            if (!fresh.length) {
                return;
            }
            let nextPlaylist = [...this.state.playlist, ...fresh];
            let nextIndex = this.state.playlistIndex;
            // Endless feeds (私人FM) otherwise grow the queue forever, and every
            // entry can hold a resolved streamUrl plus lyric text — on a 2 GB
            // device that is the biggest single allocation in the app. Drop the
            // already-played head once it is well past the window, keeping both
            // the current index and a few skipped-back tracks valid.
            if (nextPlaylist.length > MAX_QUEUE_LENGTH) {
                const cut = nextIndex - QUEUE_KEEP_BEFORE;
                if (cut > 0) {
                    nextPlaylist = nextPlaylist.slice(cut);
                    nextIndex -= cut;
                }
            }
            this.updateState({ playlist: nextPlaylist, playlistIndex: nextIndex });
            this.emit('playlistExtended', this.getState());
            mpLog('[MP] queue extended by', fresh.length, 'tracks');
        } catch (error) {
            mpLog('[MP] queue extend error:', String(error));
        } finally {
            this.isQueueExtending = false;
        }
    }

    setPlayMode(mode: PlayMode) {
        this.updateState({ playMode: mode });
    }

    cyclePlayMode(): PlayMode {
        const nextMode: PlayMode = this.state.playMode === 'list_loop'
            ? 'list_seq'
            : this.state.playMode === 'list_seq'
                ? 'single'
                : this.state.playMode === 'single'
                    ? 'shuffle'
                    : 'list_loop';
        this.updateState({ playMode: nextMode });
        return nextMode;
    }

    /** Switch the output device WITHOUT re-resolving the stream.
     *
     *  The previous implementation called `play(currentTrack)`, which re-queried
     *  the playable URL and re-parsed the lyric file before the pipeline was
     *  rebuilt — a multi-second silent gap, so switching outputs mid-song was
     *  audible as a hard stop/start and Bluetooth felt unusable.
     *
     *  `AudioBridge.setAudioDevice()` only stores the sink name; the pipeline
     *  picks it up on the next start. So the cheap path is: set the sink, hand
     *  the ALREADY resolved source to `playAudio()`, seek back. Falls back to a
     *  full `play()` when there is no resolved source yet.
     */
    async switchAudioDevice(deviceName: string): Promise<boolean> {
        if (!this.audioBridge || !this.audioBridge.setAudioDevice) {
            return false;
        }
        const target = deviceName || 'default';
        // [FIX 2.0.2 BES2600 rescue] The BT radio on this pen wedges after a
        // failed boot attach (hci0 gone -> "No default controller"), and every
        // connect then fails silently. Repair the transport BEFORE routing:
        // native runs the verified OFF->ON->hciattach->WAKEUP->`hci0 up`
        // sequence and returns "up"/"up-after-rescue"/"attach-failed"/"down".
        if (target === 'bluetooth' || target.indexOf('bluealsa') === 0
            || /([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}/.test(target)) {
            try {
                if (typeof this.audioBridge.ensureBluetoothTransport === 'function') {
                    const btState = String(this.audioBridge.ensureBluetoothTransport() || '');
                    mpLog('[MP] bluetooth transport:', btState);
                    if (btState === 'attach-failed' || btState === 'down') {
                        this.updateState({
                            error: '蓝牙模块未就绪，请在笔的设置里关闭再打开蓝牙后重试',
                        });
                        return false;
                    }
                }
                // [FIX 2.0.2] Transport is up — now actually CONNECT the
                // headset. Without this nothing ever initiated the A2DP link:
                // we only detected already-connected devices, and a rescued
                // hci0 starts with zero connections.
                const macInTarget = /([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}/.exec(target);
                const connected = await connectBluetoothHeadset(macInTarget ? macInTarget[0] : '');
                if (!connected) {
                    mpLog('[MP] bluetooth headset did not connect');
                } else {
                    mpLog('[MP] bluetooth headset connected:', connected);
                }
            } catch (error) {
                mpLog('[MP] bluetooth transport check failed:', error);
            }
        }
        const wasPlaying = this.state.isPlaying;
        const currentTrack = this.state.currentTrack;
        const position = this.state.position;
        if (this.audioBridge.setAudioDevice(target) === false) {
            return false;
        }
        // [FIX 2.0.8 #18] Never leave the user with a silent "no sound" after a
        // switch. Each failed step below logs native's real reason
        // (getLastError: EBUSY / sink not found / state change failed ...) and
        // surfaces a short message in the player.
        const failSwitch = (step: string): boolean => {
            let detail = '';
            try {
                if (typeof this.audioBridge.getLastError === 'function') {
                    detail = String(this.audioBridge.getLastError() || '');
                }
            } catch (_) { /* ignore */ }
            mpLog('[MP] switchAudioDevice ' + step + ' failed:', detail);
            const short = /busy|EBUSY/.test(detail) ? '音频设备被占用，请稍后重试'
                : /bluealsa|bluetooth/i.test(detail) ? '蓝牙音频通道未就绪'
                    : '切换输出失败，请重试';
            this.updateState({ error: short });
            return false;
        };
        // 非 default 设备时优先使用 AudioBridge；default 也用 bridge（1.0.90 起
        // bridge 是默认引擎，路由由 setAudioDevice 在 native 侧处理）
        _preferAudioBridge = true;
        if (!currentTrack) {
            this.saveAudioOutputDevice();
            return true;
        }
        const source = String(currentTrack.streamUrl || currentTrack.path || '');
        if (source && typeof this.audioBridge.playAudio === 'function') {
            try {
                if (this.audioBridge.playAudio(source)) {
                    this.playbackPrepared = true;
                    if (position > 0) {
                        this.seek(position);
                    }
                    if (wasPlaying) {
                        this.updateState({ isPlaying: true, error: '' });
                        this.startProgressTimer();
                    } else {
                        this.pause();
                    }
                    this.saveAudioOutputDevice();
                    return true;
                }
                // [FIX 2.0.8 #18] playAudio returned false: log the native reason
                // BEFORE the full play() fallback wipes it.
                if (typeof this.audioBridge.getLastError === 'function') {
                    mpLog('[MP] switchAudioDevice playAudio failed:',
                        String(this.audioBridge.getLastError() || ''));
                }
            } catch (error) {
                mpLog('[MP] switchAudioDevice fast path failed:', error);
            }
        }
        const ok = await this.play(currentTrack);
        if (!ok) {
            return failSwitch('play');
        }
        if (ok && position > 0) {
            this.seek(position);
        }
        if (ok && !wasPlaying) {
            this.pause();
        }
        return ok;
    }

    private audioRouteWatcherStarted = false;

    /** True when playback was paused only to wait for the output choice. */
    private pendingOutputResume = false;

    /** Start watching the audio route.
     *
     *  Called from `app.js` on launch, not from `play()`. Starting it lazily on
     *  the first track meant a headset connected *before* pressing play was only
     *  discovered seconds after playback had started on the speaker — which is
     *  exactly when the "connect to Bluetooth?" prompt used to show up, with the
     *  music already audible outside.
     */
    init(): void {
        this.startAudioRouteWatcher();
        void this.loadWiredOutputMode();
        this.initMediaKeys();
    }

    /** [PENMUSIC-PORT 1.0.95] Bind Bluetooth-headset AVRCP keys (PenMusic, MIT).
     *  Fired once from init(); native monitor publishes "mediaKey" events.
     *  Failure is silent — the app plays fine without a headset. */
    initMediaKeys(): void {
        if (this.mediaKeysReady) return;
        try {
            const raw: any = (sixi as any).AudioBridge;
            if (!raw || typeof raw.startMediaKeys !== 'function') return;
            this.mediaKeyController = createMediaKeyController((command) =>
                this.mediaKeyCommand(command));
            void this.mediaKeyController.bind(raw).then((ok) => {
                this.mediaKeysReady = ok;
                if (ok) mpLog('[MusicPlayerService] media keys bound');
            });
        } catch (error) {
            mpLog('[MusicPlayerService] media keys unavailable:', String(error));
        }
    }

    /** Map a headset key to player behaviour. Returns true when consumed. */
    mediaKeyCommand(command: string): boolean {
        const state = this.state;
        if (command === 'play') {
            if (!state.isPlaying && state.currentTrack) {
                void this.resume();
                return true;
            }
            return false;
        }
        if (command === 'pause') {
            if (state.isPlaying) {
                void this.pause();
                return true;
            }
            return false;
        }
        if (command === 'toggle') {
            if (state.isPlaying) {
                void this.pause();
            } else if (state.currentTrack) {
                void this.resume();
            } else if (this.state.playlist.length > 0) {
                void this.play(this.state.playlist[0]);
            } else {
                return false;
            }
            return true;
        }
        return false;
    }

    /** Called by `bluetoothAudioPrompt` after the user decided. */
    async resumeAfterOutputPrompt(): Promise<void> {
        if (!this.pendingOutputResume) return;
        this.pendingOutputResume = false;
        await this.resume();
    }

    /** Persist the current sink so a restart can re-apply it. */
    private saveAudioOutputDevice(): void {
        const device = String((this.audioBridge && this.audioBridge.getAudioDevice
            ? this.audioBridge.getAudioDevice()
            : '') || 'default');
        void storage.set(AUDIO_OUTPUT_DEVICE_KEY, device);
    }

    /** Watch for a headset appearing or disappearing.
     *
     *  Nothing did this before: the Bluetooth policy was stored and never read,
     *  so the only way to move audio to a headset was the settings page, and a
     *  disconnect left the pipeline writing into a sink that no longer existed.
     */
    private startAudioRouteWatcher() {
        if (this.audioRouteWatcherStarted) return;
        this.audioRouteWatcherStarted = true;
        startAudioRouteMonitor((event: AudioRouteEvent) => {
            void this.onAudioRouteChanged(event);
        });
        this.startMediaKeyListener();
        this.startWiredJackListener();
    }

    /** Wired jack: the pen exposes a `Typec_Headphone` input device and the
     *  runtime re-emits the route change as a global `audioDeviceTypeChanged`
     *  event. When a plug is detected the route is forced to HP even in `auto`
     *  mode — the platform leaves it on SPK and the user hears nothing, which is
     *  the usual "插了耳机还是外放" complaint. Unplugging returns to the chosen
     *  mode (SPK unless pinned to wired). */
    private startWiredJackListener() {
        if (this.wiredJackListenerStarted) return;
        this.wiredJackListenerStarted = true;
        try {
            ($falcon as any).on('audioDeviceTypeChanged', (event: any) => {
                void this.onAudioDeviceTypeChanged(event);
            });
        } catch (error) {
            mpLog('[MP] audioDeviceTypeChanged listen failed:', String(error));
        }
    }

    private wiredJackListenerStarted = false;

    private async onAudioDeviceTypeChanged(event: any): Promise<void> {
        const raw = event && event.data !== undefined ? event.data : event;
        const text = JSON.stringify(raw);
        // Wired detection is reported as a device type string by the runtime
        // (e.g. "wired"/"headphone"/"TYPE_WIRED") — anything but BT counts.
        // [FIX 2.0.1] Type-C analog headsets report "typec"-shaped payloads
        // (YHeadSetAdapter ads.is_type_c_analog_on) — explicitly matched.
        const isBluetooth = /blue|a2dp|bt\b/i.test(text);
        const wired = /wire|headphone|earphone|hp\b|jack|3\.5|typec|type-c/i.test(text);
        mpLog('[MP] audioDeviceTypeChanged', text.slice(0, 120));
        if (isBluetooth) return; // handled by the Bluetooth route monitor
        if (wired && wiredOutputMode !== 'speaker') {
            // [FIX 2.0.1 Type-C] The firmware's YHeadSetAdapter only flips the
            // CARD-0 codec mixer (Playback Path); it cannot reroute OUR stream —
            // our alsasink is pinned to the speaker amp through the 'default'
            // asound.conf chain (-> plughw:1,0). That is why plugging a wired
            // headset never moved the music. Point the sink at the codec PCM
            // (plughw:0,0), force Playback Path=HP, and replay through
            // switchAudioDevice (keeps track + position).
            const previous = wiredOutputMode;
            wiredOutputMode = 'wired';
            await shellInstance.exec("amixer -c 0 sset 'Playback Path' HP 2>/dev/null");
            const before = String((this.audioBridge && this.audioBridge.getAudioDevice
                ? this.audioBridge.getAudioDevice() : '') || 'default');
            if (this.state.currentTrack
                && !isBluetoothDeviceName(before)
                && before.indexOf('hw:0') < 0) {
                await this.switchAudioDevice('plughw:0,0');
                // switchAudioDevice persists its sink; a wired sink must NOT
                // survive as the boot preference — keep whatever was saved.
                await storage.set(AUDIO_OUTPUT_DEVICE_KEY,
                    isBluetoothDeviceName(previous) ? before : 'default');
            }
            wiredOutputMode = previous;
            this.updateState({ error: '' });
        } else if (!wired && wiredOutputMode === 'auto') {
            await ensureSpeakerRoute();
            // [FIX 2.0.1] Unplug while our sink sits on the codec PCM -> move
            // back to the speaker chain so the music does not go silent.
            const dev = String((this.audioBridge && this.audioBridge.getAudioDevice
                ? this.audioBridge.getAudioDevice() : '') || '');
            if (this.state.currentTrack && dev.indexOf('hw:0') >= 0
                && !isBluetoothDeviceName(dev)) {
                await this.switchAudioDevice('default');
                await storage.set(AUDIO_OUTPUT_DEVICE_KEY, 'default');
            }
        }
    }

    /** Headset buttons. `keydown`/`keyup` are dispatched to the focused window
     *  (our page), with `keyCode`. Bluetooth AVRCP and wired inline remotes both
     *  arrive here when the firmware forwards them; this device's bluealsa runs
     *  without `--avrcp`, so BT buttons may never show up — the listener is
     *  harmless when they do not. */
    private mediaKeyListenerStarted = false;
    private lastMediaKeyAt = 0;

    private startMediaKeyListener() {
        if (this.mediaKeyListenerStarted) return;
        this.mediaKeyListenerStarted = true;
        try {
            ($falcon as any).on('keydown', (event: any) => {
                const code = Number(event && (event.keyCode ?? event.data?.keyCode)) || 0;
                // Only act on the initial press of a repeat stream.
                const repeat = Number(event && (event.repeatCount ?? event.data?.repeatCount)) || 0;
                if (repeat > 0) return;
                this.handleMediaKey(code);
            });
        } catch (error) {
            mpLog('[MP] keydown listen failed:', String(error));
        }
    }

    /** Android/Linux media key codes: 85 play/pause, 86 stop, 87 next, 88 prev,
     *  164 play, 165 pause, 226 rewind. */
    private handleMediaKey(code: number): void {
        const now = Date.now();
        if (code !== 85 && code !== 164 && code !== 165 && code !== 86
            && code !== 87 && code !== 88 && code !== 226) {
            return;
        }
        if (now - this.lastMediaKeyAt < 250) return; // debounce chatter
        this.lastMediaKeyAt = now;
        mpLog('[MP] media key', code);
        if (code === 87) {
            void this.playNext();
        } else if (code === 88 || code === 226) {
            void this.playPrevious();
        } else if (code === 164) {
            void this.resume();
        } else if (code === 165 || code === 86) {
            this.pause();
        } else {
            this.toggle();
        }
    }

    private async onAudioRouteChanged(event: AudioRouteEvent) {
        const current = String((this.audioBridge && this.audioBridge.getAudioDevice
            ? this.audioBridge.getAudioDevice()
            : '') || 'default');
        // [FIX 2.0.1 REGRESSION] `_preferAudioBridge` is the PLAYBACK-ENGINE
        // flag (bridge vs $falcon.soundPlayer, default true since 1.0.90). It
        // used to be OR-ed in here, which made `onBluetooth` ALWAYS true and
        // dropped every bt-connected event at the guard below — bluetooth
        // headsets stopped auto-switching entirely (user report 2026-12-03).
        // Only the actually-configured output device tells us whether we are
        // already on bluetooth.
        const onBluetooth = isBluetoothDeviceName(current);

        if (event.kind === 'bt-disconnected') {
            // No `onBluetooth` guard here: if the headset vanished we must stop
            // writing to the sink whether or not we believe we switched to it.
            // The guard used to skip this whenever `getAudioDevice()` still said
            // "default", and the song kept playing (inaudibly) forever.
            mpLog('[MP] bluetooth disconnected');
            this.pendingOutputResume = false;
            if (this.state.isPlaying) {
                this.pause();
            }
            if (this.audioBridge && this.audioBridge.setAudioDevice) {
                this.audioBridge.setAudioDevice('default');
            }
            await storage.set(AUDIO_OUTPUT_DEVICE_KEY, 'default');
            this.updateState({ isPlaying: false });
            return;
        }

        if (onBluetooth) return;
        const saved = String((await storage.get(AUDIO_OUTPUT_DEVICE_KEY)) || '');
        if (saved && saved === event.device.name) {
            // The user already chose this headset once; re-apply silently
            // instead of asking again on every app start.
            mpLog('[MP] restoring saved bluetooth output');
            await this.switchAudioDevice(saved);
            return;
        }
        if (saved && isBluetoothDeviceName(saved)) {
            // [FIX 2.0.1] A DIFFERENT bluetooth device is pinned in storage
            // (e.g. a paired-but-absent pen). Never restore a sink the user is
            // not actually connected to — its PCM open fails and audio goes
            // silent. Treat this as a fresh choice instead.
            mpLog('[MP] saved output', saved, 'does not match connected', event.device.name);
        }
        const policy = await getBluetoothAudioPolicy();
        if (policy === 'never') return;
        if (policy === 'always') {
            mpLog('[MP] bluetooth connected, switching output');
            await this.switchAudioDevice(event.device.name);
            return;
        }
        if (!this.state.currentTrack) return;
        // [FIX 2.0.2 #11] The bluetooth prompt page is GONE (user request):
        // "ask" now behaves as "never" — we do nothing on route change and
        // the user switches manually from settings. Playback continues on the
        // current output (no more pausing to ask).
        mpLog('[MP] bluetooth connected, policy=ask -> no prompt (removed), staying on current output');
    }

    async playNextModeAction(): Promise<void> {
        // [NetEaseMusic] Anti-thrash guard.
        //
        // Observed on device: the progress tick decided the track had ended on
        // every single tick, so it advanced forever (~2 tracks/second) and each
        // `play()` was superseded by the next one before it could ever produce
        // audio — the UI looked like it was playing while the speaker stayed
        // silent and the eapi url/lyric endpoints were hammered in a loop.
        // Refuse to auto-advance again within 1.5s of the previous advance.
        const now = Date.now();
        if (now < this.skipAutoAdvanceUntil) {
            mpLog('[MP] auto-advance suppressed', JSON.stringify({ waitMs: this.skipAutoAdvanceUntil - now }));
            return;
        }
        if (this.outputTripped()) {
            mpLog('[MP] auto-advance blocked: output circuit open');
            this.stopProgressTimer();
            this.updateState({ isPlaying: false, error: '音频输出被占用，已停止自动重试' });
            return;
        }
        this.skipAutoAdvanceUntil = now + 1500;
        this.lastAutoAdvanceAt = now;
        // Endless feeds (private FM) top the queue up before the tail is hit.
        await this.maybeExtendQueue();
        if (this.state.playMode === 'single') {
            if (this.state.currentTrack) {
                await this.play(this.state.currentTrack, { autoAdvance: true });
            } else {
                this.stop();
            }
        } else if (this.state.playMode === 'list_seq') {
            if (this.state.playlistIndex >= this.state.playlist.length - 1 && this.state.playlist.length > 0) {
                this.stop();
            } else {
                await this.playNext();
            }
        } else {
            await this.playNext();
        }
    }

    private resolveNextPlaylistIndex(step: 1 | -1): number {
        return this.resolvePlaylistIndexFrom(this.state.playlistIndex, step);
    }

    /** [RECOVERED] playlist walk with shuffle / single / list_seq semantics. */
    private resolvePlaylistIndexFrom(index: number, step: 1 | -1): number {
        const playlist = this.state.playlist || [];
        if (!playlist.length) {
            return -1;
        }
        const currentIndex = (index >= 0 && index < playlist.length) ? index : 0;
        if (this.state.playMode === 'shuffle' && playlist.length > 1) {
            let nextIndex = currentIndex;
            while (nextIndex === currentIndex) {
                nextIndex = Math.floor(Math.random() * playlist.length);
            }
            return nextIndex;
        }
        if (this.state.playMode === 'single') {
            return currentIndex;
        }
        const delta = step === 1 ? 1 : -1;
        if (this.state.playMode === 'list_seq') {
            const nextIndex = currentIndex + delta;
            if (nextIndex < 0 || nextIndex >= playlist.length) {
                return -1;
            }
            return nextIndex;
        }
        return (currentIndex + delta + playlist.length) % playlist.length;
    }

    private async prefetchNextTrack() {
        if (this.isNextTrackPrefetching) return;
        // A track that got past the intro means the output path works again.
        if (this.state.position > 5) {
            this.consecutiveEarlyEnds = 0;
        }
        await this.maybeExtendQueue();
        const nextIndex = this.resolveNextPlaylistIndex(1);
        if (nextIndex < 0 || nextIndex === this.state.playlistIndex) return;

        const nextTrack = this.state.playlist[nextIndex];
        const prefetchKey = this.state.playlistIndex + '>' + nextIndex + ':' + nextTrack.path;
        if (prefetchKey === this.lastPrefetchKey) {
            return;
        }
        if (nextTrack.sourceType === 'stream' && !nextTrack.streamUrl) {
            this.lastPrefetchKey = prefetchKey;
            this.isNextTrackPrefetching = true;
            try {
                const hydratedTrack = await this.resolveStreamTrack(nextTrack);
                const newPlaylist = [...this.state.playlist];
                newPlaylist[nextIndex] = hydratedTrack;
                this.updateState({ playlist: newPlaylist });
                this.emit('playlistPrefetched', this.getState());
                mpLog('[MusicPlayerService] prefetched next track:', nextTrack.name);
            } catch (error) {
                mpLog('[MusicPlayerService] prefetch error:', error);
            } finally {
                this.isNextTrackPrefetching = false;
            }
        }
    }

    // -- background auto-advance ---------------------------------------------

    /** [RECOVERED] clears the native armed flag. */
    private disarmBackgroundAdvance() {
        this.backgroundAdvanceArmed = false;
        const bridge = this.audioBridge;
        if (!bridge || !bridge.setAutoAdvanceArmed) return;
        bridge.setAutoAdvanceArmed(false);
    }

    /** [RECOVERED] resolves a playable address for a background track. */
    private async backgroundAddress(track: PlayableTrack | null): Promise<string | null> {
        if (!track) return null;
        if (track.sourceType !== 'stream') return track.path || null;
        if (track.streamUrl) return track.streamUrl;
        try {
            const resolved = await this.resolveStreamTrack(track);
            return resolved.streamUrl || null;
        } catch (error) {
            mpLog('[MusicPlayerService] background address error:', error);
            return null;
        }
    }

    /** [RECOVERED] the next tracks to hand to the native queue. */
    private backgroundFollowers(): PlayableTrack[] {
        const playlist = this.state.playlist || [];
        const playlistIndex = this.state.playlistIndex;
        if (!playlist.length || playlistIndex < 0 || playlistIndex >= playlist.length) {
            return [];
        }
        if (this.state.playMode === 'single') {
            return Array.from({ length: MusicPlayerService.BACKGROUND_QUEUE_TARGET }, () => playlist[playlistIndex]);
        }
        const out: PlayableTrack[] = [];
        const seen = new Set<number>();
        let cursor = this.state.playMode === 'shuffle'
            ? Math.floor(Math.random() * playlist.length)
            : playlistIndex;
        while (out.length < MusicPlayerService.BACKGROUND_QUEUE_TARGET) {
            const next = this.resolvePlaylistIndexFrom(cursor, 1);
            if (next < 0 || seen.has(next)) break;
            seen.add(next);
            out.push(playlist[next]);
            cursor = next;
        }
        return out;
    }

    /** [RECOVERED] refreshes apiBase / cookie / level from the musicApi layer. */
    private async refreshBackgroundResolver(): Promise<void> {
        try {
            const config = await musicConfig.load();
            this.backgroundResolver.apiBase = String(config?.neteaseApiBase || '');
        } catch (error) {
            mpLog('[MusicPlayerService] resolver config error:', error);
        }
        try {
            const session = await getNeteaseSession();
            this.backgroundResolver.cookie = String(session?.cookie || '');
        } catch (error) {
            mpLog('[MusicPlayerService] resolver session error:', error);
        }
        try {
            const stored = await storage.get('netease_download_quality');
            const level = Number(stored || 5);
            this.backgroundResolver.level = NETEASE_QUALITY_OPTIONS.find((item: any) => item.code === level)?.level || 'lossless';
        } catch (error) {
            mpLog('[MusicPlayerService] resolver quality error:', error);
        }
    }

    /** [RECOVERED] positional args the native resolver expects after the url. */
    private resolverArgs(track: PlayableTrack, quality?: number | string): Array<string | number> {
        if (!track || !track.path.startsWith('netease:')) return [];
        const mid = track.path.replace('netease:', '');
        const level = quality || track.streamQuality || this.backgroundResolver.level;
        return [
            mid,
            level,
            this.backgroundResolver.apiBase,
            this.backgroundResolver.cookie,
            getNeteaseSourceId(mid)
        ];
    }

    /** [RECOVERED] rebuilds the native next-track queue. */
    private async refreshBackgroundQueue(): Promise<void> {
        const bridge = this.audioBridge;
        if (!this.backgroundQueueAvailable) return;
        try {
            await this.refreshBackgroundResolver();
            if (bridge.clearNextQueue) bridge.clearNextQueue();
            this.backgroundAdvanceBaseline = Number(bridge.getAutoAdvanceCount?.() || 0);
            this.backgroundQueueTracks = [];
            let added = 0;
            for (const track of this.backgroundFollowers()) {
                const url = await this.backgroundAddress(track);
                if (!url) break;
                const accepted = Number(bridge.appendNextTrack(url, ...this.resolverArgs(track)) || 0);
                added += accepted ? 1 : 0;
                this.backgroundQueueTracks.push(track);
            }
            mpLog('[MusicPlayerService] background queue length:', added);
        } catch (error) {
            mpLog('[MusicPlayerService] background queue error:', error);
        }
    }

    /** [RECOVERED] app shell calls this on show (true) / hide (false). */
    setForeground(value: boolean) {
        this.foreground = value;
        if (value) {
            this.reconcileBackgroundAdvance();
            return;
        }
        this.armBackgroundAdvance();
    }

    /** [RECOVERED] arms native auto-advance before going to the background. */
    private armBackgroundAdvance() {
        const bridge = this.audioBridge;
        if (this.backgroundQueueAvailable
            && isBackgroundPlaybackEnabled()
            && this.state.isPlaying
            && this.state.playlistIndex >= 0) {
            this.backgroundAdvanceBaseline = Number(bridge.getAutoAdvanceCount?.() || 0);
            this.backgroundAdvanceArmed = true;
            bridge.setAutoAdvanceArmed(true);
            mpLog('[MusicPlayerService] background advance armed');
        }
    }

    /** [RECOVERED] adopts a track the native layer advanced to while hidden. */
    reconcileBackgroundAdvance(): void {
        const bridge = this.audioBridge;
        if (!this.backgroundQueueAvailable) return;

        const wasArmed = this.backgroundAdvanceArmed;
        this.backgroundAdvanceArmed = false;
        const count = Number(bridge.getAutoAdvanceCount?.() || 0);
        const sinceRaw = bridge.getAutoAdvanceSinceArm?.();
        // [FIXED] Bytecode (disasm ~5541): `dup; is_undefined_or_null; if_false8 157` —
        // the nullish test is `== null` (is_undefined_or_null covers BOTH undefined and
        // null), i.e. `??`, not `=== undefined`. A bridge returning null would
        // otherwise fall into Number(null)=0 and lose the baseline delta.
        const since = Number(sinceRaw ?? count - this.backgroundAdvanceBaseline);
        const advanced = Math.max(0, since);
        this.backgroundAdvanceBaseline = count;

        const url = String(bridge.getCurrentUrl?.() || '');
        const armed = bridge.getAutoAdvanceArmed ? !!bridge.getAutoAdvanceArmed() : wasArmed;
        const playing = typeof bridge.isPlaying === 'function' ? !!bridge.isPlaying() : false;
        const currentPath = this.state.currentTrack?.path || '';
        if (!(wasArmed || armed || (playing && !!url && currentPath !== url))) {
            return;
        }

        bridge.setAutoAdvanceArmed(false);
        const songId = String(bridge.getCurrentSongId?.() || '');
        let track = songId
            ? this.state.playlist.find((item) => item.path === 'netease:' + songId)
            : undefined;
        if (!track) {
            track = this.state.playlist.find((item) => item.path === url || item.streamUrl === url);
        }
        if (!track && advanced > 0 && this.backgroundQueueTracks.length) {
            const index = Math.min(advanced, this.backgroundQueueTracks.length - 1);
            track = this.backgroundQueueTracks[index];
        }
        if (!track) {
            mpLog('[MusicPlayerService] background track is unknown', JSON.stringify({
                advancedCount: advanced,
                url: url.substring(0, 48)
            }));
            this.refreshBackgroundQueue();
            return;
        }

        const index = this.state.playlist.findIndex((item) => item.path === track!.path);
        if (index < 0) {
            mpLog('[MusicPlayerService] background track left the playlist:', track.name);
            this.refreshBackgroundQueue();
            return;
        }

        const newTrack = this.state.playlist[index];
        const duration = Number(bridge.getDuration?.() || 0) / 1000;
        const position = Number(bridge.getPosition?.() || 0) / 1000;

        this.playbackRequestId += 1;
        this.playbackPrepared = true;
        this.needsStreamRefresh = true;
        this.audioBridgeObservedPlaying = true;
        this.resetPlaybackReport(newTrack);
        this.updateState({
            currentTrack: newTrack,
            // [FIXED] Bytecode (disasm/musicPlayer-681e9f9c.txt ~5833-5835, inside
            // reconcileBackgroundAdvance's updateState object):
            //   push_0 0; lnot; define_field isPlaying   ->  !0 === true
            // The adopted background track IS playing (the bridge owns playback and
            // just auto-advanced), so isPlaying must be true; `false` left the UI
            // showing a paused track while audio kept going, and broke the
            // isPlaying-dependent arms downstream.
            isPlaying: true,
            position,
            duration: duration || Number(newTrack.duration || 0),
            playlistIndex: index,
            error: ''
        });
        // [FIXED] Bytecode (disasm ~5859-5862): `reportNeteaseFullDuration; get_loc_check 13: d
        // (newTrack); get_loc_check 14: y (duration); call_method 2`. loc14 y is assigned
        // at ~5787 as `Number(bridge.getDuration?.() || 0) / 1000`, i.e. DURATION — the
        // recovered call passed `position` here, which reported playback at a bogus
        // second and made the server-side play-count report wrong.
        // Reported from the progress tick once the track has actually been listened
        // to (see maybeReportListening) instead of at t=0, so skips do not inflate
        // the play count — this is what "同步听歌记录" means to the server.
        // Local files have no tag reader available, so the player is the only
        // source of truth for their length — record it for the library list.
        if (newTrack.sourceType !== 'stream' && duration > 0 && newTrack.path) {
            void saveLocalTrackDuration(newTrack.path, duration);
        }
        this.startProgressTimer();
        mpLog('[MusicPlayerService] adopted background track:', newTrack.name, JSON.stringify({
            advancedCount: advanced,
            index
        }));
        this.readLyricFile(newTrack)
            .then((content) => this.parseLyrics(content))
            .then((lines) => {
                if (this.state.currentTrack?.path === newTrack.path) {
                    this.updateState({ lyricLines: lines });
                }
            })
            .catch((error) => mpLog('[MusicPlayerService] background lyric error:', error));
        this.prefetchNextTrack();
        this.refreshBackgroundQueue();
    }

    // -- playback primitives --------------------------------------------------

    /** [RECOVERED] plays through the AudioBridge with the resolver args. */
    private async tryAudioBridgePlayback(source: string, track: PlayableTrack): Promise<{ played: boolean; duration: number }> {
        if (!this.audioBridge || !this.audioBridge.playAudio) {
            return { played: false, duration: 0 };
        }
        const played = !!this.audioBridge.playAudio(source, ...this.resolverArgs(track));
        if (played) {
            this.audioBridgeObservedPlaying = false;
        }
        return {
            played,
            duration: played ? Number(this.audioBridge.getDuration?.() || 0) / 1000 : 0
        };
    }

    /** [RECOVERED] plays a candidate through the sound player or the bridge. */
    private async playSource(source: string, player: any, track: PlayableTrack): Promise<{ played: boolean; duration: number }> {
        // [NetEaseMusic] Release the device first — a previous pipeline left attached
        // to the sink makes this play silently produce nothing (see RELEASE_AUDIO_KEY).
        if (_releaseAudioBeforePlay) {
            await releaseAudioDevice();
        }
        // [FIXED] 1.0.85 — make sure the kernel really reports the PCM free
        // before the platform player opens its sink (it opens asynchronously
        // and used to race the still-releasing previous owner).
        await acquireAudioDevice();
        // A parked codec route decodes into silence; fix it before every start.
        await ensureSpeakerRoute();
        // [FIXED 1.0.90] Bridge-first: our gst pipeline is the only engine whose
        // stop actually closes the hw PCM (the platform player parks it open even
        // after stop(), wedging the system player). Try the bridge and only fall
        // back to the platform player if the bridge refuses to start; the
        // watchdog below still covers a bridge pipeline that builds but stays
        // silent.
        if (_preferAudioBridge) {
            const bridged = await this.tryAudioBridgePlayback(source, track);
            if (bridged.played) {
                this.armBridgeStartWatchdog(source, track, 0);
                return bridged;
            }
            await releaseAudioDevice();
            await acquireAudioDevice();
        }
        if (player && typeof player.play === 'function') {
            await player.play(source);
            // [NetEaseMusic] The platform player reports success before any audio
            // is produced. Watch the play head and re-open the sink when it never
            // moves, otherwise playback stays silent while the UI claims it runs.
            this.armSilentPlaybackWatchdog(source, player, track, 0);
            return {
                played: true,
                duration: Number(player.getDuration?.() || 0)
            };
        }
        return this.tryAudioBridgePlayback(source, track);
    }

    /**
     * [NetEaseMusic] Silent-playback watchdog.
     *
     * Observed symptom: the UI switches to the pause icon and the progress timer
     * advances, but the speaker stays silent — intermittently, with no error on
     * any channel. `play()` had already returned, so none of the `play()` error
     * paths could ever run. Probe the play head twice; if it does not move, tear
     * the stream down and hand it back (once), then surface the failure instead
     * of pretending the track is playing.
     */
    private armSilentPlaybackWatchdog(source: string, player: any, track: PlayableTrack, attempt: number): void {
        if (!player || typeof player.getPosition !== 'function') {
            return;
        }

        const token = ++this.silentProbeToken;
        const expectedName = track.name;
        // [FIXED 1.0.93] Identify the watched play by request id + path, not by
        // display name alone: duplicate names are routine in a queue, and a
        // stale watchdog must never recover a NEWER track it was not armed for.
        const expectedRequest = this.playbackRequestId;
        const expectedPath = track.path;
        let startPosition = 0;
        try {
            startPosition = Number(player.getPosition() || 0);
        } catch (_) {
            return;
        }

        setTimeout(async () => {
            if (token !== this.silentProbeToken || !this.state.isPlaying) {
                return;
            }
            if (expectedRequest !== this.playbackRequestId) {
                return;
            }
            const current = this.state.currentTrack;
            if (!current || current.name !== expectedName || current.path !== expectedPath) {
                return;
            }

            let now = startPosition;
            try {
                now = Number(player.getPosition?.() || 0);
            } catch (_) {
                return;
            }
            // 0.3 s of head movement proves the graph is running into an open sink.
            if (now - startPosition >= 0.3) {
                return;
            }

            console.warn(
                '[MusicPlayerService] silent playback:',
                expectedName,
                `pos=${startPosition}->${now}`,
                `attempt=${attempt + 1}`
            );

            if (attempt >= 1) {
                // [FIXED 1.0.93] Terminal failure used to only set `error",
                // leaving isPlaying true and the progress timer running — every
                // EOS then auto-advanced into the same silent state. Fail hard:
                // feed the breaker, stop the engines' tick and clear the flag.
                this.noteOutputFailure();
                this.playbackPrepared = false;
                this.stopProgressTimer();
                this.updateState({ isPlaying: false, error: '扬声器没有输出，请重试或切换输出设备' });
                // One line of evidence for the next report: who still holds the card.
                void logAudioDeviceHolders('stalled');
                return;
            }

            // The platform player is silent. Retrying the SAME player is what used to
            // loop here and stall the app: the device is either held or the sink is
            // wedged, and neither changes by calling `play()` again. The native gst
            // bridge builds a fresh pipeline and can target a non-default ALSA
            // device, so it is the one path that can actually produce sound here —
            // hand the stream to it instead of retrying. (See the engine notes at
            // `play()`.)
            try {
                if (typeof player.stop === 'function') {
                    player.stop();
                }
                this.silentProbeToken++;
                await new Promise<void>((resolve) => setTimeout(resolve, 150));
                if (!this.state.isPlaying || this.state.currentTrack?.name !== expectedName) {
                    return;
                }
                const bridge = await this.tryAudioBridgePlayback(source, track);
                this.audioBridgeObservedPlaying = false;
                this.armBridgeStartWatchdog(source, track, attempt + 1);
                if (bridge.played) {
                    console.warn('[MusicPlayerService] silent playback: handed to audio bridge');
                    return;
                }
                // Bridge refused too (no `playAudio`, or it could not open the
                // device either) — then and only now retry the platform player once
                // after a real release, which is the historical recovery for a
                // previous pipeline left attached to the sink.
                if (this.audioBridge && this.audioBridge.setAudioDevice) {
                    this.audioBridge.setAudioDevice('default');
                }
                await releaseAudioDevice();
                await player.play(source);
                this.armSilentPlaybackWatchdog(source, player, track, attempt + 1);
            } catch (error) {
                console.warn('[MusicPlayerService] silent playback recovery failed:', String(error));
                this.updateState({ error: '扬声器没有输出，请重试或切换输出设备' });
            }
        }, 1400);
    }

    /** Confirms the bridge actually started producing audio, mirroring the
     *  platform-player watchdog. `playAudio()` returning true only means the
     *  pipeline was built; if the head never moves the device was not obtained. */
    private armBridgeStartWatchdog(source: string, track: PlayableTrack, attempt: number) {
        if (!this.audioBridge || typeof this.audioBridge.getPosition !== 'function') {
            return;
        }
        const token = ++this.silentProbeToken;
        const expectedRequest = this.playbackRequestId;
        const expectedPath = track.path;
        const start = Number(this.audioBridge.getPosition() || 0);
        setTimeout(async () => {
            if (token !== this.silentProbeToken || !this.state.isPlaying) {
                return;
            }
            if (expectedRequest !== this.playbackRequestId) {
                return;
            }
            const current = this.state.currentTrack;
            if (!current || current.name !== track.name || current.path !== expectedPath) {
                return;
            }
            const now = Number(this.audioBridge.getPosition?.() || 0);
            if (now - start >= 0.3) {
                this.audioBridgeObservedPlaying = true;
                return;
            }
            const last = String(this.audioBridge.getLastError?.() || '');
            console.warn('[MusicPlayerService] audio bridge did not start:', track.name, `attempt=${attempt}`, last);
            if (attempt >= 1) {
                // [FIXED 1.0.93] Terminal hardening, same as the silent watchdog:
                // isPlaying false, stop the tick, feed the breaker — instead of an
                // error banner over a state that still claims to be playing.
                this.noteOutputFailure();
                this.playbackPrepared = false;
                this.stopProgressTimer();
                this.updateState({ isPlaying: false, error: '扬声器没有输出，请重试或切换输出设备' });
                return;
            }
            // [FIXED 1.0.93] First attempt: hand the stream to the platform
            // player after a real device release (mirrors the silent watchdog's
            // recovery) instead of reporting an error while "playing" silently.
            try {
                if (this.audioBridge && this.audioBridge.stopAudio) {
                    this.audioBridge.stopAudio();
                }
                await releaseAudioDevice();
                await acquireAudioDevice();
                const player = this.soundPlayer;
                if (player && typeof player.play === 'function') {
                    await player.play(source);
                    this.armSilentPlaybackWatchdog(source, player, track, 0);
                    return;
                }
            } catch (error) {
                console.warn('[MusicPlayerService] bridge silence handover failed:', String(error));
            }
            this.noteOutputFailure();
            this.playbackPrepared = false;
            this.stopProgressTimer();
            this.updateState({ isPlaying: false, error: '扬声器没有输出，请重试或切换输出设备' });
        }, 1600);
    }

    /** [RECOVERED] lets external modules (e.g. bilibiliAudio) resolve streams. */
    registerStreamResolver(resolver: (track: PlayableTrack) => Promise<PlayableTrack | null | undefined> | PlayableTrack | null | undefined) {
        this.streamResolvers.push(resolver);
    }

    /** [RECOVERED] asks each registered resolver until one returns a streamUrl. */
    private async resolveExternalStream(track: PlayableTrack): Promise<PlayableTrack> {
        for (const resolver of this.streamResolvers) {
            try {
                const resolved = await resolver(track);
                if (resolved && resolved.streamUrl) {
                    return resolved;
                }
            } catch (error) {
                mpLog('[MusicPlayerService] stream resolver error:', error);
            }
        }
        return track;
    }

    private async resolveStreamTrack(track: PlayableTrack): Promise<PlayableTrack> {
        if (track.sourceType !== 'stream') {
            return track;
        }
        if (!track.path.startsWith('netease:')) {
            return (track.streamUrl && !this.needsStreamRefresh) ? track : this.resolveExternalStream(track);
        }
        const mid = track.path.replace('netease:', '');
        let url = track.streamUrl || '';
        if (!url || this.needsStreamRefresh) {
            const quality = await storage.get('netease_download_quality') || 5;
            const info = await getSongUrlInfo(mid, quality as number, 'netease', !track.forceStandardStream);
            if (!info || !info.url) {
                throw new Error('无法获取播放链接');
            }
            url = info.url;
            track = {
                ...track,
                streamFallbackUrls: (info as any).fallbackUrls || [],
                streamQuality: info.quality,
                // This is where auto-advance lands: queue entries other than the
                // one the user tapped were built without a sourceId (only the
                // tapped song's URL was resolved up front). The URL response
                // carries it, so take it here or the play is never credited.
                sourceId: track.sourceId || info.sourceId || ''
            };
        }
        // The bookkeeping was reset when this track became current, possibly
        // BEFORE the sourceId was known (it arrives with the URL). Re-sync it so
        // `maybeReportListening` does not bail on the stale empty value.
        if (track.sourceId && this.playbackReportSourceId !== track.sourceId
            && this.playbackReportTrackPath === track.path) {
            this.playbackReportSourceId = track.sourceId;
        }
        const lyric = track.lyricText || await getLyric(mid, 'netease');
        return {
            ...track,
            streamUrl: url,
            lyricText: lyric || ''
        };
    }

    async playNext(): Promise<boolean> {
        const nextIndex = this.resolveNextPlaylistIndex(1);
        if (nextIndex < 0) {
            mpLog('[MP] next: no index', JSON.stringify({ index: this.state.playlistIndex, len: this.state.playlist.length, mode: this.state.playMode }));
            return false;
        }
        const nextTrack = this.state.playlist[nextIndex];
        mpLog('[MP] next', JSON.stringify({
            from: this.state.playlistIndex, to: nextIndex, len: this.state.playlist.length,
            mode: this.state.playMode, track: String(nextTrack.name || '').substring(0, 24),
            src: String(nextTrack.path || '').substring(0, 48)
        }));
        // Commit the index only after the track actually starts. It used to be set
        // before `play()`, so a local file that failed to open left the highlight
        // on the old song while the index walked forward — pressing 下一首 then
        // looked like it did nothing at all.
        const ok = await this.play(nextTrack, { playlistIndex: nextIndex, autoAdvance: true });
        if (ok) {
            this.savePlayerState();
        }
        return ok;
    }

    async playPrevious(): Promise<boolean> {
        const previousIndex = this.resolveNextPlaylistIndex(-1);
        if (previousIndex < 0) {
            return false;
        }
        const previousTrack = this.state.playlist[previousIndex];
        const ok = await this.play(previousTrack, { playlistIndex: previousIndex });
        if (ok) {
            this.savePlayerState();
        }
        return ok;
    }

    async play(track: PlayableTrack, options?: { playlistIndex?: number; autoAdvance?: boolean }): Promise<boolean> {
        // A deliberate press is the user's say-so: close the breaker so a
        // device that has come back is retried immediately. Automatic advances
        // must not reset it, or the breaker would never hold.
        if (!(options && options.autoAdvance)) {
            this.outputFailures = [];
        }
        this.init();
        const requestId = ++this.playbackRequestId;
        this.playInvokeCount += 1;
        mpLog('[MP] play#' + this.playInvokeCount, JSON.stringify({
            track: String(track?.name || '').substring(0, 24),
            preferBridge: _preferAudioBridge,
            hasPlayer: !!this.soundPlayer,
            at: Date.now() % 100000
        }));
        this.disarmBackgroundAdvance();
        const player = this.soundPlayer;
        if (!player && !(this.audioBridge && this.audioBridge.playAudio)) {
            this.updateState({ error: '播放器不可用' });
            return false;
        }

        this.stopProgressTimer();
        try {
            this.isNextTrackPrefetching = false;
            let normalizedTrack = { ...track };
            normalizedTrack = await this.resolveStreamTrack(normalizedTrack);
            if (requestId !== this.playbackRequestId) return false;

            const lyricContent = await this.readLyricFile(normalizedTrack);
            if (requestId !== this.playbackRequestId) return false;

            const lyricLines = await this.parseLyrics(lyricContent);
            if (requestId !== this.playbackRequestId) return false;

            const cover = await this.resolveLocalCover(normalizedTrack);
            if (requestId !== this.playbackRequestId) return false;

            normalizedTrack = {
                ...normalizedTrack,
                cover: this.normalizeCoverSource(normalizedTrack.cover || cover)
            };

            if (normalizedTrack.sourceType === 'stream' && !normalizedTrack.streamUrl) {
                throw new Error('无法解析播放地址');
            }

            let played = false;
            let duration = 0;
            const source = String(normalizedTrack.streamUrl || normalizedTrack.path);
            // Local files come from `listDirectory` as bare absolute paths; the
            // native player accepts either form, so try both instead of betting on
            // one (a failure there is indistinguishable from "nothing happened").
            const fileUri = normalizedTrack.sourceType !== 'stream'
                && source.indexOf('/') === 0
                && source.indexOf('file://') !== 0
                ? `file://${source}`
                : '';
            const candidates = [source, fileUri, ...(normalizedTrack.streamFallbackUrls || [])]
                .filter((value, index, all) => !!value && all.indexOf(value) === index);
            this.activeCandidates = candidates;
            this.activeTrack = normalizedTrack;
            await this.refreshBackgroundResolver();

            // [REMOVED] The system media service hand-off that lived here was cancelled:
            // the protocol could be reverse-engineered but never made the pen's media
            // player show up from inside a miniapp, across a dozen attempts.
            // What must NOT go away is the cleanup: anyone who flipped the setting to
            // `system` before removal would otherwise upgrade into an app whose only
            // engine is the in-app one while a stale preference still reads `system`.
            // Erase it once so the setting simply stops existing.
            try {
                if (await storage.get('player_engine') != null) {
                    await storage.set('player_engine', 'inapp');
                }
            } catch (_) { /* non-fatal: the value is never read again anyway */ }

            let lastError: any = null;
            // Which engine gets first try, and why (all verified on the device):
            //
            // The speaker (`hw:1,0`) exposes ONE subdevice and the firmware ships
            // WITHOUT the `pcm_dmix` plugin (`/usr/lib/alsa-lib/` has only
            // ctl_oss / pcm_a52 / pcm_bluealsa), so nothing can be mixed in
            // software either. `libfalcon.so` installs its own `alsasink`
            // (`JQuick::gst::VideoPlayer::installAlsasink()`) INSIDE the miniapp
            // runtime process, which opens the device exclusively and holds it for
            // the life of the process. Our native gst bridge lives in the same
            // process but on its own pipeline, so it can only get the device when
            // the platform player is not using it — and `$falcon.soundPlayer`
            // itself never loses it, which is why streaming always worked.
            //
            // Earlier this preferred the bridge for LOCAL files on the theory that
            // `soundPlayer` only takes http URLs. That was wrong: `soundPlayer` is
            // a `uridecodebin`, which accepts `file://` too, and the local failures
            // were the device being busy, not the path scheme.
            //
            // So: platform player first for everything (it owns the device); the
            // bridge is the fallback, tried only when the platform player yields
            // nothing — and when the user has explicitly picked a non-default
            // output (wired/Bluetooth), which only the bridge can route to.
            const explicitDevice = !!(this.audioBridge && this.audioBridge.playAudio
                && String(this.audioBridge.getAudioDevice?.() || 'default') !== 'default');
            const preferBridge = explicitDevice;
            for (const candidate of candidates) {
                try {
                    let result = { played: false, duration: 0 };
                    if (preferBridge) {
                        result = await this.tryAudioBridgePlayback(candidate, normalizedTrack);
                        // [FIXED 1.0.93] The explicit-device path enters through
                        // play()'s loop, not through playSource(), so nothing
                        // armed the bridge start watchdog here: `playAudio()`
                        // returning true only proves the pipeline was built, and
                        // a built-but-silent bridge means a playing UI over no
                        // sound with no recovery. Arm the same watchdog playSource
                        // arms.
                        if (result.played && requestId === this.playbackRequestId) {
                            this.armBridgeStartWatchdog(candidate, normalizedTrack, 0);
                        }
                    }
                    if (!result.played) {
                        result = await this.playSource(candidate, player, normalizedTrack);
                    }
                    if (requestId !== this.playbackRequestId) return false;
                    if (!result.played) continue;
                    mpLog('[MusicPlayerService] playback started:', normalizedTrack.name, candidate.substring(0, 48));
                    played = true;
                    duration = result.duration;
                    this.activeCandidateIndex = candidates.indexOf(candidate);
                    if (candidate !== source) {
                        normalizedTrack.streamUrl = candidate;
                        mpLog('[MusicPlayerService] playback fallback succeeded:', normalizedTrack.name);
                    }
                    break;
                } catch (error) {
                    lastError = error;
                    mpLog('[MusicPlayerService] source failed, trying fallback:', error);
                }
            }

            if (!played && this.audioBridge) {
                const device = String(this.audioBridge.getAudioDevice?.() || '');
                if (device && device !== 'default') {
                    mpLog('[MusicPlayerService] trying default audio device');
                    this.audioBridge.setAudioDevice('default');
                    for (const candidate of candidates) {
                        try {
                            const result = await this.tryAudioBridgePlayback(candidate, normalizedTrack);
                            // [FIXED 1.0.93] `continue`, not `break`: one transient
                            // refusal during the device switch must not discard the
                            // remaining fallback URLs.
                            if (!result.played) continue;
                            played = true;
                            duration = result.duration;
                            normalizedTrack.streamUrl = candidate;
                            try {
                                storage.set('audio_output_device', 'default');
                            } catch (_) {}
                            break;
                        } catch (error) {
                            lastError = error;
                        }
                    }
                }
            }

            if (!played) {
                mpLog('[MusicPlayerService] playback failed', JSON.stringify({
                    preferAudioBridge: _preferAudioBridge,
                    preferBridgeForLocal: preferBridge,
                    local: normalizedTrack.sourceType !== 'stream',
                    soundPlayerUsable: !!(player && typeof player.play === 'function'),
                    audioBridgeUsable: !!(this.audioBridge && this.audioBridge.playAudio),
                    device: this.audioBridge?.getAudioDevice ? String(this.audioBridge.getAudioDevice() || '') : '',
                    bridgeError: this.audioBridge?.getLastError ? String(this.audioBridge.getLastError() || '') : '',
                    candidates: candidates.length,
                    track: normalizedTrack.path.substring(0, 32),
                    lastError: lastError ? String(lastError) : ''
                }));
                this.noteOutputFailure();
                throw (lastError || new Error('播放失败'));
            }
            this.noteOutputSuccess();

            if (requestId !== this.playbackRequestId) return false;

            const playlistIndex = options && typeof options.playlistIndex === 'number' && options.playlistIndex >= 0
                ? options.playlistIndex
                : this.state.playlist.findIndex((item) => item.path === normalizedTrack.path || item.streamUrl === normalizedTrack.streamUrl);
            const nextPlaylist = this.state.playlist.slice();
            if (playlistIndex >= 0) {
                nextPlaylist[playlistIndex] = normalizedTrack;
            }
            // Only the playing track needs its lyric text in memory; the rest are
            // re-read from the sidecar when they start. Keeping every parsed lyric
            // alive was a steady leak in long sessions.
            // [FIXED 1.0.93] Guard the cull with playlistIndex >= 0: with -1
            // (queue-external track) the old loop stripped lyricText from EVERY
            // entry including the playing one.
            if (playlistIndex >= 0) {
                for (let i = 0; i < nextPlaylist.length; i += 1) {
                    if (i === playlistIndex) continue;
                    const entry = nextPlaylist[i];
                    if (entry && entry.lyricText) {
                        nextPlaylist[i] = { ...entry, lyricText: '' };
                    }
                }
            }
            this.resetPlaybackReport(normalizedTrack);
            this.playbackPrepared = true;
            this.needsStreamRefresh = false;
            this.audioBridgeObservedPlaying = false;
            this.updateState({
                currentTrack: normalizedTrack,
                isPlaying: true,
                position: 0,
                duration,
                lyricLines,
                playlist: nextPlaylist,
                playlistIndex: playlistIndex >= 0 ? playlistIndex : -1,
                error: ''
            });
            this.startProgressTimer();
            // [FIX 2.0.3 pill] `lyricLines` here comes from the on-disk .lrc only
            // (readLyricFile above). For stream tracks there IS no sidecar, so
            // the pill showed only "歌名 · 歌手" forever — the network lyric
            // fetch (ensureLyricsForCurrentTrack) used to run solely on restore
            // and on fullscreen open, which is why lyrics "appeared" only after
            // visiting the fullscreen page. Fire-and-forget when empty: it
            // fetches by mid and emits stateChanged, which repaints the pill.
            if (!lyricLines.length && normalizedTrack.sourceType === 'stream') {
                void this.ensureLyricsForCurrentTrack();
            }
            if (this.pendingSeekAfterPlay > 0) {
                const seekPosition = this.pendingSeekAfterPlay;
                this.pendingSeekAfterPlay = 0;
                this.seek(seekPosition);
            }
            this.prefetchNextTrack();
            this.refreshBackgroundQueue();
            this.savePlayerState();
            return true;
        } catch (error: any) {
            if (requestId === this.playbackRequestId) {
                mpLog('[MusicPlayerService] play error:', error);
                this.playbackPrepared = false;
                // [FIXED 1.0.93] Keep the previous track's metadata on failure:
                // wiping currentTrack/lyrics orphaned a track that was playing
                // seconds ago; only the playing state is actually wrong now.
                this.updateState({
                    isPlaying: false,
                    error: error?.message || '播放失败'
                });
                this.stopProgressTimer();
            }
            return false;
        }
    }

    async pause() {
        try {
            // [FIXED 1.0.88] Pause must fully RELEASE the hw PCM, not park it:
            // - a PAUSED gstreamer bridge pipeline keeps the device open, and
            // - the runtime's YSoundPlayer native player ALSO keeps the device
            //   open while paused, which blocks the home-screen system player
            //   (its one open attempt fails with EBUSY and it never retries).
            // So pause stops BOTH engines outright and remembers the position;
            // resume() replays and seeks back through `pendingSeekAfterPlay`.
            this.pendingSeekAfterPlay = Math.max(0, this.state.position || 0);
            this.playbackPrepared = false;
            if (this.audioBridge && typeof this.audioBridge.stopAudio === 'function') {
                this.audioBridge.stopAudio();
            }
            try {
                // [FIXED 1.0.93] Await the release so a fast pause→resume (or
                // the system player grabbing the device right after) cannot race
                // the async release that pause exists to guarantee.
                await releaseAudioDevice();
            } catch (_) {}
            const player = this.soundPlayer;
            if (player && typeof player.stop === 'function') {
                player.stop();
            }
            this.updateState({ isPlaying: false });
            this.stopProgressTimer();
        } catch (error) {
            mpLog('[MusicPlayerService] pause error:', error);
        }
    }

    async resume(): Promise<boolean> {
        this.init();
        const track = this.state.currentTrack;
        if (!track) {
            return false;
        }
        if (!this.playbackPrepared) {
            // [FIXED 1.0.87] pause() on the bridge path closes the pipeline (to
            // free the hw PCM for the system player); `pendingSeekAfterPlay` was
            // saved there, and play() seeks back to it after the fresh start.
            return this.play(track);
        }
        try {
            const player = this.soundPlayer;
            if (player && typeof player.resume === 'function') {
                player.resume();
            } else if (!this.audioBridge || !this.audioBridge.resumeAudio) {
                return false;
            } else {
                this.audioBridge.resumeAudio();
            }
            this.updateState({ isPlaying: true, error: '' });
            this.startProgressTimer();
            return true;
        } catch (error) {
            mpLog('[MusicPlayerService] resume error:', error);
            return false;
        }
    }

    /** Bridge seeks are refused until the pipeline reaches PAUSED/PLAYING, and a
     *  local file can be told to seek before that happens. Rather than reporting
     *  "unsupported" on the first refusal, retry briefly and only give up once
     *  the pipeline has had time to settle. */
    private retryBridgeSeek(target: number, attempt: number) {
        const bridge = this.audioBridge;
        if (!bridge || !bridge.seekAudio) return;
        const delay = attempt === 0 ? 120 : 220;
        setTimeout(() => {
            const current = this.state.currentTrack;
            // [FIXED 1.0.93] Compare against the requested seek target, not
            // state.position: the progress tick overwrites position from the
            // real (pre-seek) playhead, so the old guard could bail on every
            // retry and silently abandon the seek.
            if (!current || this.seekWatchTarget !== target) return;
            if (bridge.seekAudio(Math.floor(target * 1000)) !== false) {
                mpLog('[MusicPlayerService] seek accepted on retry', JSON.stringify({ target, attempt }));
                return;
            }
            if (attempt < 2) {
                this.retryBridgeSeek(target, attempt + 1);
                return;
            }
            mpLog('[MusicPlayerService] seek refused after retries:', Math.floor(target));
            // Local files are handled by the system player, which does support
            // seeking; surfacing an error there is wrong, and for streams the
            // playback is still progressing, so a red banner helps nobody.
            this.seekRecoveryDone = true;
        }, delay);
    }

    seek(position: number) {
        const target = Math.max(0, Number(position) || 0);
        try {
            const player = this.soundPlayer;
            if (player && player.seek) {
                this.lastSeekPosition = target;
                this.lastSeekAt = Date.now();
                this.updateState({ position: target });
                player.seek(target);
                return;
            }
            if (this.audioBridge && this.audioBridge.seekAudio) {
                this.lastSeekPosition = target;
                this.lastSeekAt = Date.now();
                this.seekWatchTarget = target;
                this.seekWatchDeadline = Date.now() + 3000;
                this.seekRecoveryDone = false;
                this.updateState({ position: target });
                if (this.audioBridge.seekAudio(Math.floor(target * 1000)) === false) {
                    // Not fatal: the pipeline may not be ready yet.
                    this.retryBridgeSeek(target, 0);
                }
            }
        } catch (error) {
            mpLog('[MusicPlayerService] seek error:', error);
        }
    }

    stop() {
        this.playbackRequestId += 1;
        this.resetPlaybackReport(null);
        this.playbackPrepared = false;
        this.needsStreamRefresh = false;
        this.audioBridgeObservedPlaying = false;
        const player = this.soundPlayer;
        if (player && typeof player.stop === 'function') {
            try {
                player.stop();
            } catch (error) {
                mpLog('[MusicPlayerService] stop error:', error);
            }
        } else if (this.audioBridge && this.audioBridge.stopAudio) {
            try {
                this.audioBridge.stopAudio();
            } catch (error) {
                mpLog('[MusicPlayerService] stop error:', error);
            }
        }
        this.stopProgressTimer();
        this.updateState({
            currentTrack: null,
            isPlaying: false,
            position: 0,
            duration: 0,
            lyricLines: [],
            currentLyricIndex: -1,
            playlistIndex: -1,
            error: ''
        });
    }

    toggle(track?: DownloadedTrack) {
        if (track && this.state.currentTrack?.path !== track.path) {
            return this.play(track);
        }
        if (this.state.isPlaying) {
            this.pause();
            return Promise.resolve(true);
        }
        if (this.state.currentTrack) {
            this.resume();
            return Promise.resolve(true);
        }
        if (track) {
            return this.play(track);
        }
        return Promise.resolve(false);
    }

    formatTime(seconds: number): string {
        const totalSeconds = Math.max(0, Math.floor(seconds || 0));
        const minutes = Math.floor(totalSeconds / 60);
        const remainSeconds = totalSeconds % 60;
        return `${minutes}:${remainSeconds.toString().padStart(2, '0')}`;
    }

    progressPercent(): number {
        if (!this.state.duration) return 0;
        return Math.min(100, Math.max(0, (this.state.position / this.state.duration) * 100));
    }

    getCurrentLyricText(): string {
        const index = this.state.currentLyricIndex;
        if (index < 0 || index >= this.state.lyricLines.length) {
            return this.state.lyricLines.length ? this.state.lyricLines[0].text : '暂无歌词';
        }
        return this.state.lyricLines[index].text;
    }

    getCurrentLyricTranslation(): string {
        const index = this.state.currentLyricIndex;
        if (index < 0 || index >= this.state.lyricLines.length) {
            return '';
        }
        return this.state.lyricLines[index].translation || '';
    }

    getLyricWindow(range: number = 2): ParsedLyricLine[] {
        if (!this.state.lyricLines.length) {
            return [];
        }
        const centerIndex = this.state.currentLyricIndex < 0 ? 0 : this.state.currentLyricIndex;
        const start = Math.max(0, centerIndex - range);
        const end = Math.min(this.state.lyricLines.length, centerIndex + range + 1);
        return this.state.lyricLines.slice(start, end);
    }
}

export const musicPlayer = new MusicPlayerService();

/**
 * [RECOVERED] the frozen bundle the module builds last (`w` in the bytecode).
 * app.js does `(await import('./musicPlayer')).<d>.setPreferAudioBridge(...)`,
 * i.e. it reads `setPreferAudioBridge` off this object, so the object must be
 * exported. Property order matches the bytecode's `define_field` order.
 */
export const backgroundPlayback = Object.freeze({
    isBackgroundPlaybackEnabled,
    loadBackgroundPlaybackSetting,
    setBackgroundPlaybackEnabled,
    stopLeftoverAudio,
    LYRIC_TIME_OFFSET,
    setPreferAudioBridge,
    musicPlayer
});
