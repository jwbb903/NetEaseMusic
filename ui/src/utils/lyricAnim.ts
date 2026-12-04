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

const wordStyleCache: Record<string, { opacity: string; transform?: string }> = {};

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
): { opacity: string; transform?: string } {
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
    const steps = liftSteps > 0 ? liftSteps : WORD_LIFT_STEPS_FINE;
    const liftPx = Math.round(steps * progress) * (6 / steps);
    const key = opacity + '|' + liftPx;
    let cached = wordStyleCache[key];
    if (!cached) {
        cached = liftPx > 0
            ? { opacity, transform: 'translateY(-' + liftPx + 'px)' }
            : { opacity };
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
    // [2.1.13] 200 ms buckets, aligned with the pill's lite tick (200 ms).
    // Every tick used to land in a fresh 100 ms bucket, which re-evaluated
    // every word binding 8×/s for no visible gain — opacity moves 1% per
    // 1/47 of a word, far below what a 12px glyph can show.
    return Math.floor(position * 5) / 5;
}
