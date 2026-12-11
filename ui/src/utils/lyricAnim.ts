/**
 * [2.0.1] Shared karaoke word animation, used by BOTH the fullscreen player
 * lyrics and the home page's now-playing pill so their animations are
 * literally identical (user request: 「动画与全屏页面一模一样」).
 *
 * The maths below is a byte-faithful port of fullscreenPlayer.ts's
 * getWordClass / getWordStyle — including the PERF quantisation (whole-lift-
 * step pixels, 1% opacity, shared style-object cache). fullscreenPlayer keeps
 * thin delegating methods; the pill calls these directly.
 */
import { LYRIC_TIME_OFFSET } from './musicPlayer';

export interface AnimWord {
    text: string;
    startTime: number;
    endTime: number;
    [key: string]: any;
}

/** fullscreenPlayer WORD_LIFT_STEPS / WORD_LIFT_STEPS_FINE. */
export const WORD_LIFT_STEPS = 3;
export const WORD_LIFT_STEPS_FINE = 12;

/** [2.1.41] Karaoke colours, mirrored from the page LESS (`@accent-hi`). They are
 *  applied inline by `getWordStyle()` so a class that fails to match can never
 *  leave the sung character in the default colour (it rendered black on the
 *  device). Keep these in sync with `onlineMusic.less` / `fullscreenPlayer.less`. */
export const WORD_COLOR_CURRENT = '#6ee8f3';
export const WORD_COLOR_SUNG = '#ffffff';
export const WORD_COLOR_UNSUNG = '#ffffff';

const wordStyleCache: Record<string, { opacity: string; transform?: string; color?: string }> = {};

/**
 * [FIX 2.0.6] Index of the word being sung at `currentTime` (-1 = before the
 * first word). Linear scan is fine: a lyric line has at most a few dozen
 * words and this runs on the 100 ms pill bucket, not every frame.
 */
export function currentWordIndex(words: AnimWord[], currentTime: number): number {
    const threshold = currentTime + LYRIC_TIME_OFFSET;
    let idx = -1;
    for (let i = 0; i < words.length; ++i) {
        if (threshold >= words[i].startTime) {
            idx = i;
        } else {
            break;
        }
    }
    return idx;
}

/** [RECOVERED] fullscreenPlayer `getWordClass(word, currentTime)`. */
export function getWordClass(word: AnimWord, currentTime: number): string {
    const threshold = currentTime + LYRIC_TIME_OFFSET;
    if (threshold >= word.endTime) {
        return 'lyric-word lyric-word-complete';
    }
    if (threshold >= word.startTime) {
        return 'lyric-word lyric-word-current';
    }
    return 'lyric-word';
}

/**
 * [RECOVERED] fullscreenPlayer `getWordStyle(word, currentTime, liftSteps)`.
 *
 * opacity = 0.45 + 0.47 * progress (1% steps); the 6px lift is quantised to
 * `liftSteps` steps across the word (fine walks half pixels, lite snaps 3).
 * Falcon downgrades `translateY` to a `position:relative` offset, so an
 * every-tick single-pixel change re-laid-out the whole line — with whole-step
 * quantisation the style patch is a no-op between steps, and the shared cache
 * reuses ONE style object per step.
 */
