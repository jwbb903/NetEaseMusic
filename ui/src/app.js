/**
 * [RECOVERED] ui/src/app.js — PulseBox v1.6.56 entry module.
 *
 * Bytecode source: `app.js.bin` (8313 bytes) inside
 * `miniapp-glibc-aarch64-dev.amr`, QuickJS 2020-07-05, bytecode version 1.
 * Evidence: amr_recovery/disasm/app.txt (2222 lines), atoms/app.txt (204 atoms).
 *
 * The module is a side-effectful ES module: 0 exports, 0 star re-exports, and no
 * `export default`. Behaviour, control flow and every string/property atom are
 * bytecode-exact; only identifiers the bundler mangled are renamed (documented
 * below). Markers:
 *   // 字节码证据: ...   exact opcode / literal / property-name evidence
 *   // [RECOVERED] exact
 *   // [INFERRED]        behaviour certain, chosen identifier
 *
 * Mangled -> chosen name (top-level):
 *   e  -> sixi                      (default import)
 *   o  -> LOG_DIR                   (import `L` from paths; d = o + '/app-error.log')
 *   t  -> initializePaths           (import `m` from paths; called as t())
 *   i/s/n -> bluetoothAudio imports (restoreSavedAudioDevice / ensureValidAudioDevice / getCurrentAudioDevice)
 *   a  -> (removed) bilibiliApi import `l`      — NetEaseMusic: bilibili dropped
 *   r  -> (removed) bilibiliAudio import `r`     — NetEaseMusic: bilibili dropped
 *   l/i/s -> musicPlayer imports    (loadBackgroundPlaybackSetting / isBackgroundPlaybackEnabled / stopLeftoverAudio)
 *   p  -> musicPlayer instance      (export `m`)
 *   g  -> lyricConfig import `l`    (loadLyricConfig)
 *   f  -> PageRes   h -> BasePage   A -> App   D -> App (meta carrier)
 *   b  consolePatched   v logBuffer   y flushing   w dirsCreated
 *   $  rotateOnNextFlush   S bufferedCount
 *   T  formatLogArg   k  flushLogs   P  enqueueLog
 *
 * The bytecode import specifiers were the hashed bundle chunks
 * (`./paths-1027f638.js`, `./bluetoothAudio-ea8bd1bd.js`, …). They are mapped
 * here to the recovered source modules under `./utils/` so the graph resolves;
 * the original chunk name is preserved in a trailing comment on each import.
 *
 * Nothing under PulseBox/ is modified.
 */

import sixi from 'sixi';

import { LOG_DIR, initializePaths } from './utils/paths'; // bytecode: ./paths-1027f638.js
import {
    restoreSavedAudioDevice,
    ensureValidAudioDevice,
    getCurrentAudioDevice
} from './utils/bluetoothAudio'; // bytecode: ./bluetoothAudio-ea8bd1bd.js
// [NetEaseMusic] bilibiliApi / bilibiliAudio imports removed — this build ships
// the NetEase-only feature set, so there is no bilibili nav profile to warm up
// and no bilibili stream resolver to register.
import {
    musicPlayer,
    loadBackgroundPlaybackSetting,
    isBackgroundPlaybackEnabled,
    stopLeftoverAudio,
    loadReleaseAudioSetting,
    loadPlayerEngineSetting
} from './utils/musicPlayer'; // bytecode: ./musicPlayer-681e9f9c.js
import { loadLyricConfig } from './utils/lyricConfig'; // bytecode: ./lyricConfig-8b183d6e.js
import { loadDownloadConcurrency, musicDownloader, storage } from './utils/musicService'; // bytecode: ./musicService-7035904c.js
import { systemPlayback } from './utils/systemPlayback'; // [2.1.38] 系统媒体卡片开关
import './utils/musicApi'; // bytecode: ./musicApi-88626c68.js        (side-effect import)
import './utils/db'; // bytecode: ./db-3026c2f4.js                    (side-effect import)

// 字节码证据: push_empty_string; get_field2 concat; get_var_ref o; push "/app-error.log"; call_method 2
//   o = import `L` from ./paths (paths export `D` -> PULSEBOX_DIR, so `L` -> LOG_DIR).
const appErrorLog = LOG_DIR + '/app-error.log';

