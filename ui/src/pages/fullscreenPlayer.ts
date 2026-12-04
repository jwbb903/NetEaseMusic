/**
 * [RECOVERED] ui/src/pages/fullscreenPlayer.ts  —  PulseBox v1.6.56
 *
 * Source lost between the surviving v1.6.39 tree and the shipped v1.6.56
 * artifact `miniapp-glibc-aarch64-dev.amr` (QuickJS 2020-07-05, bytecode
 * version 1).  Ground truth: `amr_recovery/disasm/fullscreenPlayer.txt`
 * (module `fullscreenPlayer.js`, 427 atoms, 53 functions) plus the v1.6.39
 * file `PulseBox/ui/src/pages/fullscreenPlayer.ts`, which is the base this
 * delta was applied to.
 *
 * Confidence: HIGH for behaviour and data shape (every opcode read), MEDIUM
 * for identifiers that the bundler mangled (plain function/import names are
 * not recoverable — see RECONSTRUCTION_RULES.md §1).
 *
 *   mangled                chosen name              evidence
 *   ---------------------  -----------------------  --------------------------------------
 *   C  (musicApi)          getCachedLike            sync 1-arg call, compared `null !==`
 *   D  (musicApi)          getLikeVersion           sync 0-arg call -> stored in favoriteVersion
 *   d  (musicApi)          getSongDetail            survives in the v1.6.39 tree
 *   y  (musicApi)          toggleSongLike           survives in the v1.6.39 tree
 *   m  (musicPlayer)       musicPlayer              closure var used as the singleton
 *   L  (musicPlayer)       LYRIC_TIME_OFFSET        added to currentTime in the word predicates
 *   a  (musicPlayer)       countWrappedLines        `Math.max(1, a(text, size, 456))`
 *   b  (musicPlayer)       measureTextWidth         `Math.ceil(b(segment, size) / 456)`
 *   i  (lyricConfig)       getAlignLeft             `data()`: call0 -> lyricAlignLeft
 *   a  (lyricConfig)       isWordMode               `data()`: call0 -> lyricWordLift
 *   b  (lyricConfig)       getShowTranslation       gates the translation in the line map
 *   h  (module helper)     buildLineMetrics         fclosure8 0 in <eval>, 228 bytes
 *   f  (module helper)     canUseWordMode           fclosure8 1, 42 bytes
 *   m  (module helper)     getMotionClass           fclosure8 2, 48 bytes
 *   _  (skip_previous.js)  skipPreviousIcon         asset module default (PNG url)
 *   _  (play.js)           playIcon                 asset module default (PNG url)
 *   _  (thumb_up.js)       thumbUpIcon              asset module default (PNG url)
 *
 * The three asset-module defaults are consumed by the *compiler-generated*
 * render function (`x`), not by hand-written code, so they appear here only as
 * the `require()` calls in `fullscreenPlayer.vue`; see that file's appendix.
 *
 * Delta vs v1.6.39 (see `PLANS/JS-fullscreenPlayer.md`):
 *   + lyric settings integration (lyricConfig: alignment, word mode, translation)
 *   + swipe-to-seek on the left panel (getTouchPoint / onPlaybackTouch*)
 *   + word-level karaoke (wordTimings, getWordClass / getWordStyle, lyric-word*)
 *   + motion/size classes per line (buildLineMetrics / getMotionClass)
 *   + netease favourite cache + versioning (getCachedLike / getLikeVersion)
 *   + lyric tick clock independent of the player (startLyricTick /
 *     stopLyricTick / tickLyricPosition / lyricSyncStamp / lyricSyncPosition)
 *   + onShow / onHide / beforeDestroy lifecycle, favoriteVersion,
 *     currentTrackAlias, playlist-item alias rendering
 *   - seekBackward / seekForward (-10s / +10s buttons) and SEEK_STEP removed
 *   - playPreviousTrack / playNextTrack no longer set playerState.error
 */

import 'sixi'; // [INFERRED] bytecode lists `sixi` as an import with no binding (side-effect only)
import { defineComponent } from 'vue';
// [GUESS] musicApi C and D are new v1.6.56 sync helpers; names chosen from
// their call sites (see the mapping table in the header).
import { getCachedLike, getLikeVersion, getSongDetail, toggleSongLike } from '../utils/musicApi';
import {
    musicPlayer,
    LYRIC_TIME_OFFSET, // [GUESS] name for musicPlayer export `L`
    countWrappedLines, // [GUESS] name for musicPlayer export `a`
    measureTextWidth,  // [GUESS] name for musicPlayer export `b`
    PlayerState,
    ParsedLyricLine,
    PlayMode
} from '../utils/musicPlayer';
import { getAlignLeft, isWordMode, getShowTranslation, getLyricMotion, LyricMode } from '../utils/lyricConfig';
import { openDetailForSong } from '../utils/songTap';
// `./db-3026c2f4.js`, `./paths-1027f638.js` and `./musicService-7035904c.js` are
// listed as imports with no bindings in the bytecode: side-effect-only imports.
import '../utils/db';
import '../utils/paths';
import '../utils/musicService';

type DisplayLyricLine = {
    /** Index inside the FULL parsed lyric array. Rows are windowed for
     *  rendering, so this is what keeps Vue's diff stable while the window
     *  slides (a positional key would reuse nodes with different text). */
    absIndex: number;
    /** Timestamp of the line, so tapping it can seek there. */
    time: number;
    text: string;
    translation?: string;
    active: boolean;
    displayLines: string[];
    wordTimings?: any[];
    lyricMode: LyricMode;
    fontSize: number;
    lineHeight: number;
    rowHeight: number;
    motionClass: string;
    lineClass: string;
    translationClass: string;
};

type WordTiming = {
    text: string;
    startTime: number;
    endTime: number;
};

/** [RECOVERED] literal 456 — the wrapping width used by buildLineMetrics. */
const LYRIC_LINE_WIDTH = 456;

/**
 * [PERF] How many lyric rows to keep rendered on each side of the active one.
 *
 * The recovered page rendered every line of the song, so a karaoke tick (a few
 * per second) rebuilt hundreds of vnodes even though only the active row can
 * change; the strip is only 234 px tall, so at most ~9 rows are ever visible.
 */
/** Tick period for the lyric clock, `lite` mode. */
const LYRIC_TICK_MS = 120;

/** Tick period for the lyric clock, `smooth` mode.
 *
 *  50 ms (20 Hz) is the point where the per-character transitions read as
 *  continuous; going lower only re-sends identical styles. */
const LYRIC_TICK_SMOOTH_MS = 50;

