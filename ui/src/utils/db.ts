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
            await shellInstance.initialize();
            await shellInstance.makeDirs(DB_DIR);
            initialized = true;
        } else {
            console.warn('[DB] init skipped: no Shell');
        }
    } catch (e) {
        console.warn('[DB] init error:', String(e));
    }
}

/**
 * [NetEaseMusic 2.1.38] Serialise writes per key.
 *
 * `set()` is fire-and-forget at every call site (toggles, onHide snapshots), so
 * two writes for the same key can be in flight at once — a slider drag or a
 * fast double-tap on a switch produced interleaved `writeFile` calls and the
 * *older* payload could land last. Chaining per key keeps last-write-wins.
 */
const writeChains = new Map<string, Promise<boolean>>();

function enqueueWrite(key: string, task: () => Promise<boolean>): Promise<boolean> {
    const previous = writeChains.get(key) || Promise.resolve(true);
    const next = previous.then(task, task);
    writeChains.set(key, next);
    // Drop the entry once this is the tail, so the map cannot grow unbounded.
    void next.then(
        () => {
            if (writeChains.get(key) === next) writeChains.delete(key);
        },
        () => {
            if (writeChains.get(key) === next) writeChains.delete(key);
        }
    );
    return next;
}

/** [RECOVERED] `o` — regex and replacer body are byte-exact. */
function encodeKey(key: string): string {
    const encoded = key.replace(/[^a-zA-Z0-9_.-]/g, (c) => {
        return '_' + c.charCodeAt(0).toString(16) + '_';
    });
    // [2.1.42] `.`/`..`/empty would resolve to a directory path; never let a
    // key escape DB_DIR. (Encoded keys never contain `/`.)
    if (!encoded || /^\.*$/.test(encoded)) {
        return 'k_' + encoded.length.toString(16) + '_' + encoded;
    }
    return encoded;
}

/**
 * [RECOVERED] `c` — fileExists -> readFile -> trim -> JSON.parse.
 * The empty catch is byte-exact (`catch: drop; goto end`), so a malformed
 * file simply yields null. [2.1.42] The parse/read error now also goes to
 * `console.warn` so a corrupted file is visible in DictPen_*.log.
 */
export async function get<T>(key: string): Promise<T | null> {
    await init();

    if (!shellInstance) return null;

    const safeKey = encodeKey(key);
    // [2.1.42] A write for this key may still be in its tmp->rename window
    // (set() is fire-and-forget). Reading first would see the old file and a
    // caller like musicDownloader.loadSettings() would then overwrite the new
    // in-memory value with the stale one. Wait for the tail of the write chain.
    const pending = writeChains.get(safeKey);
    if (pending) {
        try {
            await pending;
        } catch (ignored) {
            /* the write's own logging covers it */
        }
    }

    try {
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
        console.warn('[DB] get/parse error:', safeKey, String(e));
    }

    return null;
}

/**
 * [RECOVERED] `s` — JSON.stringify -> writeFile({ path, content }).
 *
 * [NetEaseMusic 2.1.38] Two defects fixed against the recovered shape:
 *
 *  1. ATOMIC WRITE. `writeFile` truncates the target and then writes, so a
 *     process kill between the two (background playback keeps the guest alive
 *     and the pen suspends aggressively) left a 0-byte or half-written JSON.
 *     `get()` swallows the parse error and returns null, which is exactly the
 *     "setting reverted to default after restart" symptom. The payload now goes
 *     to `<file>.tmp` first and is renamed over the target — rename(2) inside
 *     the same directory is atomic, so a reader sees either the old or the new
 *     file, never a truncated one.
 *
 *  2. FAILURES ARE NOW VISIBLE. The old catch used `console.log`, which the
 *     device does not persist (only `warn`/`error` reach `DictPen_*.log`), so a
 *     read-only or full `/userdisk` failed completely silently. It logs through
 *     `console.warn` now.
 *
 * `exec` is optional: without it the write still happens, just non-atomically,
 * so a firmware whose `Shell` lacks `exec` keeps working.
 */
export function set<T>(key: string, value: T): Promise<boolean> {
    const safeKey = encodeKey(key);
    return enqueueWrite(safeKey, async () => {
        await init();

        if (!shellInstance) return false;

        const realFile = `${DB_DIR}/${safeKey}`;
        let content: string;
        try {
            content = JSON.stringify(value);
        } catch (e) {
            console.warn('[DB] set stringify error:', safeKey, String(e));
            return false;
        }
        // `JSON.stringify(undefined)` is `undefined`, not a string; `writeFile`
        // asserts a string and would throw before reaching its own catch.
        if (typeof content !== 'string') {
            console.warn('[DB] set skipped non-serialisable value:', safeKey);
            return false;
        }

        const canRename = typeof shellInstance.exec === 'function';
        const target = canRename ? `${realFile}.tmp` : realFile;
        try {
            await shellInstance.writeFile({ path: target, content });
            if (canRename) {
                // [2.1.42] `Shell.exec` resolves with the merged stdout+stderr (or
                // an empty string) and does NOT throw for a non-zero exit — a
                // failed `mv` used to be treated as success and the stale file
                // kept the old value. Only the marker proves the rename worked.
                const out = await shellInstance.exec(
                    "mv -f '".concat(target, "' '", realFile, "' 2>&1 && echo __OK__ || echo __FAIL__")
                );
                if (String(out || '').indexOf('__OK__') < 0) {
                    console.warn('[DB] rename failed:', safeKey, String(out || ''));
                    try {
                        await shellInstance.removeFile(target);
                    } catch (ignored) {
                        /* best effort */
                    }
                    return false;
                }
            }
            return true;
        } catch (e) {
            console.warn('[DB] set error:', safeKey, String(e));
            // Leave no `.tmp` turd behind if the rename was what failed.
            if (canRename) {
                try {
                    await shellInstance.removeFile(target);
                } catch (ignored) {
                    /* best effort */
                }
            }
            return false;
        }
    });
}

/** [RECOVERED] `l` — removeFile; the catch is silent (`put_loc; drop`). */
export async function remove(key: string): Promise<boolean> {
    const safeKey = encodeKey(key);
    return enqueueWrite(safeKey, async () => {
        await init();

        if (!shellInstance) return false;

        try {
            await shellInstance.removeFile(`${DB_DIR}/${safeKey}`);
            return true;
        } catch (e) {
            return false;
        }
    });
}
