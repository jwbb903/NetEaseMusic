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

export type PlayerEngine = 'inapp' | 'system';

const ENGINE_KEY = 'player_engine';
const SYSTEM_PLAYER_APPID = '8001650599023931';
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

/** One probe attempt: the payload the service is asked to accept. */
interface ProbeAttempt {
    name: string;
    command: string;
    params: any;
}

class SystemPlayer {
    private proxy: any = null;

    private connecting = false;

    private connected = false;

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
     * Candidate payloads, most likely first.
     *
     * `media_id_key` carries either a local path (what the player's own local
     * list uses) or a cloud song id; `album_key` groups them into the player's
     * list view. All four fields are required by the player's own
     * `MediaplayerServiceProxy.playMedia` — it copies them verbatim into a JSON
     * string under `mediaInfo`.
     */
    private attempts(track: PlayableTrack): ProbeAttempt[] {
        const path = String(track.path || '');
        const songId = String(track.sourceId || '');
        const title = String(track.name || '');
        const artist = String(track.artist || '');
        const cover = String(track.cover || '');
        const duration = Number((track as any).duration || 0);
        // The player's own media descriptors use these keys (read from its
        // `index.js` atom table): media_id_key, media_title, media_image_url,
        // media_image_file, media_duration, playing_status.
        const descriptor = {
            media_id_key: path || songId,
            media_title: title,
            media_image_url: cover,
            media_duration: duration
        };
        const info = (source: string, listType: string, extra: any = {}) => JSON.stringify({
            media_source: source,
            media_list_type: listType,
            media_id_key: path || songId,
            album_key: extra.album_key || '',
            media_title: title,
            media_image_url: cover,
            media_duration: duration,
            medias: [descriptor]
        });
        void artist;
        return [
            { name: 'local/local', command: 'playMedia', params: { mediaInfo: info('local', 'local') } },
            { name: 'local/album', command: 'playMedia', params: { mediaInfo: info('local', 'album', { album_key: 'local' }) } },
            { name: 'file/local', command: 'playMedia', params: { mediaInfo: info('file', 'local') } },
            { name: 'cloudmusic/song', command: 'playMedia', params: { mediaInfo: info('cloudmusic', 'song') } },
            { name: 'bare-descriptor', command: 'playMedia', params: { mediaInfo: JSON.stringify(descriptor) } }
        ];
    }

    /**
     * Ask the system player to take over. Returns true only when the channel was
     * already connected — the first attempt usually just establishes it, so the
     * caller falls back to in-app playback and the next tap uses the service.
     */
    play(track: PlayableTrack): boolean {
        const ready = this.isReady();
        if (!ready) {
            this.connect();
            sysLog('not connected yet, will retry on next play');
            return false;
        }
        const list = this.attempts(track);
        const attempt = list[0];
        sysLog('play', attempt.name, JSON.stringify(attempt.params).slice(0, 240));
        this.send(attempt.command, attempt.params);
        this.send('showMediaPlayer');
        return true;
    }

    /** Fire every candidate and log the outcome. Used by the settings probe. */
    probe(track: PlayableTrack): void {
        if (!this.isReady()) {
            this.connect();
            sysLog('probe: not connected, retrying in 1200ms');
            setTimeout(() => this.probe(track), 1200);
            return;
        }
        const list = this.attempts(track);
        list.forEach((attempt, index) => {
            setTimeout(() => {
                sysLog('probe', index, attempt.name, JSON.stringify(attempt.params).slice(0, 300));
                this.send(attempt.command, attempt.params);
            }, index * 900);
        });
        setTimeout(() => this.send('showMediaPlayer'), list.length * 900 + 400);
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
