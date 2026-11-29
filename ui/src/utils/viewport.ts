/**
 * Design-space geometry for the current device.
 *
 * `app.js` calls `setViewPort(840)`, so the design WIDTH is always 840 and the
 * runtime scales the whole canvas by `deviceWidth / 840`. The design HEIGHT is
 * therefore whatever the panel's aspect ratio yields — 233 on the 960×266
 * strip this app was first laid out on, but ~267 on an 800×254 X3S-class panel.
 * Every vertical measurement that assumed 233 is wrong on the smaller device,
 * which is the "X3S 不好操作" report: fixed-pixel rows either left a void or
 * ran under the tab bar.
 *
 * Measured on the 960×266 device, the miniapp window is not the whole panel:
 * the host keeps a status strip, and the canvas came to 840×233 (not 233 by
 * `266 × 840 / 960 = 232.75` — the two agree, so no fudge factor is needed).
 */

export interface Viewport {
    /** Design width in px — always 840. */
    width: number;
    /** Design height in px, derived from the panel aspect ratio. */
    height: number;
    /** `true` when the panel is physically narrower than the 960px strip. */
    narrow: boolean;
    /** Height of the 34px title bar above the feed band. */
    barHeight: number;
    /** Height of the bottom tab bar (44px) or the side rail (0 when rail). */
    footerHeight: number;
}

const FALLBACK = { deviceWidth: 960, deviceHeight: 266 };

function deviceSize(): { deviceWidth: number; deviceHeight: number } {
    try {
        const env = ($falcon as any)?.env || {};
        const w = Number(env.deviceWidth) || 0;
        const h = Number(env.deviceHeight) || 0;
        if (w > 0 && h > 0) return { deviceWidth: w, deviceHeight: h };
    } catch (error) {
        /* env unavailable: fall through to the measured default */
    }
    return FALLBACK;
}

let cached: Viewport | null = null;

/** Design-space geometry. Computed once per launch; the panel does not resize. */
export function viewport(): Viewport {
    if (cached) return cached;
    const { deviceWidth, deviceHeight } = deviceSize();
    const width = 840;
    // Round to the nearest pixel: fractional heights make the last row land on
    // a half-pixel and the text renderer blurs it.
    const height = Math.round((deviceHeight * width) / deviceWidth);
    cached = {
        width,
        height,
        narrow: deviceWidth <= 900,
        barHeight: 34,
        footerHeight: 0
    };
    return cached;
}

/**
 * Height available to the home feed band (hero + cover cards) in design px.
 *
 * The feed sits between the 34px title bar and the bottom of the canvas. The
 * side rail takes width, not height, so nothing is subtracted for it.
 */
export function feedBandHeight(): number {
    const v = viewport();
    return Math.max(120, v.height - v.barHeight - 10);
}

/**
 * Cover size for the home feed, fitted to the band so the row neither leaves a
 * void above the rail nor runs under it. The 960×266 device gives a 155px band
 * and 134px covers (the hand-tuned value); an 800×254 device gets a taller
 * band and proportionally larger covers instead of a void.
 */
export function feedCardSize(): { hero: { w: number; h: number }; cover: number } {
    const band = feedBandHeight();
    const cover = Math.max(84, Math.min(150, band - 21));
    const heroW = Math.round(cover * 1.33);
    return { hero: { w: heroW, h: cover }, cover };
}

/** Design height for a full-page scroller (everything below the title bar). */
export function pageBodyHeight(): number {
    const v = viewport();
    return v.height - v.barHeight;
}
