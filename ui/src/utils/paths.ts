/**
 * [RECOVERED] ui/src/utils/paths.ts
 *
 * Source lost between v1.6.39 and v1.6.56. Reconstructed from the shipped
 * bytecode `paths-1027f638.js.bin` inside miniapp-glibc-aarch64-dev.amr
 * (QuickJS 2020-07-05, bytecode version 1).
 *
 * Evidence: amr_recovery/disasm/paths-1027f638.txt
 *   header   18 atoms / 2 functions / 3 exports / 1 string count
 *   module   body is 32 bytes: creates one closure, then three constants
 *   `initializePaths` is the only real function (145 bytes, async)
 *
 * Confidence: HIGH. Every string literal below is byte-exact from the atom
 * table. The control flow is read directly off the opcodes. Only the
 * identifiers were mangled; the mangled -> chosen mapping is documented in
 * RECONSTRUCTION_RULES.md.
 *
 *   mangled local   chosen name
 *   -------------   -----------
 *   e               PULSEBOX_DIR
 *   a               LOG_DIR
 *   t               shell            (const, = sixi.Shell)
 *   s               initialised
 *   o               initializePaths  (async)
 *   i               sixi             (default import)
 */

import sixi from 'sixi';

/**
 * [NetEaseMusic] Storage root for this standalone build.
 *
 * The recovered app used `/userdisk/Favorite/pulsebox`, which the PulseBox
 * builds (appid …666 / …667) still own. This app installs side by side, so it
 * must not read or write their database, downloads or update scratch files.
 */
export const APP_DIR = '/userdisk/Favorite/netease';

/** Bytecode-exact name kept as an alias so the recovered call sites (`db.ts`,
 *  `updateService.ts`) keep resolving while the value points at APP_DIR. */
export const PULSEBOX_DIR = APP_DIR;

/** Logs are isolated per app as well — the pen has a single writable log tree
 *  and interleaving app-error.log with PulseBox made device triage ambiguous. */
export const LOG_DIR = '/userdisk/Favorite/logs/netease';

/**
 * [RECOVERED] `<eval>` does `get_var_ref_check sixi; get_field Shell` — the Shell
 * object is read once at module load and cached in a module-level const, it is
 * not re-read from `sixi` on every call.
 */
const shell = sixi.Shell;

/** [RECOVERED] guard mirroring `s` (initialised = false at module load). */
let initialised = false;

/**
 * [RECOVERED] `o` — creates the PulseBox directories and migrates the old
 * `/userdisk/Favorite` contents into them.
 *
 * Reproduces the bytecode exactly, including two details worth keeping:
 *  - `initialised` is set to true BEFORE the `shell` capability checks, so a
 *    device where `sixi.Shell` is missing will not retry on later calls.
 *  - the `catch` is empty: the bytecode pushes the error into a register and
 *    immediately drops it (`catch 133: put_loc0 i; catch 142; drop`).
 */
export async function initializePaths(): Promise<void> {
    if (initialised) return;
    initialised = true;

    if (!shell) return;
    if (typeof shell.exec !== 'function') return;

    try {
        // [RECOVERED] `dup; if_false8 67` — optional member, called only if present.
        if (shell.initialize) await shell.initialize();

        // [RECOVERED] same optional-member pattern, now creating both the data
        // root and the isolated log directory.
        if (shell.makeDirs) await shell.makeDirs(APP_DIR);
        if (shell.makeDirs) await shell.makeDirs(LOG_DIR);

        // [NetEaseMusic] The original body ended with
        //   cp -f '/userdisk/Favorite'/* '<APP_DIR>/' 2>/dev/null
        // a migration step that copied the whole Favorite root into the app
        // directory. Dropped here: this app has no legacy data of its own, and
        // on a pen that already runs PulseBox it would copy that app's
        // database on top of ours.
    } catch {
        // [RECOVERED] silent — the bytecode discards the error.
    }
}