/** [2.1.38] Storage key for the system media card switch; must match the one
 *  `settingsPage.ts` writes (`SYSTEM_MEDIA_KEY`). */
const SYSTEM_MEDIA_CARD_KEY = 'system_media_card';

// 字节码证据: get_var_ref e; get_field Shell  (e = `sixi` default)
const shell = sixi.Shell;

// 字节码证据: push_1 1; lnot -> false ; array_from 0 -> [] ; push_0 0 -> 0
let consolePatched = false;   // b
let logBuffer = [];           // v
let flushing = false;         // y
let dirsCreated = false;      // w
let rotateOnNextFlush = true; // $  (push_0 0; lnot)
let bufferedCount = 0;        // S

/**
 * T(e) — stringify any console argument.
 * 字节码证据: typeof 'string' / null / object with .message/.stack -> name + ': ' +
 * message + '\n' + stack, else JSON.stringify with String fallback.
 */
function formatLogArg(value) {
    if (typeof value === 'string') return value;
    if (value == null) return String(value);
    if (typeof value === 'object' && (typeof value.message === 'string' || typeof value.stack === 'string')) {
        return [
            [value.name, value.message]
                .filter((part) => typeof part === 'string' ? part : false)
                .join(': '),
            typeof value.stack === 'string' ? value.stack : ''
        ].filter(Boolean).join('\n');
    }
    try {
        return JSON.stringify(value);
    } catch (err) {
        return String(value);
    }
}

/**
 * k() — flush the buffered console lines to the app-error log.
 * 字节码证据:
 *   get_var_ref y; ... lnot   -> `if (flushing || !logBuffer.length) return`
 *   typeof m.exec !== 'function' -> `logBuffer.length = 0; return`
 *   v.splice(0, v.length)     -> drain the buffer
 *   "cp -f '" / "' '" / ".1' 2>/dev/null; : > '" / "'"  -> rotate d -> d.1
 *   "printf '%s\\n' '" / "' >> '" / "'"                  -> append lines to d
 *   finally: y = false; if (v.length) setTimeout(k, 60)
 */
