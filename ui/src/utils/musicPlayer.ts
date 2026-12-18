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
import { recordLocalPlay } from './localHistory';
import { createSoundPlayerEngine, EngineEvent, PlayerEngine } from './soundPlayerEngine';
// [2.1.44] Second playback backend: PenMusic's ffmpeg|aplay pipeline, ported to
// `jsapi/src/PenAudio/` and exposed as `sixi.PenAudio`. Selectable in settings.
import { createPenMusicEngine } from './penMusicEngine';
// [2.1.37] System media card. This imports the foreground half only — the
// Provider must never be imported from page code, or the bundler hoists it into
// a shared chunk and the `providers/systemProvider` entry collapses into a stub.
import { systemPlayback } from './systemPlayback';
import { MEDIA_SOURCE } from './systemMediaContract';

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

/** [2.1.44] Playback engine choice: `system` = platform soundPlayer (default),
 *  `penmusic` = PenMusic's ffmpeg|aplay pipeline (native port in
 *  `jsapi/src/PenAudio/`, wrapped by `penMusicEngine.ts`). */
const PLAYER_ENGINE_KEY = 'player_engine';

export type PlayerEngineKind = 'system' | 'penmusic';

export const PLAYER_ENGINE_CHOICES: Array<{ id: PlayerEngineKind; name: string }> = [
    { id: 'system', name: '系统播放器' },
    { id: 'penmusic', name: 'PenMusic 引擎' }
];

let _playerEngineKind: PlayerEngineKind = 'system';

/** [2.1.44] Current engine choice (in-memory mirror of the persisted setting). */
export function getPlayerEngineKind(): PlayerEngineKind {
    return _playerEngineKind;
}

/** [2.1.44] Load the engine choice at startup (before `musicPlayer.init()`). */
export async function loadPlayerEngineSetting(): Promise<PlayerEngineKind> {
    try {
        const stored = await storage.get(PLAYER_ENGINE_KEY);
        if (stored === 'penmusic' || stored === 'system') {
            _playerEngineKind = stored;
        }
    } catch (error) {
        mpLog('[MusicPlayerService] engine setting load error:', error);
    }
    return _playerEngineKind;
}

// [RECOVERED] atom[37]; global flag `g` is part of the RegExp construction.
// [2.1.42] `\d{1,3}` minutes and 1–4 fractional digits: hand-edited local LRC
// files use `[0:12.34]` / `[00:12.3456]`, which used to miss the pattern and
// fall through to the untimed fallback that prints raw lines *including* the
// stamp (PStore ticket: 本地的双语歌词播放会显示时间).
const LRC_TIME_RE = /\[(\d{1,3}:\d{2}(?:[.:]\d{1,4})?)\]/g;
// [2.1.34] A global regex carries `lastIndex`, so `matchAll` needs a fresh
// one per line. Allocating it inside the per-line loop (one RegExp per lyric
// line, ~300 per song) was the hottest allocation in `parseLyricContent`;
// `split('')` the source into a module-level template instead.
const LRC_TIME_RE_GLOBAL = /\[(\d{1,3}:\d{2}(?:[.:]\d{1,4})?)\]/g;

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
// [2.1.0 REWRITE] `_preferAudioBridge` is GONE. There is one engine now: the
// platform `$falcon.soundPlayer`, wrapped by `soundPlayerEngine.ts` (the
// BetterPenNcm/PenMusic model). The native gst AudioBridge is no longer used
// for playback at all — see the header of soundPlayerEngine.ts for why. The
// `audioBridge` getter stays only for the media-key monitor (startMediaKeys),
// which has nothing to do with the speaker.

// ---------------------------------------------------------------------------
// lyric helpers (top-level functions l/h/d/y/g/p/f)
// ---------------------------------------------------------------------------

/** [RECOVERED] `l` — atom[0] `^\s+|\s+$`, non-global: first match only. */
function trimText(value: any): string {
    return String(value || '').replace(/^\s+|\s+$/, '');
}