/** Tick period for the lyric clock, `fine` mode.
 *
 *  33 ms (30 Hz) — used when even 20 Hz sampling leaves a visible lag on fast
 *  syllables. Costs more CPU per second, which is why it is opt-in. */
const LYRIC_TICK_FINE_MS = 33;

/** Lift resolution, `lite` mode: 3 whole-pixel steps across the 6px travel. */
const WORD_LIFT_STEPS = 3;

/** Lift resolution, `fine` mode: 12 half-pixel steps. */
const WORD_LIFT_STEPS_FINE = 12;

const LYRIC_WINDOW_RADIUS = 6;

/** Memo for `buildLineMetrics` — see the note inside that function. */
const lineMetricsCache = new Map<string, { fontSize: number; lineHeight: number; rowHeight: number }>();

/**
 * [RECOVERED] `f` — canUseWordMode(line, active).
 *
 * Byte-exact chain: `active && !!line.wordTimings && wordTimings.length > 0 &&
 * wordTimings.length <= 160`.  The 160 cap is a literal in the bytecode
 * (`push_i16 160`).  Only a line that is *active* gets word-level karaoke.
 */
function canUseWordMode(line: ParsedLyricLine, active: boolean): boolean {
    return !!active
        && !!line.wordTimings
        && line.wordTimings.length > 0
        && line.wordTimings.length <= 160;
}

/**
 * [FIXED] Wrap Latin runs so `flex-wrap` cannot break a word in half, while
 * keeping ONE ANIMATION ITEM PER CHARACTER (the original behaviour).
 *
 * `expandWordTimings` in musicPlayer.ts emits one timing entry per character
 * (`Array.from(line.text)`) — that is the "每一个字都有算法算" behaviour of the
 * original, and `getWordClass` / `getWordStyle` are applied per character.
 *
 * Falcon has no `white-space` / `word-break` (falcon-styler/lib/validator.js
 * knows neither), so a flat per-character flex row with `flex-wrap: wrap` broke
 * English words mid-word ("yesterday" → 9 items, wrap after "yeste").
 *
 * The fix keeps the per-character timings and instead gives every group a
 * `chars` array:
 *   - CJK char / punctuation / space -> its own group with a single char,
 *     rendered as a bare <text> (nothing changes vs. the original).
 *   - a run of [A-Za-z0-9'’-]       -> one NOWRAP group holding all of its
 *     per-character items, so each character still animates on its own timeline
 *     but the group can only wrap between words.
 * `startTime`/`endTime` still span the whole group so `getWordClass`/
 * `getWordStyle` keep working whether they are called on the group or a char.
 */
/**
 * [FIX] Characters that never own a timeline of their own.
 *
 * In yrc output punctuation is frequently emitted either with a zero-length
 * span (`startTime == endTime`) or with no span at all. `getWordStyle()` needs
 * `duration > 0` to compute progress, so such an item could never receive the
 * lift offset and stayed flat while both its neighbours rose — the "symbol left
 * behind" jitter. Punctuation is therefore folded into the preceding animated
 * unit so it always rises together with the character it belongs to.
 */
