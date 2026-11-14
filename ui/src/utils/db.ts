/**
 * [RECOVERED] ui/src/utils/db.ts
 *
 * A surviving v1.6.39 source exists (`PulseBox/ui/src/utils/db.ts`), but the
 * shipped bytecode `db-3026c2f4.js.bin` (QuickJS 2020-07-05, bytecode
 * version 1, miniapp-glibc-aarch64-dev.amr) proves two deltas against it:
 *
 *   1. the database root is no longer the hard-coded `/userdisk/Favorite`.
 *      `<eval>` assigns the first import binding (`D`, exported by
 *      `./paths-1027f638.js`) into the module const that builds every path,
 *      so the root is `PULSEBOX_DIR`.
 *   2. the shipped module exports exactly three bindings (`g`, `r`, `s`) and
 *      defines exactly five functions. The surviving `has`/`keys`/`clear`/
 *      `count` (and the `default` aggregate object) are gone; only
 *      get/set/remove remain.
 *
 * Evidence: amr_recovery/disasm/db-3026c2f4.txt
 *   36 atoms, 7 functions, 3 exports, 2 imports
 *   imports : `sixi` (default), `./paths-1027f638.js` (`D`)
 *   exports : g, r, s  ->  get, set, remove
 *   atoms consumed verbatim by this file:
 *     Shell initialize makeDirs fileExists readFile writeFile removeFile
 *     trim parse stringify replace charCodeAt path content
 *   literals (byte-exact):
 *     '[DB] initialized, dir:'  '[DB] init error:'  '[DB] set error:'
 *     '/'  '_'  /[^a-zA-Z0-9_.-]/g
 *
 * Mangled -> chosen mapping.  The call sites pin the public names: the
 * recovered `aiConfig.ts` imports the two named bindings as `{ get, set }`
 * (one-arg vs two-arg call), and the recovered `musicApi.ts` / `musicService.ts`
 * call `get`/`set`/`remove` through a namespace import.  `g` -> get, `s` -> set,
 * `r` -> remove.
 *   e -> init            o -> encodeKey       c -> get
 *   s -> set             l -> remove          i -> DB_DIR
 *   n -> shellInstance   a -> initialized
 *   t -> sixi            r -> PULSEBOX_DIR
 *
 * Confidence: HIGH.  Every string/property/method atom above is byte-exact and
 * the control flow follows the opcodes directly.  Only the plain (non-property)
 * function names `init` and `encodeKey` are [INFERRED] from behaviour.
 *
 * Nothing under PulseBox/ is modified.
 */

import sixi from 'sixi';
import { APP_DIR } from './paths';

// [RECOVERED] `<eval>`: i = r = D (first import binding of ./paths)
const DB_DIR = APP_DIR;

// [RECOVERED] `<eval>`: n = sixi.Shell  (read once, cached)
const shellInstance = (sixi as any).Shell;

// [RECOVERED] `<eval>`: a = false
let initialized = false;

/**
 * [RECOVERED] `e` — creates DB_DIR, then flips `initialized`.
 * `if (initialized) return;` mirrors `lnot; if_false8`; the guard is checked
 * before the try so an init failure is retried on the next call.
 */
async function init(): Promise<void> {
    if (initialized) return;

    try {
        if (shellInstance) {
            console.warn('[DB] init begin', DB_DIR);
            await shellInstance.initialize();
            console.warn('[DB] initialize done');
            await shellInstance.makeDirs(DB_DIR);
            console.warn('[DB] makeDirs done', DB_DIR);
            initialized = true;
        } else {
            console.warn('[DB] init skipped: no Shell');
        }
    } catch (e) {
        console.warn('[DB] init error:', String(e));
    }
}

/** [RECOVERED] `o` — regex and replacer body are byte-exact. */
function encodeKey(key: string): string {
    return key.replace(/[^a-zA-Z0-9_.-]/g, (c) => {
        return '_' + c.charCodeAt(0).toString(16) + '_';
    });
}

/**
 * [RECOVERED] `c` — fileExists -> readFile -> trim -> JSON.parse.
 * The empty catch is byte-exact (`catch: drop; goto end`), so a malformed
 * file simply yields null.
 */
export async function get<T>(key: string): Promise<T | null> {
    await init();

    if (!shellInstance) return null;

    try {
        const safeKey = encodeKey(key);
        const filePath = `${DB_DIR}/${safeKey}`;
        const exists = await shellInstance.fileExists(filePath);
        if (!exists) {
            return null;
        }
        const result = await shellInstance.readFile(filePath);
        if (result && result.trim()) {
            return JSON.parse(result) as T;
        }
    } catch (e) {
    }

    return null;
}

/** [RECOVERED] `s` — JSON.stringify -> writeFile({ path, content }). */
export async function set<T>(key: string, value: T): Promise<boolean> {
    await init();

    if (!shellInstance) return false;

    try {
        const safeKey = encodeKey(key);
        const realFile = `${DB_DIR}/${safeKey}`;
        const content = JSON.stringify(value);
        await shellInstance.writeFile({
            path: realFile,
            content
        });
        return true;
    } catch (e) {
        console.log('[DB] set error:', e);
        return false;
    }
}

/** [RECOVERED] `l` — removeFile; the catch is silent (`put_loc; drop`). */
export async function remove(key: string): Promise<boolean> {
    await init();

    if (!shellInstance) return false;

    try {
        const safeKey = encodeKey(key);
        await shellInstance.removeFile(`${DB_DIR}/${safeKey}`);
        return true;
    } catch (e) {
        return false;
    }
}
