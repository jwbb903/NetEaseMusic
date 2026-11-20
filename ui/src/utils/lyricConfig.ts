/**
 * [RECOVERED] ui/src/utils/lyricConfig.ts
 *
 * Source lost between v1.6.39 and v1.6.56. Reconstructed from the shipped
 * bytecode `lyricConfig-8b183d6e.js.bin` (QuickJS, bytecode version 1).
 *
 * Evidence: amr_recovery/disasm/lyricConfig-8b183d6e.txt
 *   30 atoms, 9 functions, 8 exports
 *
 * Confidence: HIGH. Every key string and every log message is byte-exact from
 * the atom table. All eight functions are 4–175 bytes and were read out
 * instruction by instruction.
 *
 *   mangled  chosen name              bytecode evidence
 *   -------  -----------------------  --------------------------------------
 *   o        storage                  import binding from ./musicService
 *   n        KEY_TRANSLATION          atom[19] lyric_show_translation
 *   t        KEY_ALIGN                atom[20] lyric_align_left
 *   a        KEY_MODE                 atom[21] lyric_mode
 *   r        showTranslation          let, init !0 -> true
 *   c        alignLeft                let, init !1 -> false
 *   i        mode                     let, init 'line' (atom[22])
 *   e        getShowTranslation       `return r`
 *   s        getAlignLeft             `return c`
 *   l        getLyricMode             `return i`
 *   y        isWordMode               `push 'word'; strict_eq` -> mode === 'word'
 *   f        loadLyricConfig          async, 3 gets + try/catch
 *   g        saveShowTranslation      async, 1 set + try/catch
 *   u        saveAlignLeft            async, 1 set + try/catch
 *   w        saveLyricMode            async, 1 set + try/catch
 *
 * The module-scope body stores the three keys, initialises the three state
 * variables, and does nothing else — no storage read happens at import time,
 * so `loadLyricConfig()` must be called explicitly by the app.
 */

import { storage } from './musicService';

// [RECOVERED] byte-exact keys. `storage.set` in musicService prefixes these with
// `settings_`, so the persisted names are settings_lyric_show_translation, etc.
const KEY_TRANSLATION = 'lyric_show_translation';
const KEY_ALIGN = 'lyric_align_left';
const KEY_MODE = 'lyric_mode';
const KEY_MOTION = 'lyric_motion';

export type LyricMode = 'line' | 'word';

/** How the karaoke is animated.
 *
 *  Both modes keep the CSS transitions on the character lift and on the line
 *  scroll — the motion is the whole point of the effect. They differ in how
 *  often the clock runs and how finely the lift is quantised:
 *
 *    fine    33 ms tick (30 Hz), 12 half-pixel lift steps — for fast material
 *            where 20 Hz sampling still lags behind the syllables
 *    smooth  50 ms tick (20 Hz), every pixel of the 6px travel
 *    lite   120 ms tick, lift snapped to 3 steps (fewest style writes per second
 *            on a CPU where each distinct offset is a layout pass)
 *
 *  The setting exists because on this hardware "smoother" and "cheaper" pull in
 *  opposite directions and only the listener can say which matters more. */
export type LyricMotion = 'fine' | 'smooth' | 'lite';

// [FIXED] original bytecode is `push_0 0; lnot` -> `!0` === true, NOT false.
// The earlier reconstruction read `lnot` as a plain negation of the literal and
// wrongly concluded false, which silently disabled lyric translation for every
// song (repro: netease songs with ytlrc show no Chinese translation).
let showTranslation = true;  // [RECOVERED] `push_0; lnot`
let alignLeft = false;       // [RECOVERED] `push_1; lnot`
let mode: LyricMode = 'line';
let motion: LyricMotion = 'smooth';

export function getShowTranslation(): boolean {
    return showTranslation;
}

export function getAlignLeft(): boolean {
    return alignLeft;
}

export function getLyricMode(): LyricMode {
    return mode;
}

/** [RECOVERED] `y` — the only predicate in the module. */
export function isWordMode(): boolean {
    return mode === 'word';
}

export function getLyricMotion(): LyricMotion {
    return motion;
}

/** True when the cheap, steppy rendering is selected. */
export function isLiteMotion(): boolean {
    return motion === 'lite';
}

/**
 * [RECOVERED] `f` — reads all three settings.
 *
 * Each value is type-checked before it is accepted, so a corrupt or missing
 * store leaves the previous value in place. The mode check is a two-way
 * short-circuit (`'line' !== l && 'word' !== l`) written here in its positive
 * form. Individual reads are not guarded: one failing `get` aborts the whole
 * load and is reported once by the outer catch.
 */
export async function loadLyricConfig(): Promise<void> {
    try {
        const translation = await storage.get(KEY_TRANSLATION);
        if (typeof translation === 'boolean') showTranslation = translation;

        const align = await storage.get(KEY_ALIGN);
        if (typeof align === 'boolean') alignLeft = align;

        const storedMode = await storage.get(KEY_MODE);
        if (storedMode === 'line' || storedMode === 'word') mode = storedMode;

        const storedMotion = await storage.get(KEY_MOTION);
        if (storedMotion === 'fine' || storedMotion === 'smooth' || storedMotion === 'lite') motion = storedMotion;
    } catch (err) {
        // [RECOVERED] atom[26]
        console.log('[lyricConfig] load error:', err);
    }
}

/**
 * [RECOVERED] `g` — note the bytecode assigns the coerced value to the state
 * variable *before* opening the catch scope (`lnot; lnot; put_var_ref` precedes
 * `catch`), so the in-memory value is updated even if persisting fails.
 */
export async function saveShowTranslation(value: any): Promise<void> {
    showTranslation = !!value;
    try {
        await storage.set(KEY_TRANSLATION, showTranslation);
    } catch (err) {
        console.log('[lyricConfig] save translation error:', err); // atom[27]
    }
}

/** [RECOVERED] `u` — same shape as saveShowTranslation. */
export async function saveAlignLeft(value: any): Promise<void> {
    alignLeft = !!value;
    try {
        await storage.set(KEY_ALIGN, alignLeft);
    } catch (err) {
        console.log('[lyricConfig] save align error:', err); // atom[28]
    }
}

/**
 * [RECOVERED] `w` — normalises anything that is not exactly 'word' to 'line'
 * (`push 'word'; strict_eq; if_false8 ... push 'line'`).
 */
export async function saveLyricMode(value: any): Promise<void> {
    mode = value === 'word' ? 'word' : 'line';
    try {
        await storage.set(KEY_MODE, mode);
    } catch (err) {
        console.log('[lyricConfig] save mode error:', err); // atom[29]
    }
}

/** Not part of the recovered module: added so the karaoke motion can be chosen
 *  at runtime (the recovered build hard-coded the smooth variant). */
export async function saveLyricMotion(value: any): Promise<void> {
    motion = value === 'lite' ? 'lite' : (value === 'fine' ? 'fine' : 'smooth');
    try {
        await storage.set(KEY_MOTION, motion);
    } catch (err) {
        console.log('[lyricConfig] save motion error:', err);
    }
}