const LYRIC_SYMBOL_ONLY = /^[\s,，、。．.·!！?？;；:：'"“”‘’()（）\[\]【】{}《》〈〉<>—–\-~～…_+=*/\\|&%￥$#@^`]+$/;

function groupWordTimings(timings: any[]): any[] {
    const groups: any[] = [];
    let current: any[] | null = null;
    const flush = () => {
        if (!current) return;
        const head = current[0];
        const tail = current[current.length - 1];
        groups.push({
            text: current.map((item: any) => String(item?.text ?? '')).join(''),
            startTime: head.startTime,
            endTime: tail.endTime,
            chars: current
        });
        current = null;
    };
    timings.forEach((source: any) => {
        // Work on a copy: the merge below rewrites `text`/`endTime`, and
        // buildDisplayLyrics() re-runs on every state sync, so mutating the
        // parsed lyric would append the same punctuation again each time.
        const timing = { ...source, text: String(source?.text ?? '') };
        const text = timing.text;

        if (text && LYRIC_SYMBOL_ONLY.test(text)) {
            const host = current && current.length
                ? current[current.length - 1]
                : (groups.length ? groups[groups.length - 1].chars.slice(-1)[0] : null);
            if (host) {
                host.text = String(host.text ?? '') + text;
                const hostEnd = Number(host.endTime) || 0;
                const symbolEnd = Number(timing.endTime) || 0;
                if (symbolEnd > hostEnd) {
                    host.endTime = timing.endTime;
                }
                const owner = groups.length ? groups[groups.length - 1] : null;
                if (owner && owner.chars.indexOf(host) >= 0) {
                    owner.text = owner.chars.map((item: any) => String(item?.text ?? '')).join('');
                    if (symbolEnd > (Number(owner.endTime) || 0)) {
                        owner.endTime = timing.endTime;
                    }
                }
                return;
            }
            // Nothing to attach to (line starts with punctuation): give it a
            // minimal span of its own so it can still animate.
            const loneStart = Number(timing.startTime) || 0;
            if (!(Number(timing.endTime) > loneStart)) {
                timing.endTime = loneStart + 0.016;
            }
        }

        const isLatinRun = /^[A-Za-z0-9'\u2019\u002d]$/.test(text);
        if (!isLatinRun) {
            flush();
            groups.push({
                text,
                startTime: timing.startTime,
                endTime: timing.endTime,
                chars: [timing]
            });
            return;
        }
        if (!current) {
            current = [timing];
            return;
        }
        current.push(timing);
    });
    flush();
    return groups;
}

/**
 * [RECOVERED] `m` — getMotionClass(active, distance).
 *
 * The four fade classes are byte-exact atoms; note `distance <= 1` (not `=== 1`).
 */
function getMotionClass(active: boolean, distance: number): string {
    if (active) {
        return 'lyric-item lyric-item-active';
    }
    if (distance <= 1) {
        return 'lyric-item lyric-item-near';
    }
    if (distance === 2) {
        return 'lyric-item lyric-item-mid';
    }
    if (distance === 3) {
        return 'lyric-item lyric-item-far';
    }
    return 'lyric-item';
}

/**
 * [RECOVERED] `h` — buildLineMetrics(line, active, displayLines).
 *
 * Computes { fontSize, lineHeight, rowHeight } once per line so the render
 * function does not re-measure on every frame.
 *
 *   const wordMode = canUseWordMode(line, active);
 *   const rowsForSize = (size) => !active ? 1
 *       : wordMode ? Math.max(1, countWrappedLines(line.text, size, 456))
 *       : displayLines.reduce((n, seg) => n + Math.max(1, Math.ceil(measureTextWidth(seg, size) / 456)), 0);
 *   let fontSize = active ? 24 : 14;
 *   const minRows = active ? 2 : 1;
 *   let rows = rowsForSize(fontSize);
 *   while (rows > minRows && fontSize > 17) { fontSize -= 1; rows = rowsForSize(fontSize); }
 *   const effectiveRows = wordMode ? rows : Math.min(rows, 2);
 *   const lineHeight  = Math.round(fontSize * 1.35);
 *   const height      = effectiveRows * lineHeight
 *                     + (line.translation && getShowTranslation() ? 19 : 0)
 *                     + 10;
 *   return { fontSize, lineHeight, rowHeight: Math.max(68, height) };
 *
 * Every literal above (24, 14, 2, 1, 17, 1.35, 2, 19, 10, 68, 456) is from the
 * function's opcode stream / constant pool.
 */
function buildLineMetrics(
    line: ParsedLyricLine,
    active: boolean,
    displayLines: string[]
): { fontSize: number; lineHeight: number; rowHeight: number } {
    // [PERF] The shrink-to-fit loop below walks fontSize 24..17 and calls the
    // NATIVE text measurer on every step (up to 8 bridge calls per row). Rows
    // are rebuilt whenever the active index moves, so this ran hundreds of times
    // per second. Metrics are a pure function of (text, active, translation
    // visibility), so memoise them — a song's lyric text never changes.
    const cacheKey = (active ? '1' : '0')
        + (getShowTranslation() ? '1' : '0')
        + '|' + line.text;
    const cachedMetrics = lineMetricsCache.get(cacheKey);
    if (cachedMetrics) {
        return cachedMetrics;
    }
    const wordMode = canUseWordMode(line, active);
    const rowsForSize = (size: number): number => {
        if (!active) {
            return 1;
        }
        if (wordMode) {
            // [RECOVERED] exact: `Math.max(1, a(t.text, size, 456))`
            return Math.max(1, countWrappedLines(line.text, size, LYRIC_LINE_WIDTH));
        }
        return displayLines.reduce(
            (total: number, segment: string) =>
                total + Math.max(1, Math.ceil(measureTextWidth(segment, size) / LYRIC_LINE_WIDTH)),
            0
        );
    };
    let fontSize = active ? 24 : 14;
    const minRows = active ? 2 : 1;
    let rows = rowsForSize(fontSize);
    while (rows > minRows && fontSize > 17) {
        fontSize -= 1;
        rows = rowsForSize(fontSize);
    }
    const effectiveRows = wordMode ? rows : Math.min(rows, 2);
    const lineHeight = Math.round(fontSize * 1.35);
    const height = effectiveRows * lineHeight
        + (line.translation && getShowTranslation() ? 19 : 0)
        + 10;
    const metrics = {
        fontSize,
        lineHeight,
        rowHeight: Math.max(68, height)
    };
    lineMetricsCache.set(cacheKey, metrics);
    return metrics;
}

/**
 * [RECOVERED] nested inside buildDisplayLyrics — splitLyricText(text, limit = 40).
 *
 * v1.6.56 replaced the v1.6.39 character loop with tokenisation.  Byte-exact
 * regex sits in the constant pool:
 *
 *   /\s+|[A-Za-z0-9]+(?:[.'’_-][A-Za-z0-9]+)*|[^\sA-Za-z0-9]/
 *
 * Tokens are appended to `current`; whenever `current.trim()` is non-empty and
 * the appended token would exceed `limit`, `current.trim()` is committed and the
 * token starts the next line (`token.trimStart()`).
 */
function splitLyricText(text: string, limit: number = 40): string[] {
    const normalized = (text || '').trim();
    if (!normalized) {
        return ['...'];
    }
    // [FIXED] The original regex has the /g flag; the recovered text
    // dropped it. Proven from the artifact: disasm/fullscreenPlayer.txt:3094-3096
    // pushes the pattern, then the compiled blob
    //   "\u0001\u0001\u0000\u00fb\u0000\u0000\u0000\u0008..."
    // and `RE_HEADER_FLAGS` is offset 0 (quickjs-2020-07-05/libregexp.c:103), so
    // byte 0 == 0x1 == LRE_FLAG_GLOBAL (libregexp.h:33, `1 << 0`).
    //
    // Without /g, `String.prototype.match` returns only the FIRST match, so
    // `tokens` was a single-token array and the whole line collapsed:
    //   "Yesterday, all my troubles seemed so far away" -> ["Yesterday"]
    //   "现在播放"                                 -> ["现"]
    // The loop then produced one segment containing that one token, and
    // `segments.length` was 1 so nothing was ever wrapped. Since
    // buildDisplayLyrics uses these segments as the row's `displayLines`, the
    // active lyric row rendered only the first word of the line.
    const tokens = normalized.match(/\s+|[A-Za-z0-9]+(?:[.'’_-][A-Za-z0-9]+)*|[^\sA-Za-z0-9]/g) || [normalized];
    const segments: string[] = [];
    let current = '';
    for (const token of tokens) {
        const next = current + token;
        if (current.trim() && next.length > limit) {
            segments.push(current.trim());
            current = token.trimStart();
        } else {
            current = next;
        }
    }
    if (current.trim()) {
        segments.push(current.trim());
    }
    return segments.length ? segments : [normalized];
}

export default defineComponent({
    data() {
        return {
            $page: {} as FalconPage<{ sourcePage?: string }>,
            sourcePage: '',
            /** Karaoke style cache (see `getWordStyle`). */
            wordStyleCache: {} as Record<string, { opacity: string; transform?: string }>,
            playerState: {
                currentTrackPath: '',
                currentTrackName: '未选择音乐',
                currentTrackArtist: '本地播放',
                currentTrackAlias: '',
                currentTrackCover: '',
                isPlaying: false,
                currentTime: 0,
                duration: 0,
                lyricLines: [] as DisplayLyricLine[],
                lyricOffset: 0,
                progressPercent: 0,
                playMode: 'list_loop' as PlayMode,
                error: '',
                playlist: [] as any[],
                playlistIndex: -1
            },
            viewMode: 'lyrics' as 'lyrics' | 'playlist',
            // [1.0.92] sleep timer (定时播放): 0 = off; otherwise minutes. The
            // countdown pauses playback (not stop — tracks stay queued) on expiry.
            sleepTimerMinutes: 0,
            sleepTimerEndsAt: 0,
            sleepTimerHandle: 0 as any,
            pendingSeekTarget: -1,
            // [RECOVERED] swipe-to-seek state
            swipeStartPoint: null as { x: number; y: number } | null,
            swipeStartPosition: 0,
            swipePreviewTarget: -1,
            isSeekingBySwipe: false,
            favoriteSongId: '',
            // [RECOVERED] the liked-cache generation; refreshFavoriteState only
            // re-fetches when the song or the generation changed.
            favoriteVersion: -1,
            currentSongLiked: false,
            favoriteBusy: false,
            favoriteStatus: '',
            favoriteStatusTimer: null as any,
            // [RECOVERED] independent lyric clock
            lyricTickTimer: null as any,
            /** Manual lyric scroll, in px, added on top of `playerState.lyricOffset`. */
            lyricDragOffset: 0,
            lyricDragLastY: 0,
            lyricDragging: false,
            /** Touch origin for tap-vs-drag discrimination (see onLyricTouch*). */
            lyricTouchStartY: null as null | number,
            lyricTouchStartAt: 0,
            lyricTouchMoved: false,
            /** Auto-scroll stays suspended until this timestamp. */
            lyricManualUntil: 0,
            lyricSyncStamp: 0,
            lyricSyncPosition: 0,
            // [RECOVERED] lyric settings snapshotted into data
            // [FIXED] translationEnabled tracks the third setting; it used to be
            // read live from getShowTranslation() while alignment and word mode
            // were snapshotted, so the three disagreed with each other.
            // [PERF] karaoke render gate — see tickLyricPosition / karaokeSignature
            lastKaraokeSignature: '',
            lastProgressPush: 0,
            lyricBuiltActive: -2,
            lyricSourceLength: -1,
            // [PERF] karaoke style step cache — see getWordStyle
            lyricAlignLeft: getAlignLeft(),
            lyricWordLift: isWordMode(),
            /** 'fine' | 'smooth' | 'lite' — all three keep the transitions; they
             *  differ in clock period and lift resolution. */
            lyricMotion: getLyricMotion(),
            translationEnabled: getShowTranslation()
        };
    },
    mounted() {
        const options = this.$page.options || {};
        this.sourcePage = options.sourcePage || '';
        this.syncPlayerState(musicPlayer.getState());
        musicPlayer.on('stateChanged', (state: PlayerState) => {
            this.syncPlayerState(state);
        });
        musicPlayer.on('playlistPrefetched', (state: PlayerState) => {
            this.syncPlayerState(state);
        });
        // Endless feeds (private FM) append to the queue while playing; keep the
        // 播放列表 panel in sync instead of waiting for the next stateChanged.
        musicPlayer.on('playlistExtended', (state: PlayerState) => {
            this.syncPlayerState(state);
        });
        this.startLyricTick();
        // Lyrics can be missing here even when a track is loaded: the fetch
        // issued during `onLaunch` races the guest being suspended, so retry
        // from the page that actually shows them (see
        // `ensureLyricsForCurrentTrack`). Cheap when lyrics already exist.
        if (!musicPlayer.getState().lyricLines.length) {
            void musicPlayer.ensureLyricsForCurrentTrack();
        }
    },
    onShow() {
        this.startLyricTick();
        // [FIXED] The lyric settings were snapshotted into data() at creation
        // time and never refreshed, so a user who changed 歌词模式 / 左对齐 on
        // the settings page and came back kept seeing the old layout until the
        // page was recreated. Falcon pages stack (`navTo`), so this component
        // stays alive across that trip. Re-read the three settings here; the
        // page is also recreated on a cold start, so data() stays as the
        // initial value.
        this.refreshLyricSettings();
        this.syncPlayerState(musicPlayer.getState());
        if (!musicPlayer.getState().lyricLines.length) {
            void musicPlayer.ensureLyricsForCurrentTrack();
        }
    },
    onHide() {
        this.stopLyricTick();
    },
    beforeDestroy() {
        this.stopLyricTick();
        if (this.favoriteStatusTimer) {
            clearTimeout(this.favoriteStatusTimer);
            this.favoriteStatusTimer = null;
        }
        if (this.sleepTimerHandle) {
            clearTimeout(this.sleepTimerHandle);
            this.sleepTimerHandle = 0 as any;
        }
    },
    methods: {
        /** [1.0.92] Sleep timer: cycle 关 → 15 → 30 → 60 → 90 → 关 (minutes).
         *  Re-tapping while armed restarts from the next step in the cycle; the
         *  countdown pauses playback when it expires (playlist stays intact). */
        cycleSleepTimer() {
            const steps = [0, 15, 30, 60, 90];
            const next = steps[(steps.indexOf(this.sleepTimerMinutes) + 1) % steps.length];
            if (this.sleepTimerHandle) {
                clearTimeout(this.sleepTimerHandle);
                this.sleepTimerHandle = 0 as any;
            }
            this.sleepTimerMinutes = next;
            if (!next) {
                this.sleepTimerEndsAt = 0;
                return;
            }
            this.sleepTimerEndsAt = Date.now() + next * 60 * 1000;
            this.sleepTimerHandle = setTimeout(() => {
                this.sleepTimerHandle = 0 as any;
                this.sleepTimerMinutes = 0;
                this.sleepTimerEndsAt = 0;
                if (musicPlayer.getState().isPlaying) {
                    musicPlayer.pause();
                }
            }, next * 60 * 1000) as any;
        },
        sleepTimerLabel() {
            if (!this.sleepTimerMinutes) return '定时';
            const remainMs = Math.max(0, this.sleepTimerEndsAt - Date.now());
            const remainMin = Math.ceil(remainMs / 60000);
            return `定时 ${this.sleepTimerMinutes}′ ${remainMin}′`;
        },
        closeFullscreen() {
            $falcon.back();
        },
        pausePlayback() {
            musicPlayer.pause();
        },
        resumePlayback() {
            musicPlayer.resume();
        },
        async playPreviousTrack() {
            // [RECOVERED] v1.6.56 dropped the v1.6.39 `if (!ok) error = '没有上一首'`
            await musicPlayer.playPrevious();
        },
        async playNextTrack() {
            // [RECOVERED] v1.6.56 dropped the v1.6.39 `if (!ok) error = '没有下一首'`
            await musicPlayer.playNext();
        },
        cyclePlayMode() {
            musicPlayer.cyclePlayMode();
        },
        toggleViewMode() {
            this.viewMode = this.viewMode === 'lyrics' ? 'playlist' : 'lyrics';
        },
        /** [RECOVERED] `getTouchPoint` — normalises a Falcon touch event. */
        getTouchPoint(event: any): { x: number; y: number } | null {
            const list = (event?.touches && event.touches.length)
                ? event.touches
                : (event?.changedTouches || []);
            const touch = list[0];
            if (!touch) {
                return null;
            }
            const x = Number(touch?.pageX ?? touch?.clientX ?? touch?.x);
            const y = Number(touch?.pageY ?? touch?.clientY ?? touch?.y);
            if (isFinite(x) && isFinite(y)) {
                return { x, y };
            }
            return null;
        },
        /** [RECOVERED] `onPlaybackTouchStart` — arm swipe-to-seek. */
        onPlaybackTouchStart(event: any) {
            const point = this.getTouchPoint(event);
            if (!point || this.playerState.duration <= 0) {
                return;
            }
            this.swipeStartPoint = point;
            this.swipeStartPosition = this.pendingSeekTarget >= 0
                ? this.pendingSeekTarget
                : this.playerState.currentTime;
            this.swipePreviewTarget = this.swipeStartPosition;
            this.isSeekingBySwipe = false;
        },
        /** [RECOVERED] `onPlaybackTouchMove` — horizontal drag scrubs (0.45 s/px). */
        onPlaybackTouchMove(event: any) {
            if (!this.swipeStartPoint || this.playerState.duration <= 0) {
                return;
            }
            const point = this.getTouchPoint(event);
            if (!point) {
                return;
            }
            const dx = point.x - this.swipeStartPoint.x;
            const dy = point.y - this.swipeStartPoint.y;
            if (!this.isSeekingBySwipe && Math.abs(dx) < 24) {
                return;
            }
            if (!this.isSeekingBySwipe && Math.abs(dx) <= Math.abs(dy)) {
                return;
            }
            this.isSeekingBySwipe = true;
            const target = Math.max(
                0,
                Math.min(this.playerState.duration, this.swipeStartPosition + dx * 0.45)
            );
            this.swipePreviewTarget = target;
            this.playerState.currentTime = target;
            this.playerState.progressPercent = Math.max(
                0,
                Math.min(100, (target / this.playerState.duration) * 100)
            );
        },
        /** [RECOVERED] `onPlaybackTouchEnd` — commit the seek (also bound to touchcancel). */
        onPlaybackTouchEnd() {
            if (this.isSeekingBySwipe && this.swipePreviewTarget >= 0) {
                const target = this.swipePreviewTarget;
                this.pendingSeekTarget = target;
                musicPlayer.seek(target);
            }
            this.swipeStartPoint = null;
            this.swipePreviewTarget = -1;
            this.isSeekingBySwipe = false;
        },
        // [FIXED] The playlist rows used `:key="index"` while `playerState.playlist`
        // is replaced wholesale on every playerState event (this.onStateChange
        // assigns `playlist: state.playlist || []`). A positional key makes Vue
        // reuse the DOM node at each index and patch its text, so when the queue
        // changes length or reorders, the rows keep showing the previous track's
        // name/artist and the highlighted "now playing" row lands on the wrong
        // line until the whole list is rebuilt.
        //
        // Playlist entries come from several sources (netease, local files,
        // bilibili audio) and are typed `any[]`, so there is no guaranteed id.
        // Key on the identity fields that do exist, falling back to the index.
        trackKey(track: any, index: number): string {
            const id = track?.id ?? track?.mid ?? track?.cid ?? track?.songId ?? track?.url;
            if (id !== undefined && id !== null && id !== '') {
                return `t-${id}`;
            }
            return `t-${track?.name || ''}-${track?.artist || ''}-${index}`;
        },

        playPlaylistItem(index: number) {
            const track = this.playerState.playlist[index];
            if (track) {
                musicPlayer.play(track);
            }
        },
        /** [2.1.10] 「歌词详情」 — the small, low-contrast 「词」 chip at the
         *  lyric panel's bottom-right opens the CURRENT song's detail page
         *  (same page a long-press opens from the hub; no auto-play). Only
         *  NetEase tracks have a detail page. */
        openCurrentSongDetail() {
            const mid = this.getCurrentNeteaseSongId();
            if (!mid) return;
            const t: any = (musicPlayer.getState().currentTrack || {}) as any;
            openDetailForSong({
                mid,
                name: String(t.name || this.playerState.currentTrackName || ''),
                singer: String(t.artist || this.playerState.currentTrackArtist || ''),
                album: String(t.album || ''),
                albumImg: String(t.cover || this.playerState.currentTrackCover || ''),
                duration: Number(t.duration || this.playerState.duration || 0)
            } as any, { contextType: 'player', contextSongs: [] });
        },
        getCurrentNeteaseSongId(): string {
            const path = this.playerState.currentTrackPath || '';
            return path.indexOf('netease:') === 0 ? path.substring('netease:'.length) : '';
        },
        /**
         * [RECOVERED] `refreshFavoriteState` — v1.6.56 short-circuits on the
         * synchronous `getCachedLike()` result, then only re-fetches when the
         * song id or `getLikeVersion()` changed since the last fetch.
         */
        async refreshFavoriteState() {
            const songId = this.getCurrentNeteaseSongId();
            if (!songId) {
                this.favoriteSongId = '';
                this.currentSongLiked = false;
                return;
            }
            const cached = getCachedLike(songId);
            if (cached !== null) {
                this.favoriteSongId = songId;
                this.currentSongLiked = cached;
                return;
            }
            const version = getLikeVersion();
            if (songId !== this.favoriteSongId || version !== this.favoriteVersion) {
                this.favoriteSongId = songId;
                this.favoriteVersion = version;
                this.currentSongLiked = false;
                try {
                    const detail = await getSongDetail(songId);
                    this.currentSongLiked = !!detail?.liked;
                } catch (error) {
                    console.log('[fullscreenPlayer] refreshFavoriteState error:', error);
                }
            }
        },
        /** [RECOVERED] `setFavoriteStatus` — transient toast for 2200 ms. */
        setFavoriteStatus(status: string) {
            this.favoriteStatus = status;
            if (this.favoriteStatusTimer) {
                clearTimeout(this.favoriteStatusTimer);
            }
            this.favoriteStatusTimer = setTimeout(() => {
                this.favoriteStatus = '';
                this.favoriteStatusTimer = null;
            }, 2200);
        },
        async toggleFavorite() {
            const songId = this.getCurrentNeteaseSongId();
            if (!songId || this.favoriteBusy) {
                return;
            }
            this.favoriteBusy = true;
            const nextLiked = !this.currentSongLiked;
            try {
                const ok = await toggleSongLike(songId, nextLiked);
                if (!ok) {
                    this.setFavoriteStatus('收藏失败，请确认已登录');
                    return;
                }
                this.currentSongLiked = nextLiked;
                this.setFavoriteStatus(nextLiked ? '已收藏' : '已取消收藏');
            } catch (error) {
                console.log('[fullscreenPlayer] toggleFavorite error:', error);
                this.setFavoriteStatus('收藏异常');
            } finally {
                this.favoriteBusy = false;
            }
        },
        /**
         * [FIXED] Re-reads the three lyric settings from `lyricConfig` and
         * forces a lyric rebuild when any of them changed. Without this, a
         * settings change made while this page was stacked underneath the
         * settings page had no effect until the page was recreated.
         */
        refreshLyricSettings() {
            const alignLeft = getAlignLeft();
            const wordLift = isWordMode();
            const nextMotion = getLyricMotion();
            const motionChanged = nextMotion !== this.lyricMotion;
            const changed = alignLeft !== this.lyricAlignLeft
                || wordLift !== this.lyricWordLift
                || getShowTranslation() !== this.translationEnabled
                || motionChanged;
            this.lyricAlignLeft = alignLeft;
            this.lyricWordLift = wordLift;
            this.translationEnabled = getShowTranslation();
            this.lyricMotion = nextMotion;
            if (motionChanged) {
                // The tick period and the lift quantisation both follow this
                // setting, so the clock has to be re-created with the new one.
                this.stopLyricTick();
                this.startLyricTick();
            }
            if (changed && this.playerState.lyricLines.length) {
                // Drop the cached rows so the next syncPlayerState re-measures
                // them with the new settings instead of reusing them. Guarded on
                // a non-empty cache: with no lyrics both the active index and
                // the length are -1/0, so the reuse check would keep matching
                // and the placeholder would never be rebuilt anyway.
                this.playerState.lyricLines = [];
                this.playerState.lyricOffset = 0;
                this.lyricBuiltActive = -2;
                this.lyricSourceLength = -1;
            }
        },
        /** [RECOVERED] `startLyricTick` — created at most once per motion mode. */
        startLyricTick() {
            if (!this.lyricTickTimer) {
                this.lyricTickTimer = setInterval(() => this.tickLyricPosition(), this.lyricTickPeriod());
            }
        },
        lyricTickPeriod(): number {
            if (this.lyricMotion === 'lite') return LYRIC_TICK_MS;
            if (this.lyricMotion === 'fine') return LYRIC_TICK_FINE_MS;
            return LYRIC_TICK_SMOOTH_MS;
        },
        /** Steps across the 6px lift, matching `getWordStyle()` exactly.
         *  The signature gate compares these steps, so the two must agree or the
         *  clock either wastes updates or drops visible frames. */
        lyricLiftSteps(): number {
            if (this.lyricMotion === 'lite') return WORD_LIFT_STEPS;
            if (this.lyricMotion === 'fine') return WORD_LIFT_STEPS_FINE;
            return 6;
        },
        /* ------------------------------------------------- manual lyric scroll */
        /**
         * Drag the lyric column by hand.
         *
         * The column is not a `<scroller>`: it is a single translated wrapper
         * whose offset follows the active line, so a scroller would fight the
         * auto-scroll for ownership of that offset. Tracking the finger and
         * adding a manual delta on top keeps both, and the delta decays back to
         * zero a few seconds after the finger lifts so playback re-centres
         * itself without a jump.
         */
        onLyricTouchStart(event: any) {
            const point = this.getTouchPoint(event);
            if (!point) return;
            // Do NOT mark the gesture as a drag yet. Falcon dispatches `click`
            // from the touch sequence, and with `lyricDragging` set here the tap
            // handler bailed out on every tap — which is why tapping a lyric
            // line never seeked. The flag is raised on the first real movement
            // in `onLyricTouchMove` instead.
            this.lyricTouchStartY = point.y;
            this.lyricTouchStartAt = Date.now();
            this.lyricTouchMoved = false;
            this.lyricDragLastY = point.y;
        },
        onLyricTouchMove(event: any) {
            if (this.lyricTouchStartY === null) return;
            const point = this.getTouchPoint(event);
            if (!point) return;
            if (!this.lyricTouchMoved
                && Math.abs(point.y - this.lyricTouchStartY) > 4) {
                this.lyricTouchMoved = true;
                this.lyricDragging = true;
            }
            if (!this.lyricDragging) return;
            const delta = point.y - this.lyricDragLastY;
            this.lyricDragLastY = point.y;
            // Bounded by the rendered column so the list cannot be flung out of
            // the panel; 34px is the narrowest row height in either mode.
            const limit = Math.max(80, Math.min(720, this.playerState.lyricLines.length * 34));
            const next = this.lyricDragOffset + delta;
            this.lyricDragOffset = Math.max(-limit, Math.min(limit, next));
            this.lyricManualUntil = Date.now() + 1500;
        },
        onLyricTouchEnd() {
            const tapped = !this.lyricTouchMoved
                && this.lyricTouchStartY !== null
                && (Date.now() - this.lyricTouchStartAt) < 600;
            this.lyricDragging = false;
            this.lyricTouchStartY = null;
            // A tap should hand control straight back to the auto-centre; a drag
            // holds for 1.5s first.
            this.lyricManualUntil = tapped ? 0 : Date.now() + 1500;
        },
        /** Tap a line to jump to its timestamp. */
        seekToLyric(line: DisplayLyricLine) {
            const time = Number(line && line.time);
            if (!(time >= 0)) return;
            // A genuine drag must not also seek.
            if (this.lyricDragging) return;
            this.lyricDragOffset = 0;
            this.lyricManualUntil = 0;
            this.pendingSeekTarget = -1;
            musicPlayer.seek(time);
            this.lyricSyncPosition = time;
            this.lyricSyncStamp = Date.now();
        },
        /** Scroll position actually applied to the wrapper. */
        lyricTranslate(): number {
            return this.playerState.lyricOffset + this.lyricDragOffset;
        },
        /** Ease the manual delta back to zero once the hold has expired. */
        decayLyricDrag() {
            if (this.lyricDragging || !this.lyricDragOffset) return;
            if (Date.now() < this.lyricManualUntil) return;
            // Proportional steps: a fixed 28px crawl looked stuck after a long
            // fling, which is what "滑动之后不会归中" was.
            const step = Math.max(6, Math.round(Math.abs(this.lyricDragOffset) * 0.35));
            if (Math.abs(this.lyricDragOffset) <= step) {
                this.lyricDragOffset = 0;
                return;
            }
            this.lyricDragOffset += this.lyricDragOffset > 0 ? -step : step;
        },
        /** [RECOVERED] `stopLyricTick`. */
        stopLyricTick() {
            if (this.lyricTickTimer) {
                clearInterval(this.lyricTickTimer);
                this.lyricTickTimer = null;
            }
        },
        /**
         * [RECOVERED] `tickLyricPosition` — advances the displayed position from
         * `lyricSyncPosition` + wall-clock delta while the player is quiet.  The
         * callback leaves `lyricSyncStamp` alone, so the clock is monotonic and
         * `syncPlayerState` re-anchors it on every real state event.
         */
        tickLyricPosition() {
            // Runs before the early returns below: the manual drag has to decay
            // even while paused, otherwise a paused page keeps the flung offset.
            this.decayLyricDrag();
            if (!this.playerState.isPlaying
                || this.isSeekingBySwipe
                || this.pendingSeekTarget >= 0) {
                return;
            }
            if (this.viewMode !== 'lyrics') {
                return;
            }
            const elapsed = (Date.now() - this.lyricSyncStamp) / 1000;
            if (!(elapsed > 0)) {
                return;
            }
            const nextPosition = this.lyricSyncPosition + elapsed;
            if (this.playerState.duration > 0 && nextPosition >= this.playerState.duration) {
                return;
            }
            // [PERF] Only touch the reactive clock when the karaoke rendering would
            // actually change, plus a slow tick for the progress bar. Without this
            // every 80 ms tick rebuilt the entire lyric list.
            const signature = this.karaokeSignature(nextPosition);
            const now = Date.now();
            const progressDue = now - (this.lastProgressPush || 0) >= 320;
            if (signature === this.lastKaraokeSignature && !progressDue) {
                return;
            }
            this.lastKaraokeSignature = signature;
            this.playerState.currentTime = nextPosition;
            if (progressDue) {
                this.lastProgressPush = now;
                this.playerState.progressPercent = this.playerState.duration > 0
                    ? Math.max(0, Math.min(100, (nextPosition / this.playerState.duration) * 100))
                    : this.playerState.progressPercent;
            }
        },
        /**
         * [PERF] Quantised karaoke state of the active line.
         *
         * Every change of `playerState.currentTime` re-runs the whole lyric list
         * render function, so pushing it at the raw 80 ms tick rate rebuilds
         * thousands of vnodes between two visually identical frames. This reduces
         * the karaoke state to what the styles display — finished characters plus
         * the whole-pixel lift step of the current one.
         */
        karaokeSignature(position: number): string {
            const lines = (this.playerState as any).lyricLines as DisplayLyricLine[] | undefined;
            if (!lines || !lines.length) {
                return 'p:' + Math.floor(position / 4);
            }
            const threshold = position + LYRIC_TIME_OFFSET;
            for (let index = 0; index < lines.length; index += 1) {
                const line = lines[index];
                if (!line || !line.active || !line.wordTimings || !line.wordTimings.length) {
                    continue;
                }
                let finished = 0;
                let liftStep = 0;
                for (let groupIndex = 0; groupIndex < line.wordTimings.length; groupIndex += 1) {
                    const chars = line.wordTimings[groupIndex].chars || [];
                    for (let charIndex = 0; charIndex < chars.length; charIndex += 1) {
                        const word = chars[charIndex];
                        if (threshold >= word.endTime) {
                            finished += 1;
                        } else if (threshold >= word.startTime) {
                            const span = word.endTime - word.startTime;
                            if (span > 0 && this.lyricWordLift) {
                                // Must quantise exactly like `getWordStyle()`, or
                                // the signature changes without the rendering
                                // changing (wasted work) or vice versa (dropped
                                // frames).
                                liftStep = Math.round((this.lyricLiftSteps() * (threshold - word.startTime)) / span);
                            }
                        }
                    }
                }
                return finished + ':' + liftStep;
            }
            return 'p:' + Math.floor(position / 4);
        },
        buildDisplayLyrics(
            lines: ParsedLyricLine[],
            activeIndex: number,
            emptyText: string
        ): { lyricLines: DisplayLyricLine[]; lyricOffset: number } {
            const total = lines.length;
            const resolvedIndex = activeIndex < 0 ? 0 : Math.min(activeIndex, total - 1);
            // [PERF] Only the rows around the active line are materialised. The
            // scroll offset is summed from the window's own rows, so the visual
            // position is identical to summing every row above the active one.
            const windowStart = Math.max(0, resolvedIndex - LYRIC_WINDOW_RADIUS);
            const windowEnd = Math.min(total, resolvedIndex + LYRIC_WINDOW_RADIUS + 1);
            const displayLines: DisplayLyricLine[] = [];
            for (let index = windowStart; index < windowEnd; index += 1) {
                const line = lines[index];
                const active = activeIndex >= 0 && index === activeIndex;
                const distance = activeIndex < 0 ? 0 : Math.abs(index - activeIndex);
                const wordMode = canUseWordMode(line, active);
                const segments = splitLyricText(line.text);
                const metrics = buildLineMetrics(line, active, segments);
                displayLines.push({
                    absIndex: index,
                    time: Number((line as any).time || 0),
                    text: line.text,
                    translation: getShowTranslation() ? line.translation : undefined,
                    active,
                    displayLines: segments,
                    // [FIXED] groupWordTimings() keeps ONE ITEM PER CHARACTER (the
                    // original per-char animation) and only nests Latin runs into a
                    // nowrap container so a word cannot wrap in the middle.
                    wordTimings: wordMode ? groupWordTimings(line.wordTimings || []) : undefined,
                    lyricMode: wordMode ? 'word' : 'line',
                    fontSize: metrics.fontSize,
                    lineHeight: metrics.lineHeight,
                    rowHeight: metrics.rowHeight,
                    motionClass: getMotionClass(active, distance),
                    lineClass: active ? 'lyric-line lyric-line-active' : 'lyric-line',
                    translationClass: active
                        ? 'lyric-translation lyric-translation-active'
                        : 'lyric-translation'
                });
            }
            if (!displayLines.length) {
                const metrics = buildLineMetrics({ time: 0, text: emptyText } as any, true, [emptyText]);
                return {
                    lyricLines: [{
                        absIndex: 0,
                        time: 0,
                        text: emptyText,
                        active: true,
                        displayLines: [emptyText],
                        wordTimings: undefined,
                        lyricMode: 'line',
                        fontSize: metrics.fontSize,
                        lineHeight: metrics.lineHeight,
                        rowHeight: metrics.rowHeight,
                        motionClass: 'lyric-item lyric-item-active',
                        lineClass: 'lyric-line lyric-line-active',
                        translationClass: 'lyric-translation lyric-translation-active'
                    }],
                    lyricOffset: 0
                };
            }
            const activeRow = resolvedIndex - windowStart;
            let offset = 0;
            for (let index = 0; index < activeRow; index += 1) {
                offset -= this.lyricRowHeight(displayLines[index]);
            }
            offset -= Math.floor(this.lyricRowHeight(displayLines[activeRow]) / 2);
            return {
                lyricLines: displayLines,
                lyricOffset: offset
            };
        },
        /** [RECOVERED] `lyricRowHeight` — the active row grows by 12px in word mode. */
        lyricRowHeight(line: DisplayLyricLine): number {
            if (this.lyricWordLift && line.active) {
                return line.rowHeight + 12;
            }
            return line.rowHeight;
        },
        /** [RECOVERED] `getWordClass(word, currentTime)`. */
        getWordClass(word: WordTiming, currentTime: number): string {
            const threshold = currentTime + LYRIC_TIME_OFFSET;
            if (threshold >= word.endTime) {
                return 'lyric-word lyric-word-complete';
            }
            if (threshold >= word.startTime) {
                return 'lyric-word lyric-word-current';
            }
            return 'lyric-word';
        },
        /**
         * [RECOVERED] `getWordStyle(word, currentTime)`.
         *
         * opacity = (0.45 + (0.92 - 0.45) * progress).toFixed(3)
         * transform = 'translateY(-' + (6 * progress).toFixed(2) + 'px)'  (word-lift only)
         */
        getWordStyle(word: WordTiming, currentTime: number): { opacity: string; transform?: string } {
            const threshold = currentTime + LYRIC_TIME_OFFSET;
            const duration = word.endTime - word.startTime;
            let progress = 0;
            if (threshold >= word.startTime) {
                // [FIX] A zero-length span would otherwise divide by zero and pin the
                // character at progress 0 forever, which left stray symbols (and the
                // last character of a line) sitting flat while everything around it
                // lifted. Treat it as already finished, matching getWordClass()'s
                // `threshold >= endTime` rule.
                progress = duration > 0
                    ? Math.min(1, (threshold - word.startTime) / duration)
                    : 1;
            }
            // [PERF] Quantise to whole pixels / 1% opacity and reuse one object per
            // step. Falcon downgrades `translateY` to a `position:relative` offset,
            // so an every-tick single-pixel change re-laid-out the whole line; with
            // whole-pixel steps the style patch is a no-op between steps.
            const opacity = (0.45 + (0.92 - 0.45) * progress).toFixed(2);
            // Lift resolution follows the motion setting: `fine` walks in half
            // pixels so the transition has something continuous to follow,
            // `lite` snaps to 3 steps to cut the number of layout passes.
            const steps = this.lyricLiftSteps();
            const liftPx = this.lyricWordLift
                ? Math.round(steps * progress) * (6 / steps)
                : 0;
            const key = opacity + '|' + liftPx;
            const cache = this.wordStyleCache as Record<string, { opacity: string; transform?: string }>;
            let cached = cache[key];
            if (!cached) {
                cached = liftPx > 0
                    ? { opacity, transform: 'translateY(-' + liftPx + 'px)' }
                    : { opacity };
                cache[key] = cached;
            }
            return cached;
        },
        syncPlayerState(state: PlayerState) {
            // [RECOVERED] bilibili tracks never carry lyrics; `stream` means the
            // lyric fetch failed; anything else is a local file with no .lrc.
            const emptyText = String(state.currentTrack?.path || '').startsWith('bilibili:')
                ? '视频音频无歌词'
                : state.currentTrack?.sourceType === 'stream'
                    ? '获取歌词失败'
                    : '本地歌词缺失';
            const activeIndex = state.currentLyricIndex;
            // [RECOVERED] reuse the previous build when neither the active index
            // nor the line count changed (avoids re-measuring every tick).
            //
            // [FIXED] the reused rows are not rebuilt, so anything
            // buildDisplayLyrics reads from live settings — the translation
            // gate, the word-mode timings, the alignment modifiers — would keep
            // the stale value until the active line happened to advance. A user
            // toggling 翻译 on the settings page therefore saw the old rows for
            // a whole lyric line (typically 3-5 s) after coming back. Include
            // the settings generation in the cache key so a settings change
            // invalidates it immediately.
            const settingsStale = this.lyricAlignLeft !== getAlignLeft()
                || this.lyricWordLift !== isWordMode()
                || this.translationEnabled !== getShowTranslation();
            // [FIXED] The reuse test compared the RENDERED row count against the
            // full parsed count. Once rows were windowed (LYRIC_WINDOW_RADIUS)
            // those two can never be equal, so every 200 ms state sync rebuilt
            // every visible row — including the native text-measure loop in
            // buildLineMetrics. That was the real source of the stutter in BOTH
            // lyric modes. Track the source length and built active index
            // explicitly.
            const reuseRows = !settingsStale
                && activeIndex === this.lyricBuiltActive
                && this.lyricSourceLength === state.lyricLines.length
                && this.playerState.lyricLines.length > 0;
            let builtLyrics: { lyricLines: DisplayLyricLine[]; lyricOffset: number };
            if (reuseRows) {
                builtLyrics = {
                    lyricLines: this.playerState.lyricLines,
                    lyricOffset: this.playerState.lyricOffset
                };
            } else {
                builtLyrics = this.buildDisplayLyrics(state.lyricLines, activeIndex, emptyText);
                this.lyricBuiltActive = activeIndex;
                this.lyricSourceLength = state.lyricLines.length;
            }
            if (this.pendingSeekTarget >= 0 && Math.abs(state.position - this.pendingSeekTarget) <= 2) {
                this.pendingSeekTarget = -1;
            }
            const displayPosition = (this.isSeekingBySwipe && this.swipePreviewTarget >= 0)
                ? this.swipePreviewTarget
                : this.pendingSeekTarget >= 0
                    ? Math.max(this.pendingSeekTarget, state.position)
                    : state.position;
            const displayProgress = state.duration > 0
                ? Math.max(0, Math.min(100, (displayPosition / state.duration) * 100))
                : musicPlayer.progressPercent();
            this.lyricSyncStamp = Date.now();
            this.lyricSyncPosition = displayPosition;
            // [PERF] the sync below is authoritative — drop the karaoke gate.
            this.lastKaraokeSignature = '';
            this.playerState = {
                currentTrackPath: state.currentTrack?.path || '',
                currentTrackName: state.currentTrack?.name || '未选择音乐',
                currentTrackArtist: state.currentTrack?.artist || '本地播放',
                currentTrackAlias: state.currentTrack?.alias || '',
                currentTrackCover: state.currentTrack?.cover || '',
                isPlaying: state.isPlaying,
                currentTime: displayPosition,
                duration: state.duration,
                lyricLines: builtLyrics.lyricLines,
                lyricOffset: builtLyrics.lyricOffset,
                progressPercent: displayProgress,
                playMode: state.playMode,
                error: state.error,
                playlist: state.playlist || [],
                playlistIndex: state.playlistIndex
            };
            this.refreshFavoriteState();
        },
        formatPlaybackTime(seconds: number): string {
            return musicPlayer.formatTime(seconds);
        }
    }
});