export function getWordStyle(
    word: AnimWord,
    currentTime: number,
    liftSteps: number = WORD_LIFT_STEPS_FINE
): { opacity: string; transform?: string; color?: string } {
    const threshold = currentTime + LYRIC_TIME_OFFSET;
    const duration = word.endTime - word.startTime;
    let progress = 0;
    if (threshold >= word.startTime) {
        // Zero-length spans must not divide by zero and pin the character at
        // progress 0 forever — treat as already finished, matching
        // getWordClass()'s `threshold >= endTime` rule.
        progress = duration > 0
            ? Math.min(1, (threshold - word.startTime) / duration)
            : 1;
    }
    const opacity = (0.45 + (0.92 - 0.45) * progress).toFixed(2);
    // [2.1.41] liftSteps === 0 means "no lift at all" (逐行高亮). The old
    // `liftSteps > 0 ? liftSteps : WORD_LIFT_STEPS_FINE` collapsed 0 and
    // undefined into the fine step count, so the pill lifted every character
    // even in colour-only mode — the settings page promises 整行同时点亮 there.
    // Only an ABSENT argument falls back to the fine sweep.
    const noLift = liftSteps === 0;
    const steps = !noLift && liftSteps > 0 ? liftSteps : WORD_LIFT_STEPS_FINE;
    const liftPx = noLift ? 0 : Math.round(steps * progress) * (6 / steps);
    // [2.1.41] Colour is written INLINE as well as by class. On the device the
    // character currently being sung rendered BLACK on the black pill: the
    // `lyric-word-current` class did not take effect for that one node, so the
    // text fell back to the default colour. CSS still carries the same values
    // (harmless duplicate); the inline copy is what guarantees the accent shows
    // regardless of how the class list is matched. `complete` keeps plain white.
    const isCurrent = threshold >= word.startTime && threshold < word.endTime;
    const isComplete = threshold >= word.endTime;
    const color = isCurrent ? WORD_COLOR_CURRENT : (isComplete || progress > 0 ? WORD_COLOR_SUNG : WORD_COLOR_UNSUNG);
    const key = opacity + '|' + liftPx + '|' + color;
    let cached = wordStyleCache[key];
    if (!cached) {
        cached = liftPx > 0
            ? { opacity, transform: 'translateY(-' + liftPx + 'px)', color }
            : { opacity, color };
        wordStyleCache[key] = cached;
    }
    return cached;
}

/**
 * Quantised karaoke clock for the now-pill: 100 ms buckets. The pill only
 * re-renders when the sung position visually moves — the same idea as the
 * fullscreen page's karaokeSignature throttle.
 *
 * [FIX 2.1.3] Returns the RAW position quantised. It used to add
 * LYRIC_TIME_OFFSET here, but every consumer (`getWordClass`,
 * `currentWordIndex`) adds that offset itself, so the pill's highlight ran
 * 0.2 s ahead of the line switch and of the fullscreen page.
 */
export function pillKaraokeTime(position: number): number {
    // [2.1.15] No quantisation at all: user asked for the fullscreen page's
    // smoothness and to skip checks. getWordStyle already quantises opacity
    // to 1% and the lift to whole steps internally and caches per step, so
    // the raw position costs nothing extra.
    return position;
}

/**
 * [2.1.39] A run of characters that must stay on one line and animate as one
 * unit. `text` is the joined string; `startTime`/`endTime` come from the first
 * and last character; `chars` keeps the per-character timings so a consumer
 * that wants per-glyph animation can still get them.
 */
export interface WordGroup {
    text: string;
    startTime: number;
    endTime: number;
    chars: AnimWord[];
}

/** Characters that must never start a new group of their own. */
const SYMBOL_ONLY = /^[\s,，、。．.·!！?？;；:：'"“”‘’()（）\[\]【】{}《》〈〉<>—–\-~～…_+=*/\\|&%￥$#@^`]+$/;
/** One Latin letter/digit that may be joined into a run. */
export const LATIN_CHAR = /^[A-Za-z0-9'\u2019\u002d]$/;

/**
 * [2.1.39] Split karaoke timings into animatable groups.
 *
 * The engine emits ONE TIMING PER CHARACTER (see `expandWordTimings` in
 * `utils/musicPlayer.ts`). Rendering those directly gives every Latin letter
 * its own `<text>` node with the inter-word margin, so `hello` lays out as
 * `h e l l o` and the sung position is measured against the wrong width.
 *
 * This is a verbatim port of the fullscreen page's `groupWordTimings()` (it
 * used to live only there), so both surfaces now build the same groups:
 *  - a Latin run becomes ONE group, never wrapped mid-word;
 *  - a symbol-only timing is merged into the preceding character, so
 *    punctuation cannot sit on a group boundary;
 *  - CJK (and anything else) stays one group per character.
 *
 * Pure: the input timings are copied before the symbol merge rewrites
 * `text`/`endTime` — the caller re-runs this on every line change and
 * mutating the parsed lyric would append the same punctuation repeatedly.
 */
export function groupWordTimings(timings: AnimWord[]): WordGroup[] {
    const groups: WordGroup[] = [];
    let current: AnimWord[] | null = null;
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
    (timings || []).forEach((source: any) => {
        const timing = { ...source, text: String(source?.text ?? '') };
        const text = timing.text;

        if (text && SYMBOL_ONLY.test(text)) {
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

        if (!LATIN_CHAR.test(text)) {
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
