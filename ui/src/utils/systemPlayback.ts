/**
 * Foreground half of the system media-card integration.
 *
 * Handing a queue to the system media service makes the firmware own playback:
 * audio keeps running when our app is hidden, the hardware keys drive it, and a
 * card appears in the drop-down with the current lyric as its second line.
 *
 * Ownership rule: before any control call we re-read `getCurrentMedia` and
 * check that both `media_source` and the embedded `albumKey` are still ours.
 * Without that, a `pause` intended for our track would stop whatever the user
 * switched to in another app.
 */
import ServiceProxy from '$service_proxy';
import {
    APPID,
    SERVICE,
    MEDIA_SOURCE,
    PROVIDER,
    parseMediaKey,
    readMedia,
    mediaFor,
    call
} from './systemMediaContract';

/** 用户开关的存储键。 */
const ENABLED_KEY = 'system_media_card';

function slog(...args: any[]) {
    try {
        console.warn('[SYS]', ...args);
    } catch (error) {
        /* ignore */
    }
}

export interface SystemQueueItem {
    id: string;
    source: string;
    title: string;
    artist?: string;
    /** Milliseconds. The service expects ms, not seconds. */
    durationMs: number;
    /** Pre-resolved stream URL, so the Provider needs no network round trip. */
    mediaUrl?: string;
    lyricText?: string;
}

export class SystemPlayback {
    private proxy: any = null;

    private albumKey = '';

    /**
     * 开关状态。默认关，因为一旦交给系统解码，应用内的播放器就不出声了——
     * 这条链路的音频表现只能在真机上判断，所以交给用户自己选。
     */
    private enabled = false;

    /** 固件是否提供 `$service_proxy`。没有就永远不给开。 */
    private supported: boolean | null = null;

    /** 探测一次。结果缓存；构造 ServiceProxy 本身很轻，但探测会连服务。 */
    isSupported(): boolean {
        if (this.supported === null) {
            try {
                const AnyProxy: any = ServiceProxy;
                this.supported = typeof AnyProxy === 'function';
            } catch (error) {
                this.supported = false;
            }
            if (!this.supported) slog('$service_proxy 不可用，系统媒体卡片关闭');
        }
        return this.supported;
    }

    isEnabled(): boolean {
        return this.enabled && this.isSupported();
    }

    setEnabled(value: boolean): boolean {
        const next = !!value && this.isSupported();
        if (!next && this.albumKey) {
            // Disconnecting does NOT end the system session (foreground.md): while
            // it keeps playing our pause/next would go through the dead path.
            // `resetPlayer` is the only way to truly stop it.
            const key = this.albumKey;
            void this.control('resetPlayer')
                .then(
                    () => {
                        if (this.albumKey === key) this.albumKey = '';
                    },
                    (error: any) => {
                        slog('resetPlayer failed', String(error));
                        if (this.albumKey === key) this.albumKey = '';
                    }
                );
        }
        this.enabled = next;
        return next;
    }

    loadEnabled(raw: any): void {
        this.enabled = raw === true || raw === 'true' || raw === 1;
    }

    getAlbumKey(): string {
        return this.albumKey;
    }

    private sequence = 0;

    private connecting: Promise<void> | null = null;

    private commands: Promise<any> = Promise.resolve();

    private proxyFor(): any {
        if (!this.proxy) {
            const AnyProxy: any = ServiceProxy;
            this.proxy = new AnyProxy();
        }
        return this.proxy;
    }

    connect(): Promise<void> {
        const proxy = this.proxyFor();
        try {
            if (typeof proxy.isConnected === 'function' && proxy.isConnected()) {
                return Promise.resolve();
            }
        } catch (error) {
            /* fall through and try to connect */
        }
        if (this.connecting) return this.connecting;
        this.connecting = new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => reject(Error('connect timeout')), 2500);
            proxy.onConnected = () => {
                clearTimeout(timer);
                resolve();
            };
            proxy.onDisconnected = () => {
                clearTimeout(timer);
                reject(Error('disconnected'));
            };
            try {
                proxy.connect(SERVICE);
            } catch (error) {
                clearTimeout(timer);
                reject(error);
            }
        }).then(
            (value: void) => {
                this.connecting = null;
                return value;
            },
            (error: any) => {
                this.connecting = null;
                throw error;
            }
        );
        return this.connecting;
    }

    /** Hand `items[index]` (plus the whole queue) to the system service. */
    play(items: SystemQueueItem[], index: number, firstUrl: string): Promise<string> {
        const result = this.commands.then(() => this.startAlbum(items, index, firstUrl));
        this.commands = result.catch(() => undefined);
        return result;
    }

    private async startAlbum(items: SystemQueueItem[], index: number, firstUrl: string): Promise<string> {
        if (!items[index]) throw Error('no valid queue entry');
        await this.connect();
        const key = Date.now().toString(36) + '-' + (++this.sequence).toString(36);
        const firstSession = { mediaUrl: firstUrl, startMs: 0 };
        const info = {
            provider_info: { type: 'mediaplayer_list', name: '网易云音乐', path: PROVIDER },
            play_album_unique_id: key,
            media_list_type: MEDIA_SOURCE,
            album_info: {
                album_source: MEDIA_SOURCE,
                album_key: key,
                album_title: '网易云音乐',
                appId: APPID
            },
            media_info: mediaFor(items[index], key, index, firstSession),
            // Private payload, read only by our Provider's `entryAlbum`.
            backgroundQueue: { items, index, firstSession }
        };
        const accepted = await call(this.proxy, 'playAlbum', {
            // Both of these are JSON STRINGS on the wire; passing objects makes
            // the service drop the request without an error.
            playInfo: JSON.stringify(info),
            playOptions: JSON.stringify({
                mediaPlayerRecentPlayEnable: 0,
                supportRebootResumeMedia: false
            })
        });
        slog('playAlbum accepted', String(accepted));
        if (accepted === false) throw Error('rejected by system player');
        this.albumKey = key;
        return key;
    }

    /** Still ours? Compared on media_source plus the albumKey inside the id. */
    async isOwner(key: string = this.albumKey): Promise<boolean> {
        if (!key) return false;
        try {
            const current = readMedia(await call(this.proxyFor(), 'getCurrentMedia'));
            if (!current || current.media_source !== MEDIA_SOURCE) return false;
            const parsed = parseMediaKey(current.media_id_key);
            return !!parsed && parsed.albumKey === key;
        } catch (error) {
            slog('isOwner failed', String(error));
            return false;
        }
    }

    async control(action: string, params: any = {}): Promise<boolean> {
        const allowed = ['pause', 'play', 'playNext', 'playPrev', 'seekPosition', 'resetPlayer'];
        if (allowed.indexOf(action) < 0) throw Error('unknown command ' + action);
        const key = this.albumKey;
        if (!(await this.isOwner(key)) || key !== this.albumKey) return false;
        this.proxyFor().sendCommand(action, params);
        if (action === 'resetPlayer') this.albumKey = '';
        return true;
    }

    async position(): Promise<number> {
        try {
            const value = await call(this.proxyFor(), 'getCurrentPos');
            return Number(value) || 0;
        } catch (error) {
            return 0;
        }
    }

    async playing(): Promise<boolean> {
        try {
            return !!(await call(this.proxyFor(), 'getIsPlaying'));
        } catch (error) {
            return false;
        }
    }

    disconnect() {
        try {
            if (this.proxy) this.proxy.disconnect();
        } catch (error) {
            /* ignore */
        }
    }
}

export const systemPlayback = new SystemPlayback();
