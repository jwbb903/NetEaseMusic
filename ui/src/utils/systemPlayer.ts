/**
 * Optional hand-off to the pen's built-in player app.
 *
 * The system player (`8001650599023931`, appName 播放器) is a *service* miniapp:
 * its manifest declares `props.Bootup: ["mediaPlayerService"]` and clients talk
 * to it over Falcon's service channel. The client API is a native module built
 * into `libfalcon.so` (`falcon::service_proxy_module_init`), so nothing has to
 * be vendored:
 *
 *     import ServiceProxy from '$service_proxy';
 *     const p = new ServiceProxy();
 *     p.onConnected = () => p.sendCommand('playMedia', { mediaInfo: '...' });
 *     p.connect('falcon://8001650599023931/mediaPlayerService');
 *
 * Both halves of that protocol were read out of shipped bytecode, not guessed:
 * the player's own `index.js.bin` builds the channel and sends
 * `playMedia`/`playAlbum`/`delMedias`/…, and 古诗文讲解's
 * `lookupServiceManager-*.js` uses the identical `$service_proxy` pattern
 * against `falcon://8080252464522508/lookup`.
 *
 * What is NOT known yet: the payload enums (`media_source`, `media_list_type`).
 * They belong to the player's own album model, so this module ships a probe
 * that fires a matrix of candidate payloads and logs what the service makes of
 * each one. Flip the setting, play a song, read `[SYS]` lines in the log.
 */
import ServiceProxy from '$service_proxy';
import type { PlayableTrack } from './musicPlayer';
import { storage } from './musicService';
import { PROVIDER_LIST_NAME, PROVIDER_PATH, SYSTEM_PLAYER_APP_ID as PLAYER_APP_ID, APP_ID } from './providerContract';

export type PlayerEngine = 'inapp' | 'system';

const ENGINE_KEY = 'player_engine';
const SYSTEM_PLAYER_APPID = PLAYER_APP_ID;

import sixi from 'sixi';

const SYSTEM_APP_ID = APP_ID;
const SERVICE = 'mediaPlayerService';

/** `[SYS]` lines go to `console.warn` because `console.log` is not persisted on
 *  the pen (only `console.warn`/`error` reach /userdata/applog). */
function sysLog(...args: any[]) {
    try {
        console.warn('[SYS]', ...args);
    } catch (e) {
        /* ignore */
    }
}

export async function loadPlayerEngine(): Promise<PlayerEngine> {
    try {
        const value = await storage.get(ENGINE_KEY);
        return value === 'system' ? 'system' : 'inapp';
    } catch (e) {
        return 'inapp';
    }
}

export async function savePlayerEngine(engine: PlayerEngine): Promise<void> {
    try {
        await storage.set(ENGINE_KEY, engine);
    } catch (e) {
        sysLog('save engine failed', String(e));
    }
}

class SystemPlayer {
    /** Track count of the queue being handed over. `album_info.media_cnt` used to
     *  be the literal string '0', so even a successful hand-off described an
     *  empty album to the player. */
    private queueCount = 0;

    private lastHandOff = 0;

    setQueueCount(count: number) {
        this.queueCount = Math.max(0, Math.floor(Number(count) || 0));
    }

    private proxy: any = null;

    private connecting = false;

    private connected = false;

    /** Hand-off waiting for the channel to come up. */
    private pending: { track: PlayableTrack; attempts: number } | null = null;

    /** Lazily create + connect the channel. Safe to call repeatedly. */
    connect(): boolean {
        if (this.connected) return true;
        if (this.connecting) return false;
        this.connecting = true;
        try {
            if (!this.proxy) {
                this.proxy = new ServiceProxy();
                this.proxy.onConnected = () => {
                    this.connected = true;
                    this.connecting = false;
                    sysLog('service connected');
                };
                this.proxy.onDisconnected = () => {
                    this.connected = false;
                    this.connecting = false;
                    sysLog('service disconnected');
                };
            }
            const url = 'falcon://' + SYSTEM_PLAYER_APPID + '/' + SERVICE;
            sysLog('connecting', url);
            this.proxy.connect(url);
        } catch (error) {
            this.connecting = false;
            sysLog('connect threw', String(error));
            return false;
        }
        // `connect` is asynchronous: the callback may land on a later tick.
        return this.connected;
    }

    isReady(): boolean {
        try {
            return !!(this.proxy && this.proxy.isConnected && this.proxy.isConnected());
        } catch (e) {
            return false;
        }
    }

    private send(command: string, params?: any): any {
        try {
            const result = this.proxy.sendCommand(command, params);
            sysLog('sendCommand', command, 'ok', JSON.stringify(result === undefined ? null : result));
            return result;
        } catch (error) {
            sysLog('sendCommand', command, 'threw', String(error));
            return null;
        }
    }