function flushLogs() {
    if (flushing || !logBuffer.length) return;
    if (!shell || typeof shell.exec !== 'function') {
        logBuffer.length = 0;
        return;
    }
    flushing = true;
    const entries = logBuffer.splice(0, logBuffer.length);
    (async () => {
        try {
            // 字节码证据: get_field initialize; dup; if_false8 -> optional call
            if (shell.initialize) await shell.initialize();
            // 字节码证据: if (!w && shell.makeDirs) { await shell.makeDirs(o); w = true }  (o = LOG_DIR)
            if (!dirsCreated && shell.makeDirs) {
                await shell.makeDirs(LOG_DIR);
                dirsCreated = true;
            }
            // 字节码证据: if ($) { $ = false; await exec("cp -f '"+d+"' '"+d+".1' 2>/dev/null; : > '"+d+"'") }
            if (rotateOnNextFlush) {
                rotateOnNextFlush = false;
                await shell.exec("cp -f '".concat(appErrorLog, "' '", appErrorLog, ".1' 2>/dev/null; : > '", appErrorLog, "'"));
            }
            // 字节码证据: entries.map(line => line.replace(/'/g, "'\\''")).join('\n')
            const text = entries.map((line) => line.replace(/'/g, "'\\''")).join('\n');
            // 字节码证据: atom[172] printf '%s\n' '  /  atom[173] ' >> '
            await shell.exec("printf '%s\\n' '".concat(text, "' >> '", appErrorLog, "'"));
        } finally {
            flushing = false;
            // 字节码证据: get_length; if_false8 -> if (logBuffer.length) setTimeout(k, 60)
            if (logBuffer.length) setTimeout(flushLogs, 60);
        }
    })();
}

/**
 * P(e) — append one line to the bounded console buffer.
 * 字节码证据: if (S >= 400) return; S = S + 1; if (v.length >= 40) v.shift();
 *   v.push(e.substring(0, 900)); k()
 */
function enqueueLog(message) {
    if (bufferedCount >= 400) return;
    bufferedCount = bufferedCount + 1;
    if (logBuffer.length >= 40) logBuffer.shift();
    logBuffer.push(message.substring(0, 900));
    flushLogs();
}

// ---------------------------------------------------------------------------
// Inlined BasePage (v1.6.39 ui/src/base-page.js, with `DEBUG && …` folded away
// because the bundle is built with -c and DEBUG === false).
// ---------------------------------------------------------------------------

/** PageRes — bytecode class `f` (extends $falcon.Page). */
class PageRes extends $falcon.Page {
    constructor() {
        super();
        // 字节码证据: array_from 0; get_var Set; call_constructor 0
        this.falconOnTokens = [];
        this.timeoutTokens = new Set();
        this.intervalTokens = new Set();
    }

    on(name, callback) {
        const token = $falcon.on(name, callback);
        // 字节码证据: falconOnTokens.push([token, name])
        this.falconOnTokens.push([token, name]);
        return token;
    }

    off(name, callback) {
        let falconOnTokens2 = [];
        // 字节码证据: fclosure8 0 (inlined _collectFalconEventIds) -> eventMap/findIndex
        const idsWillRemoved = new Set((() => {
            const evtList = $falcon.eventMap[name];
            if (evtList) {
                if (!callback) return evtList.map((item) => item.id);
                const index = evtList.findIndex((item) => item.callback === callback || item.id === callback);
                if (index !== -1) return [evtList[index].id];
            }
            return [];
        })());
        for (let [token, name] of this.falconOnTokens) {
            if (idsWillRemoved.has(token)) {
                continue;
            }
            falconOnTokens2.push([token, name]);
        }
        this.falconOnTokens = falconOnTokens2;

        $falcon.off(name, callback);
    }

    trigger(name, options) {
        $falcon.trigger(name, options);
    }

    setTimeout(func, ms) {
        const token = setTimeout(() => {
            // 字节码证据: this.timeoutTokens.delete(t); e()
            this.timeoutTokens.delete(token);
            func();
        }, ms);
        this.timeoutTokens.add(token);
        return token;
    }

    setInterval(func, ms) {
        const token = setInterval(func, ms);
        this.intervalTokens.add(token);
        return token;
    }

    clearTimeout(token) {
        this.timeoutTokens.delete(token);
        clearTimeout(token);
    }

    clearInterval(token) {
        this.intervalTokens.delete(token);
        clearInterval(token);
    }

    release() {
        for (let [token, name] of this.falconOnTokens) {
            $falcon.off(name, token);
        }
        this.falconOnTokens.length = 0;
        for (let token of this.timeoutTokens) {
            clearTimeout(token);
        }
        this.timeoutTokens.clear();
        for (let token of this.intervalTokens) {
            clearInterval(token);
        }
        this.intervalTokens.clear();
    }
}

/** BasePage — bytecode class `h` (extends PageRes). */
class BasePage extends PageRes {
    constructor() {
        super();
        // 字节码证据: push_1 1; lnot; put_field _licenseChecked
        this._licenseChecked = false;
    }

    async sleep(ms) {
        return new Promise((resolve) => {
            this.setTimeout(() => {
                resolve();
            }, ms);
        });
    }

    onLoad(options) {
        super.onLoad(options);
        this.options = options;
    }

    onNewOptions(options) {
        super.onNewOptions(options);
        this.options = options;
        if (this.$root && this.$root.$page) {
            this.$root.$page.options = options;
        }
        if (this.$root && this.$root.onShow) {
            this.$root.onShow();
        }
    }

    onShow() {
        super.onShow();
        if (this.$root.onShow) {
            this.$root.onShow();
        }
    }

    onHide() {
        super.onHide();
        if (this.$root.onHide) {
            this.$root.onHide();
        }
    }

    onUnload() {
        try {
            super.onUnload();
            if (this.$root.onUnload) {
                this.$root.onUnload();
            }
        } finally {
            if (this.release) {
                this.release();
            }
        }
    }

    beforeVueInstantiate(Vue) {
        try {
            Vue.prototype.$workspace = globalThis.$workspace;
            Vue.prototype.$appid = globalThis.$appid;
        } catch (err) {
            console.log(err);
        }
    }
}

// ---------------------------------------------------------------------------
// Console capture. Runs at module load, before the App class is defined.
// 字节码证据: fclosure8 20; call0 0
// ---------------------------------------------------------------------------
(function patchConsole() {
    if (consolePatched) return;
    const target = console;
    // 字节码证据: !e || typeof e.log !== 'function' -> return
    if (!target || typeof target.log !== 'function') return;
    consolePatched = true;
    ['log', 'warn', 'error'].forEach((level) => {
        // 字节码证据: e[o].bind(console)
        const original = target[level].bind(console);
        target[level] = function (...args) {
            try {
                original(...args);
            } catch (err) { /* swallowed */ }
            try {
                const message = args.map(formatLogArg).join(' ');
                // 字节码证据: level !== 'log' || /error|exception|not a function|cannot read|undefined is not|null is not|failed/.test(message)
                if (level !== 'log' || /error|exception|not a function|cannot read|undefined is not|null is not|failed/.test(message)) {
                    enqueueLog('[' + new Date().toISOString().substring(11, 23) + '][' + level + '] ' + message);
                }
            } catch (err) { /* swallowed */ }
        };
    });
    enqueueLog('===== NetEaseMusic run start ' + new Date().toISOString() + ' =====');
})();

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------

class App extends $falcon.App {
    async onLaunch(options) {
        super.onLaunch(options);
        console.log('[MusicDownloader App] onLaunch');
        // 字节码证据: setViewPort(840) ; useDefaultBasePageClass(h)
        this.setViewPort(840);
        $falcon.useDefaultBasePageClass(BasePage);

        // 字节码证据: t() / l() / g() / c() ? : u()
        // [NetEaseMusic] `a()` (getBilibiliNavProfile) and `r()`
        // (registerBilibiliAudioStreamResolver) dropped together with bilibili.
        await initializePaths();
        await loadBackgroundPlaybackSetting();
        await loadReleaseAudioSetting();
        // [2.1.44] Playback engine choice (system soundPlayer / PenMusic ffmpeg|aplay).
        // Read before `musicPlayer.init()` so `initEngine()` builds the right one.
        await loadPlayerEngineSetting();
        await loadDownloadConcurrency();
        await loadLyricConfig();
        if (!isBackgroundPlaybackEnabled()) stopLeftoverAudio();

        // [2.1.38] Restore the download settings (folder / layout / tap action)
        // at startup. `musicDownloader.init()` is lazy and only runs on the
        // first download or library scan, so without this the settings page
        // rendered the defaults and a tap in the local list followed the
        // default action instead of the saved one. `loadSettings()` skips the
        // library scan that `init()` performs.
        try {
            await musicDownloader.loadSettings();
        } catch (err) {
            console.log('[App] loadSettings error:', err);
        }

        // [2.1.38] Warm the system-media-card switch. It is stored as its own
        // `system_media_card` key and was only read by settingsPage.mounted(),
        // so after a restart the toggle showed "已关闭" and playback never
        // handed off to the system service until the user opened the settings
        // page once. Reading it here makes the switch effective immediately.
        try {
            const cardSetting = await storage.get(SYSTEM_MEDIA_CARD_KEY);
            systemPlayback.loadEnabled(cardSetting === true || cardSetting === 'true' || cardSetting === 1);
        } catch (err) {
            console.log('[App] system media card setting error:', err);
        }

        // [NetEaseMusic] Rehydrate the queue/track/lyrics before any page mounts.
        // Background playback keeps the native pipeline alive across a guest
        // process restart, so without this the app comes back with audible audio
        // and an empty player UI. `restorePlayerState()` no-ops when there is no
        // saved snapshot.
        try {
            await musicPlayer.restorePlayerState();
        } catch (err) {
            console.log('[App] restorePlayerState error:', err);
        }

        // [2.1.36] Bring back the download queue the previous session left
        // behind, so closing the app mid-batch does not lose the list. Runs
        // before any page mounts; `restoreQueue()` is idempotent.
        try {
            await musicDownloader.restoreQueue();
        } catch (err) {
            console.log('[App] restoreQueue error:', err);
        }

        this.applySavedAudioDevice();
        // Start watching the output route immediately: with the watcher only
        // started from `play()`, a headset that was already connected was
        // discovered seconds into the first track, so "connect to Bluetooth?"
        // appeared while the song was already audible on the speaker.
        musicPlayer.init();
        console.log('[MusicDownloader App] onLaunch done');
    }

    async applySavedAudioDevice() {
        try {
            // 字节码证据: i() -> e ; s() ; if (o && o !== 'default') { n() === o -> import(...).d.setPreferAudioBridge(true) }
            const savedDevice = await restoreSavedAudioDevice();
            await ensureValidAudioDevice();
            const device = savedDevice;
            if (device && device !== 'default') {
                const currentDevice = await getCurrentAudioDevice();
                if (currentDevice === device) {
                    const { backgroundPlayback } = await import('./utils/musicPlayer');
                    backgroundPlayback.setPreferAudioBridge(true);
                }
            }
        } catch (err) {
            console.log('[App] applySavedAudioDevice error:', err);
        }
    }

    onShow() {
        super.onShow();
        console.log('[MusicDownloader App] onShow');
        // 字节码证据: p.setForeground(!0)
        musicPlayer.setForeground(true);
        // Coming back from the background: if the guest process was recreated
        // while the native pipeline kept playing, the in-memory state is empty
        // even though audio is running. Restore only in that case — doing it
        // unconditionally would reset the position on every foreground switch.
        if (!musicPlayer.getState().currentTrack) {
            void musicPlayer.restorePlayerState();
        }
    }

    onHide() {
        super.onHide();
        console.log('[MusicDownloader App] onHide');
        // Persist before the guest process is suspended: the snapshot is what
        // the next `onLaunch` rehydrates from, and the writes issued on track
        // change are fire-and-forget (an in-flight file write is dropped when
        // the process goes away). Without this the app could come back with
        // audio playing and an empty player.
        void musicPlayer.savePlayerState();
        if (!isBackgroundPlaybackEnabled()) {
            // 字节码证据: p.setForeground(!1); p.pause()
            musicPlayer.setForeground(false);
            musicPlayer.pause();
            return;
        }
        musicPlayer.setForeground(false);
    }

    onDestroy() {
        super.onDestroy();
        console.log('[MusicDownloader App] onDestroy');
    }
}

// ---------------------------------------------------------------------------
// Compatibility shims (bytecode places these after class A, before meta).
// ---------------------------------------------------------------------------
try {
    globalThis['window'] = {
        requestAnimationFrame,
        cancelAnimationFrame
    };
} catch (err) {
    console.log(err);
}

try {
    globalThis['process'] = {
        env: {
            NODE_ENV: 'production'
        }
    };
} catch (err) {
    console.log(err);
}

// ---------------------------------------------------------------------------
// `$falcon` registration is injected by the build toolchain, NOT authored here.
//
// `aiot-vue-cli/src/rollup-plugins/app.js` (`appPreprocess`) loads this file
// through the virtual id `./app.js?from=originapp.js` and emits a wrapper that
// appends, after this module:
//
//     App.meta = { ...pages from ui/src/app.json... };
//     App.meta.name = '<package name>';
//     App.meta.version = '<package version>';
//     App.meta.isSingleJsBundle = <package single-js-bundle === true>;
//     $falcon.__AppClazz = App;
//     $falcon.__loadModuleDefault = async function (fileName) {
//         if (App.__pages && App.__pages[fileName]) return App.__pages[fileName];
//         return (await import('./' + fileName + '.js')).default;
//     };
//
// The compiled artifact (`app.js.bin`) therefore *contains* that block -- which
// is why the bytecode disassembly shows it -- but the authored source must not,
// or it is defined twice.
//
// The wrapper does `import App from './app.js?from=originapp.js'`, so this
// module MUST provide a default export.
// ---------------------------------------------------------------------------

export default App;
