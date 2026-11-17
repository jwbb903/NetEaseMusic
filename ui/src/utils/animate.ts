/**
 * Minimal tweening for Falcon.
 *
 * The pen's CSS subset has no keyframes, no `filter`, and `transform:
 * translate` is downgraded to a `position: relative` offset, so animations have
 * to be driven from JavaScript by writing a value every frame. That is fine for
 * one or two nodes and ruinous for a list, so everything here is meant for
 * single-element effects (a panel fade, a button pulse).
 *
 * `requestAnimationFrame` exists on the device but fires at the display's pace;
 * `setTimeout(16)` is used as a fallback for hosts that do not expose it.
 */

export interface TweenOptions {
    from: number;
    to: number;
    /** Total duration in milliseconds. */
    ms: number;
    /** Called with the interpolated value, then with `to` on the last frame. */
    onFrame: (value: number) => void;
    onEnd?: () => void;
    /** Easing, defaults to ease-out. */
    ease?: (t: number) => number;
}

const easeOut = (t: number) => 1 - (1 - t) * (1 - t);
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

export const easings = { out: easeOut, inOut: easeInOut, linear: (t: number) => t };

/** Runs a tween and returns a cancel function. */
export function tween(options: TweenOptions): () => void {
    const ease = options.ease || easeOut;
    const start = Date.now();
    const ms = Math.max(1, options.ms);
    let cancelled = false;
    let timer: any = 0;

    const step = () => {
        if (cancelled) {
            return;
        }
        const elapsed = Date.now() - start;
        if (elapsed >= ms) {
            options.onFrame(options.to);
            if (options.onEnd) {
                options.onEnd();
            }
            return;
        }
        const t = ease(elapsed / ms);
        options.onFrame(options.from + (options.to - options.from) * t);
        timer = setTimeout(step, 16);
    };

    step();
    return () => {
        cancelled = true;
        if (timer) {
            clearTimeout(timer);
            timer = 0;
        }
    };
}

/**
 * A repeating two-phase pulse (fade out then back in).
 *
 * Used by the play button while audio is running, so the tab bar shows motion
 * without a per-frame layout pass: only `opacity` changes, which the renderer
 * patches in place.
 */
export function pulse(
    apply: (value: number) => void,
    options?: { low?: number; high?: number; halfMs?: number }
): () => void {
    const low = options && options.low !== undefined ? options.low : 0.82;
    const high = options && options.high !== undefined ? options.high : 1;
    const halfMs = options && options.halfMs ? options.halfMs : 620;
    let cancelled = false;
    let down = true;

    const loop = () => {
        if (cancelled) {
            return;
        }
        const cancel = tween({
            from: down ? high : low,
            to: down ? low : high,
            ms: halfMs,
            ease: easings.inOut,
            onFrame: apply,
            onEnd: () => {
                down = !down;
                loop();
            }
        });
        // The tween owns its own timer; cancellation is handled by the flag above.
        void cancel;
    };

    loop();
    return () => {
        cancelled = true;
    };
}