/** [RECOVERED] `h` — `mm:ss[.:]mmm` -> seconds; 0 when unparsable. */
function parseLrcTimestamp(raw: any): number {
    const match = String(raw).match(/^(\d{1,3}):(\d{2})(?:[.:](\d{1,4}))?$/);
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

/** [2.1.42] Normalise full-width brackets so `［00:12.34］` parses like ASCII.
 *  Only the bracket characters are touched; lyric text is left untouched. */
function normalizeLyricLine(rawLine: any): string {
    return String(rawLine || '')
        .replace(/\uFEFF/g, '')
        .replace(/［/g, '[')
        .replace(/］/g, ']');
}

/** [RECOVERED] `f` — full LRC parser (plain, timestamped and karaoke lines). */
function parseLyricContent(content: any): ParsedLyricLine[] {
    if (!content) return [];
    const parsed: any[] = [];
    const untimed: string[] = [];
    content.split('\n').forEach((rawLine: any) => {
        const line = normalizeLyricLine(rawLine);
        if (!trimText(line) || isMetaOrCredit(line)) return;

        const karaoke = parseKaraokeLine(line);
        if (karaoke) {
            parsed.push(karaoke);
            return;
        }

        LRC_TIME_RE_GLOBAL.lastIndex = 0;
        const stamps = Array.from(line.matchAll(LRC_TIME_RE_GLOBAL));
        if (stamps.length) {
            const text = cleanLyricLine(line) || '...';
            stamps.forEach((match: any) => {
                parsed.push({ time: parseLrcTimestamp(match[1]), text });
            });
            return;
        }

        // [2.1.42] A line without a stamp that follows a timed line is the
        // translation track of hand-made bilingual LRC files (the translation
        // is written under the original without its own timestamp). Attach it
        // to the previous timed line instead of dropping it.
        const plain = cleanLyricLine(line);
        if (!plain) return;
        const previous = parsed[parsed.length - 1];
        if (previous && !previous.translation && previous.text !== plain) {
            previous.translation = plain;
            return;
        }
        untimed.push(plain);
    });

    if (!parsed.length) {
        // [RECOVERED] fallback: untimed lyrics get 3-second synthetic stamps.
        // [2.1.42] strip timestamps / meta lines so a file whose stamps were
        // never recognised does not render `[00:12.34]` in the lyric area.
        untimed.forEach((text, index) => {
            parsed.push({ time: 3 * index, text });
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
        merged.push({
            time: line.time,
            text: line.text,
            translation: line.translation,
            wordTimings: line.wordTimings
        });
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
            .replace(/<[^>]+>/g, '')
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
            // [2.1.42] `/g` — an enhanced LRC line carries one `<mm:ss.xx>` per
            // word (`<00:12.34>Hello <00:12.70>world`). Removing only the first
            // tag left the rest of the stamps inside the displayed lyric
            // ("会显示时间"), and also broke translation pairing text equality.
            .replace(/<[^>]+>/g, '')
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

/** Hand the sound card back before starting a new stream.
 *
 * Stops both playback paths (the native bridge and `$falcon.soundPlayer`) and waits
 * briefly for the sink to reach NULL. Never kills anything: see `RELEASE_AUDIO_KEY`. */
export async function releaseAudioDevice(): Promise<string> {
    // [2.1.0] Still here, but only as the settings page's "hand the speaker
    // back to the system player" tool. It is NOT on the playback path any more
    // (the engine is the platform player itself). Returns the kernel's view of
    // the speaker PCM so the UI can show who holds it if the release failed.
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
    return pcmState || 'unknown';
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

/** [2.1.0 REWRITE] Kept as a no-op for API compatibility: `app.js` used to
 *  call `backgroundPlayback.setPreferAudioBridge(...)` off the frozen bundle.
 *  There is one engine now, so there is nothing to prefer. */
export function setPreferAudioBridge(_prefer: boolean) {
    void _prefer;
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



    private playbackReportTrackPath = '';
    private playbackReportSourceId = '';
    private playbackReportSentSeconds = 0;
    private playbackReportPending = false;
    private playbackRequestId = 0;

    /**
     * [2.1.0 REWRITE] The one playback engine (platform `$falcon.soundPlayer`,
     * wrapped PenMusic-style in soundPlayerEngine.ts). Created lazily on the
     * first `init()`; its events drive auto-advance and the progress UI.
     */
    private engine: PlayerEngine | null = null;
    private engineWired = false;
    /** [2.1.44] Unsubscribe handle for the engine event listener. */
    private unsubscribeEngine: (() => void) | null = null;
    /** Session token of the `engine.open()` that is allowed to drive state. */
    private engineSession = 0;
    /** Latest position/duration reported by the engine, in ms. */
    private enginePositionMs = 0;
    private engineDurationMs = 0;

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

    /** [PENMUSIC-PORT 1.0.95] Headset media-key controller + bind state. */
    private mediaKeyController: { bind(raw: any): Promise<boolean>; dispose(): Promise<any> } | null = null;
    private mediaKeysReady = false;

    /** [PENMUSIC-PORT 1.0.95] Sleep timer (PenMusic 定时播放). */
    readonly sleepTimer = createSleepTimer(() => {
        mpLog('[MusicPlayerService] sleep timer fired');
        void this.pause();
    });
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
        // [2.1.0 REWRITE] Legacy accessor, kept only for the settings-page
        // `releaseAudioDevice()` helper (module scope, line ~505) which still
        // talks to `$falcon.soundPlayer` directly. Playback never uses this.
        return $falcon.soundPlayer || null;
    }

    private get audioBridge(): any | null {
        return audioBridgeInstance || null;
    }



    /** [FIX 2.1.2] Real-time playback position in seconds, for consumers that
     *  need finer than the 1 Hz `state.position` (the now-pill karaoke tick
     *  polls this every 100 ms). `state.position` is throttled to whole
     *  seconds because it fans out to every subscriber; this is the live
     *  engine number with the seek's optimistic override applied. Falls back
     *  to `state.position` when the engine has not reported yet. */
    getPosition(): number {
        return this.enginePositionMs > 0 ? this.enginePositionMs / 1000 : Number(this.state.position) || 0;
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
            let restoredIndex = (savedIndex >= 0 && savedIndex < this.state.playlist.length) ? savedIndex : -1;
            // [2.1.43] -1 is a valid persisted state (the playing track was
            // removed from the queue). Only fall back to the current track's
            // position when the snapshot does not say so explicitly.
            if (restoredIndex < 0 && savedIndex !== -1) {
                const savedPath = saved.currentTrack && saved.currentTrack.path;
                if (savedPath) {
                    restoredIndex = this.state.playlist.findIndex((item: any) => item.path === savedPath);
                }
            }
            this.state.playlistIndex = restoredIndex;
            this.state.currentTrack = (restoredIndex >= 0 && this.state.playlist[restoredIndex])
                || saved.currentTrack
                || this.state.playlist[0];

            this.playbackPrepared = false;
            this.needsStreamRefresh = true;
            // [2.1.0] A restored session is never "already playing": the engine
            // is the platform singleton and nothing of ours survives a process
            // restart. The UI shows the saved track paused; the user (or the
            // resume-on-launch policy below) starts it.
            this.state.isPlaying = false;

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

            // Duration: the saved snapshot is written on track change and the
            // platform reports the real one through an event once playback
            // starts; the metadata duration is the first estimate for the UI.
            this.state.duration = Number(track.duration || 0) || this.state.duration;

            this.state.currentLyricIndex = this.findCurrentLyricIndex(this.state.position, this.state.lyricLines);
            console.warn('[MP] restore: ok track=' + (this.state.currentTrack && this.state.currentTrack.name)
                + ' queue=' + this.state.playlist.length
                + ' playing=' + this.state.isPlaying
                + ' lyrics=' + this.state.lyricLines.length);
            this.emit('stateChanged', this.getState());
            if (this.state.isPlaying) {
                this.startProgressTimer();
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
        // [2.1.0 REWRITE] Position/duration come from the engine's events (20-25
        // Hz from the platform, see onEngineEvent); auto-advance comes from the
        // engine's `ended` event. This 480 ms timer only does what is NOT event
        // driven: publish position to the UI, listening-history credit, next-track
        // prefetch and the background queue. There is no second engine to poll
        // any more, so the old bridge branch, EOS tick, seek watch and route
        // re-check are gone.
        this.progressTimer = setInterval(() => {
            if (!this.state.isPlaying) return;

            // [2.1.42] The system media service owns the decoder while the card is
            // on: our engine reports nothing, so poll the service for the play head.
            if (systemPlayback.isEnabled() && systemPlayback.getAlbumKey()) {
                void this.pollSystemState();
                return;
            }

            this.maybeReportListening();

            const position = this.enginePositionMs / 1000;
            let duration = this.engineDurationMs > 0
                ? this.engineDurationMs / 1000
                : Number(this.state.duration || 0);
            if (this.engineDurationMs > 0 && this.state.duration !== duration) {
                this.updateState({ duration });
            }

            const now = Date.now();
            void now;

            // A reopen (seek) reports the old play head for a few events; do not
            // let the UI snap back to the pre-seek position.
            if (this.lastSeekPosition !== null) {
                if (position <= 1 && this.lastSeekPosition > 1 && now - this.lastSeekAt < 1600) {
                    // keep state.position (already set to the target by seek())
                    this.lastSeekPosition = null;
                    return;
                }
                if (Math.abs(position - this.lastSeekPosition) <= 2 || now - this.lastSeekAt >= 1600) {
                    this.lastSeekPosition = null;
                } else if (position < this.lastSeekPosition && now - this.lastSeekAt < 1600) {
                    return;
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
                    error: this.state.error
                }));
            }
            const emitSecond = Math.floor(position);
            if (emitSecond !== this.lastEmittedSecond || duration !== this.state.duration) {
                this.lastEmittedSecond = emitSecond;
                this.updateState({ position, duration });
            }
        }, 480) as unknown as number;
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

    private stopProgressTimer() {
        if (this.progressTimer !== null) {
            clearInterval(this.progressTimer);
            this.progressTimer = null;
        }
    }

    private systemPollBusy = false;

    /** [2.1.42] Mirror the system media service's play head into our state while
     *  the card owns playback (and notice a pause sent from the card). */
    private async pollSystemState(): Promise<void> {
        if (this.systemPollBusy) return;
        this.systemPollBusy = true;
        try {
            const ms = await systemPlayback.position();
            const playing = await systemPlayback.playing();
            if (!systemPlayback.isEnabled() || !systemPlayback.getAlbumKey()) return;
            if (!this.state.isPlaying) return;
            if (!playing) {
                // Paused from the card/keys: stop ticking until resume().
                this.pendingSeekAfterPlay = Math.max(0, Number(this.state.position) || 0);
                this.updateState({ isPlaying: false });
                this.stopProgressTimer();
                return;
            }
            const position = Math.max(0, Number(ms) / 1000);
            const second = Math.floor(position);
            if (second !== this.lastEmittedSecond) {
                this.lastEmittedSecond = second;
                this.updateState({ position });
            }
        } catch (error) {
            mpLog('[MP] system poll failed', String(error));
        } finally {
            this.systemPollBusy = false;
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

    /** [2.1.43] Remove one row from the play queue (the fullscreen player's
     *  「播放列表」panel). When the playing track's own row is removed the
     *  audio keeps running; `playlistIndex` becomes -1 so nothing is
     *  highlighted and the walkers continue from the head/tail. */
    removeFromPlaylist(index: number): boolean {
        const playlist = this.state.playlist || [];
        if (index < 0 || index >= playlist.length) {
            return false;
        }
        const nextPlaylist = playlist.slice();
        nextPlaylist.splice(index, 1);
        let nextIndex = this.state.playlistIndex;
        if (index < nextIndex) {
            nextIndex -= 1;
        } else if (index === nextIndex) {
            nextIndex = -1;
        }
        this.updateState({ playlist: nextPlaylist, playlistIndex: nextIndex });
        this.savePlayerState();
        return true;
    }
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


    /** Start watching the audio route.
     *
     *  Called from `app.js` on launch, not from `play()`. Starting it lazily on
     *  the first track meant a headset connected *before* pressing play was only
     *  discovered seconds after playback had started on the speaker — which is
     *  exactly when the "connect to Bluetooth?" prompt used to show up, with the
     *  music already audible outside.
     */
    init(): void {
        // [2.1.0 REWRITE] No route watcher, no amixer route forcing, no wired
        // jack listener: output routing (speaker / wired / Bluetooth) is the
        // system's job now, exactly as in PenMusic/BetterPenNcm. What remains:
        // the one engine and the headset buttons.
        this.initEngine();
        this.initMediaKeys();
    }

    /** Create the engine once and route its events into player state. */
    private initEngine(): void {
        if (this.engineWired) return;
        try {
            this.engine = _playerEngineKind === 'penmusic'
                ? createPenMusicEngine()
                : createSoundPlayerEngine();
        } catch (error) {
            mpLog('[MP] engine init failed:', String(error));
            return;
        }
        this.engineWired = true;
        this.unsubscribeEngine = this.engine.on((event) => this.onEngineEvent(event));
    }

    /** [2.1.44] Swap the playback backend and persist the choice. A track that
     *  is currently playing is reopened on the new engine at the same position
     *  so switching in the settings page does not lose the play head. */
    async switchPlayerEngine(kind: PlayerEngineKind): Promise<PlayerEngineKind> {
        const next: PlayerEngineKind = kind === 'penmusic' ? 'penmusic' : 'system';
        if (next === _playerEngineKind) {
            return next;
        }
        _playerEngineKind = next;
        try {
            await storage.set(PLAYER_ENGINE_KEY, next);
        } catch (error) {
            mpLog('[MP] engine setting save error:', error);
        }
        const wasPlaying = !!this.state.isPlaying;
        const pos = Number(this.state.position) || 0;
        const track = this.state.currentTrack;
        if (this.unsubscribeEngine) {
            try { this.unsubscribeEngine(); } catch (_) { /* ignore */ }
            this.unsubscribeEngine = null;
        }
        if (this.engine) {
            try { await this.engine.stop(); } catch (_) { /* ignore */ }
        }
        this.engine = null;
        this.engineWired = false;
        this.initEngine();
        mpLog('[MP] engine switched:', next);
        if (wasPlaying && track) {
            this.pendingSeekAfterPlay = pos;
            try {
                await this.play(track, { autoAdvance: true });
            } catch (_) {
                // the play path already records its own failure state
            }
        }
        return next;
    }

    private onEngineEvent(event: EngineEvent): void {
        const engine = this.engine;
        if (!engine) return;
        switch (event.type) {
            case 'started':
                // only the CURRENT session may drive state
                this.engineSession = event.session;
                return;
            case 'position':
                this.enginePositionMs = event.positionMs;
                return;
            case 'duration':
                this.engineDurationMs = event.durationMs;
                return;
            case 'ended':
                this.onEngineEnded(event);
                return;
            case 'error':
                this.onEngineError(event);
                return;
            default:
                return;
        }
    }

    /** The platform reported end-of-stream for OUR task. Natural end => next
     *  track; `interrupted` (our own stop() outside the echo window, or the
     *  system taking the device) => stop cleanly, do not auto-advance. */
    private onEngineEnded(event: Extract<EngineEvent, { type: 'ended' }>): void {
        if (!this.state.isPlaying) return;
        if (event.reason !== 'natural') {
            mpLog('[MP] engine ended (interrupted)', JSON.stringify({ pos: event.positionMs }));
            return;
        }
        mpLog('[MP] advance from engine ended', JSON.stringify({ pos: event.positionMs, dur: event.durationMs }));
        this.playNextModeAction();
    }

    private onEngineError(event: Extract<EngineEvent, { type: 'error' }>): void {
        if (!this.state.isPlaying) return;
        mpLog('[MP] engine error:', event.message, String(event.positionMs));
        this.noteOutputFailure();
        this.playbackPrepared = false;
        this.stopProgressTimer();
        this.updateState({ isPlaying: false, error: event.message ? `播放出错: ${event.message}` : '播放出错' });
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
        // [2.1.43] `playlistIndex === -1` means the playing track was removed
        // from the queue (`removeFromPlaylist`) or never was part of it. Treat
        // it as "before the first row": next starts at the head, previous at
        // the tail, instead of falling back to index 0 and skipping a row.
        if (index < 0) {
            if (this.state.playMode === 'shuffle') {
                return Math.floor(Math.random() * playlist.length);
            }
            if (step === 1) {
                return 0;
            }
            return this.state.playMode === 'list_seq' ? -1 : playlist.length - 1;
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







    /** [RECOVERED] app shell calls this on show (true) / hide (false).
     *  [2.1.0] Only records the flag: with a single platform-owned engine there
     *  is no native queue to arm or reconcile. */
    setForeground(value: boolean) {
        this.foreground = value;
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
            engine: this.engine ? this.engine.describe().id : 'none',
            at: Date.now() % 100000
        }));
        if (!this.engine) {
            // Not a timing window any more (the engine imports the native module
            // lazily and never caches a miss), so this really is "unavailable".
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

            // [2.1.37] System media card hand-off.
            //
            // History: 1.0.69–1.0.81 shipped this, then it was removed because the
            // card never appeared. The real cause was found in the deleted
            // `providerContract.ts` note — importing the Provider from page code made
            // the bundler hoist it into a shared chunk and the Provider entry
            // collapsed into a stub, so the service never received a queue. The
            // Provider now lives in `ui/src/providers/systemProvider.ts` and shares
            // only the import-free `providerContract.ts` with this file.
            //
            // Off by default: handing over means the system decodes, so the in-app
            // player stops producing sound. The setting only appears when the
            // firmware actually exposes `$service_proxy`.
            if (systemPlayback.isEnabled()) {
                try {
                    const items = (this.state.playlist || []).map((entry) => ({
                        id: String((entry as any).sourceId || (entry as any).songId || entry.path || ''),
                        source: MEDIA_SOURCE,
                        title: String(entry.name || ''),
                        artist: String(entry.artist || ''),
                        durationMs: Math.round(Number((entry as any).duration || 0) * 1000),
                        mediaUrl: String((entry as any).streamUrl || ''),
                        lyricText: String((entry as any).lyricText || '')
                    }));
                    // [2.1.42] `normalizedTrack` is a copy (`{...track}` above), so
                    // `playlist.indexOf(normalizedTrack)` was ALWAYS -1 and the hand-off
                    // started at track 0 no matter which song was tapped. Use the
                    // caller's index when given, else locate by path/url.
                    let handoffIndex = options && typeof options.playlistIndex === 'number' && options.playlistIndex >= 0
                        ? options.playlistIndex
                        : (this.state.playlist || []).findIndex((item) => item.path === normalizedTrack.path
                            || (!!item.streamUrl && item.streamUrl === normalizedTrack.streamUrl));
                    if (handoffIndex < 0 || handoffIndex >= items.length) handoffIndex = 0;
                    if (items.length && handoffIndex < items.length) {
                        await systemPlayback.play(items, handoffIndex, source);
                        this.updateState({
                            isPlaying: true,
                            error: '',
                            currentTrack: normalizedTrack,
                            position: 0,
                            duration: Number(normalizedTrack.duration || 0) || 0,
                            playlistIndex: handoffIndex,
                            lyricLines
                        });
                        // The system owns the decoder now: our engine never reports a
                        // play head, so the timer polls the service instead (it
                        // branches on systemPlayback in `startProgressTimer`).
                        this.startProgressTimer();
                        mpLog('[MP] handed off to system media service, album', systemPlayback.getAlbumKey());
                        return true;
                    }
                    mpLog('[MP] system hand-off skipped: empty queue');
                } catch (error) {
                    // Falling back keeps the app usable; the card just does not appear.
                    mpLog('[MP] system hand-off failed, playing in-app', String(error));
                }
            }

            let lastError: any = null;
            this.initEngine();
            const engine = this.engine;
            if (!engine) {
                throw new Error('播放器不可用');
            }
            // [2.1.0 REWRITE] One engine, one call per candidate. The platform
            // player is a singleton that owns the speaker; we never open a
            // second pipeline, so there is nothing to hand over, watch, or
            // release. `open()` stops the previous task first and swallows the
            // echo of that stop inside the engine, so a quick skip cannot be
            // mistaken for "track finished" (that was the old double-advance).
            // Pause/resume is a reopen: the position saved by pause() starts the
            // new task directly instead of opening at 0 and seeking again.
            const resumeMs = Math.floor(Math.max(0, this.pendingSeekAfterPlay || 0) * 1000);
            this.pendingSeekAfterPlay = 0;
            for (const candidate of candidates) {
                try {
                    const session = await engine.open({ locator: candidate, positionMs: resumeMs });
                    if (requestId !== this.playbackRequestId) return false;
                    if (!session) continue;
                    mpLog('[MP] playback started:', normalizedTrack.name, candidate.substring(0, 48), String(resumeMs));
                    played = true;
                    this.engineSession = session;
                    this.enginePositionMs = resumeMs;
                    this.engineDurationMs = 0;
                    // The platform reports duration through an event; the
                    // metadata duration is the first estimate for the UI.
                    duration = Number(normalizedTrack.duration || 0) || 0;
                    this.activeCandidateIndex = candidates.indexOf(candidate);
                    if (candidate !== source) {
                        normalizedTrack.streamUrl = candidate;
                        mpLog('[MP] playback fallback succeeded:', normalizedTrack.name);
                    }
                    break;
                } catch (error) {
                    lastError = error;
                    mpLog('[MP] source failed, trying fallback:', error);
                }
            }

            if (!played) {
                mpLog('[MP] playback failed', JSON.stringify({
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
            // [2.1.10] Local 「最近播放」: every track the player actually starts is
            // recorded locally (no cloud, no login).
            recordLocalPlay(normalizedTrack);
            this.playbackPrepared = true;
            this.needsStreamRefresh = false;
            this.updateState({
                currentTrack: normalizedTrack,
                isPlaying: true,
                position: resumeMs / 1000,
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
            this.prefetchNextTrack();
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

    async pause(): Promise<void> {
        // [2.1.37] When the system owns the session, stopping our own engine does
        // nothing (it never started) — the service has to be told.
        if (systemPlayback.isEnabled() && systemPlayback.getAlbumKey()) {
            try {
                this.pendingSeekAfterPlay = Math.max(0, this.state.position || 0);
                await systemPlayback.control('pause');
                this.updateState({ isPlaying: false });
                this.stopProgressTimer();
                return;
            } catch (error) {
                mpLog('[MP] system pause failed, falling back', String(error));
            }
        }
        // [2.1.0 REWRITE] The platform has no pause; pause IS stop (PenMusic
        // CAPABILITIES.pause === 'stop'). Remember the position; resume() reopens
        // from it. `engine.stop()` swallows the echo of this stop so the
        // "ended" event it provokes never triggers auto-advance.
        try {
            this.pendingSeekAfterPlay = Math.max(0, this.state.position || 0);
            this.playbackPrepared = false;
            if (this.engine) {
                await this.engine.stop();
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
        // [2.1.37] Same ownership rule as pause: resume is the service's `play`.
        if (systemPlayback.isEnabled() && systemPlayback.getAlbumKey()) {
            try {
                const ok = await systemPlayback.control('play');
                if (ok) {
                    this.updateState({ isPlaying: true });
                    // pause() stopped the ticker; resume restarts it.
                    this.startProgressTimer();
                    return true;
                }
            } catch (error) {
                mpLog('[MP] system resume failed, falling back', String(error));
            }
        }
        // [2.1.0 REWRITE] There is no resume() on the platform player either:
        // resume is `play(track)` and play() seeks back to pendingSeekAfterPlay
        // once the engine has started (see play()).
        return this.play(track);
    }

    seek(position: number) {
        const target = Math.max(0, Number(position) || 0);
        // [2.1.37] The service owns the decoder when the card is on; a reopen on our
        // engine would fight it for the speaker.
        if (systemPlayback.isEnabled() && systemPlayback.getAlbumKey()) {
            this.lastSeekPosition = target;
            this.lastSeekAt = Date.now();
            this.updateState({ position: target });
            void systemPlayback.control('seekPosition', { position: Math.floor(target * 1000) })
                .catch((error: any) => mpLog('[MP] system seek failed', String(error)));
            return;
        }
        // [2.1.0 REWRITE] Seek is "reopen": the platform player takes a
        // positionMs on playFile(). Reopen the CURRENT locator at the target.
        // Not playing: just remember it so the next play() starts there.
        try {
            const engine = this.engine;
            const track = this.state.currentTrack;
            if (!track) return;
            const locator = this.activeCandidates && this.activeCandidates.length
                ? this.activeCandidates[this.activeCandidateIndex] || track.streamUrl || track.path
                : (track.streamUrl || track.path);
            if (!this.state.isPlaying || !engine) {
                this.pendingSeekAfterPlay = target;
                this.lastSeekPosition = target;
                this.lastSeekAt = Date.now();
                this.updateState({ position: target });
                return;
            }
            const requestId = this.playbackRequestId;
            const duration = this.state.duration;
            this.lastSeekPosition = target;
            this.lastSeekAt = Date.now();
            this.enginePositionMs = target * 1000;
            this.updateState({ position: target });
            void engine.open({ locator, positionMs: Math.floor(target * 1000) }).then((session) => {
                if (requestId !== this.playbackRequestId || !session) return;
                this.engineSession = session;
                // duration is re-reported by the platform; keep the known one
                // so the bar does not flash to 0 during the reopen
                if (this.state.duration <= 0 && duration > 0) {
                    this.updateState({ duration });
                }
            }).catch((error) => {
                mpLog('[MusicPlayerService] seek reopen failed:', String(error));
            });
        } catch (error) {
            mpLog('[MusicPlayerService] seek error:', error);
        }
    }

    stop(): void {
        this.playbackRequestId += 1;
        this.resetPlaybackReport(null);
        this.playbackPrepared = false;
        this.needsStreamRefresh = false;
        // [2.1.0 REWRITE] One engine; its stop() swallows the end-of-stream
        // echo so a deliberate stop never looks like a finished track.
        if (this.engine) {
            void this.engine.stop();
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