    /**
     * The single request the player actually understands.
     *
     * `playAlbum(params, cb)` → `pauseCurrentProvider()` → `startNextProvider()`
     * → `parsePlayInformation(params.playInfo)` → `$falcon.startProvider(path)`
     * (read from the player's own `mediaPlayerService.js`). Both `playOptions`
     * and `playInfo` are JSON **strings**, not objects — the service calls
     * `JSON.parse` on each. `provider_info.path` is what makes the player pull
     * *our* provider in; without it the player has nothing to browse, which is
     * why simply opening the player never showed our library.
     */
    private buildRequest(track: PlayableTrack): { playOptions: string; playInfo: string } {
        const anyTrack = track as any;
        const id = String(anyTrack.sourceId || anyTrack.songId || anyTrack.id || track.path || '');
        const title = String(anyTrack.name || anyTrack.title || '');
        const local = track.sourceType === 'local';
        const media = {
            media_id_key: id,
            media_title: title,
            media_source: 'nemusic',
            media_url: String(anyTrack.streamUrl || ''),
            media_file: local ? String(track.path || '') : '',
            media_image_url: String(anyTrack.coverUrl || track.cover || ''),
            media_duration: String(Math.round(Number(anyTrack.duration || 0))),
            media_file_size: String(track.size || 0)
        };
        const playInfo = {
            media_list_type: PROVIDER_LIST_NAME,
            provider_info: { type: 'mediaplayer_list', name: PROVIDER_LIST_NAME, path: PROVIDER_PATH },
            album_info: {
                album_title: '网易云音乐',
                dir_id: '',
                media_cnt: String(this.queueCount),
                appName: '网易云音乐',
                appId: SYSTEM_APP_ID
            },
            media_info: media
        };
        const playOptions = {
            from: 'netease',
            supportPlayMode: '[0,1,2]',
            subTitleShowAllOption: '1',
            supportRebootResumeMedia: '1'
        };
        return { playOptions: JSON.stringify(playOptions), playInfo: JSON.stringify(playInfo) };
    }

    /**
     * Ask the system player to take over. Returns true only when the channel was
     * already connected — the first attempt usually just establishes it, so the
     * caller falls back to in-app playback and the next tap uses the service.
     */
    play(track: PlayableTrack): boolean {
        // The app can re-enter playback from a watchdog retry; handing over more
        // than once per few seconds just spams the dead service and relaunches
        // the player repeatedly (observed at 6s intervals in the pen's log).
        const now = Date.now();
        if (now - this.lastHandOff < 5000) {
            sysLog('hand-off throttled');
            return true;
        }
        this.lastHandOff = now;
        const ready = this.isReady();
        if (!ready) {
            this.connect();
            // The channel open is asynchronous, so hand the request over on a
            // later tick instead of making the user tap twice.
            this.pending = { track, attempts: 0 };
            sysLog('channel opening, retrying hand-off');
            setTimeout(() => this.flushPending(), 1200);
            return false;
        }
        const request = this.buildRequest(track);
        sysLog('playAlbum', request.playInfo.slice(0, 240));
        this.send('playAlbum', request);
        // The player consumes the album on its next boot, so give it a moment
        // to store it before the app process starts.
        setTimeout(() => this.launchPlayer(), 500);
        this.send('showMediaPlayer');
        return true;
    }

    /** Retry the hand-off once the channel reports connected. */
    private flushPending() {
        const pending = this.pending;
        if (!pending) return;
        if (!this.isReady()) {
            if (pending.attempts < 4) {
                pending.attempts += 1;
                setTimeout(() => this.flushPending(), 1000);
            } else {
                sysLog('give up: channel never connected');
                this.pending = null;
            }
            return;
        }
        this.pending = null;
        sysLog('channel ready, sending playAlbum');
        this.play(pending.track);
    }

    /**
     * Bring the player's own UI up.
     *
     * The service endpoint accepts commands even when the player's process is
     * dead (the `sendCommand` promise resolves `ok`), which is what made the
     * first three attempts look like a protocol problem: the payload was fine,
     * nothing was listening. The player only reads a handed-over album during
     * its boot-time `checkAndResume`, so the sequence has to be
     * "store the album, then launch the app".
     */
    launchPlayer(): boolean {
        const anyFalcon = $falcon as any;
        // How the pen actually launches another app, taken from the one shipped
        // app that does it (`8001782559140681` apps_manage.js, `launchApp(){
        //   shell.exec('miniapp_cli start "' + appid + '" > /dev/null 2>&1 &')
        // }`) — its bytecode is the only real-world caller on this firmware.
        // `$falcon.launchApp` exists but its binding rejects every argument
        // shape with `TypeError: cannot convert to object`, and `navTo` only
        // walks our own page stack, so the CLI is the supported route.
        try {
            const shell = (sixi as any).Shell;
            if (shell && typeof shell.exec === 'function') {
                const command = 'miniapp_cli start "' + SYSTEM_APP_ID + '" > /dev/null 2>&1 &';
                sysLog('launch via cli', command);
                const result = shell.exec(command);
                if (result && typeof result.then === 'function') {
                    result.then((out: any) => sysLog('cli launch result', String(out).slice(0, 80)))
                        .catch((error: any) => sysLog('cli launch failed', String(error)));
                }
                return true;
            }
            sysLog('launch: Shell.exec unavailable');
        } catch (error) {
            sysLog('launch via cli threw', String(error));
        }
        return false;
    }

    /** Fire the hand-off and log the outcome. Used by the settings probe. */
    probe(track: PlayableTrack): void {
        if (!this.isReady()) {
            this.connect();
            sysLog('probe: not connected, retrying in 1200ms');
            setTimeout(() => this.probe(track), 1200);
            return;
        }
        const request = this.buildRequest(track);
        sysLog('probe playAlbum', request.playInfo.slice(0, 300));
        this.send('playAlbum', request);
        setTimeout(() => this.send('showMediaPlayer'), 900);
        setTimeout(() => this.send('playAlbum', request), 2600);
    }

    stop(): void {
        if (!this.isReady()) return;
        this.send('resetPlayer');
    }

    disconnect(): void {
        try {
            if (this.proxy && typeof this.proxy.disconnect === 'function') {
                this.proxy.disconnect();
            }
        } catch (e) {
            sysLog('disconnect threw', String(e));
        }
        this.connected = false;
    }
}

export const systemPlayer = new SystemPlayer();
