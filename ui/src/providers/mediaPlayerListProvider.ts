/**
 * `mediaPlayerList` provider — lets the pen's built-in player app browse and
 * play *our* library, while our own player keeps working independently.
 *
 * Both front ends coexist because they occupy different layers: the system
 * player owns its UI and its own decoder, we only feed it an album and the
 * playable URLs. Nothing here touches our audio pipeline; when the user plays
 * from our UI we never call this provider at all.
 *
 * ---------------------------------------------------------------------------
 * Contract source (all of it read from shipped bytecode, not guessed)
 * ---------------------------------------------------------------------------
 * `8001649731775833` (official 网易云音乐, v1.4.8) registers
 * `providers/mediaPlayerListProvider.js` through its app config, and the
 * bundler emits it as a separate `providers/*.js.bin` entry
 * (`aiot-vue-cli/src/libs/appinfo.js:286` `getProviderInputs`).
 *
 * That module's disassembly gives this exact shape:
 *
 *     class CloudMusicMediaList extends $falcon.ServiceProvider {
 *         onCreate()            // connect() to falcon://…/mediaPlayerService
 *         onNewOptions(opts)    // album_key + playInfo handed over by the player
 *         onDestroy()           // disconnect()
 *         onConnected()         // sendProviderReady()
 *         onCommand(cmd, params)
 *         getProviderType(cb)   // cb('mediaplayer_list')
 *         getPoviderName()      // NB: the framework really does spell it
 *                               //     "Povider" — the misspelling is load-bearing
 *         sendProviderReady()   // sendCommand('providerReady')
 *     }
 *
 * and these commands are dispatched (every other name is logged as
 * `no handled action=`): getCurrentAlbum, entryAlbum, loadMore, loadMedia,
 * loadFirstMedia, loadLastMedia, previous, random, downloadSubtitleFile,
 * getFavoriteState, addToFavorite, removeFromFavorite, clearMediaList,
 * notifyMediaPlayAction, getCurrentMediaCount, delMedia, delMedias.
 *
 * Reply style is the one part that bytecode cannot settle: the official
 * handlers take a `callback` and invoke it with the payload, while
 * `ServiceProvider` may also forward a plain `return` value. Both are done here
 * so either dispatch path works.
 */
import type { PlayableTrack } from '../utils/musicPlayer';
import { musicPlayer } from '../utils/musicPlayer';
import { getSongUrlInfo } from '../utils/musicApi';

/** The runtime installs this class globally (`@types/falcon.d.ts:96`), and its
 *  declaration — `getPoviderName()`, `sendProviderReady()`, `onCommand(action,
 *  params, cb)` — matches the official provider's bytecode exactly, which is
 *  independent confirmation of the contract above. */
const Base: any = ServiceProvider;
const ALBUM_KEY = 'nemusic-now-playing';

/** `console.log` is not persisted on the pen; only warn/error reach applog. */
function plog(...args: any[]) {
    try {
        console.warn('[PROV]', ...args);
    } catch (e) {
        /* ignore */
    }
}

interface ProviderMedia {
    media_id_key: string;
    media_title: string;
    media_image_url: string;
    media_duration: number;
    // The player needs a playable URL from somewhere; ship every spelling we
    // have seen in its atom table so it can pick whichever it reads.
    media_url?: string;
    media_src?: string;
    url?: string;
}

function toMedia(track: PlayableTrack, url: string): ProviderMedia {
    const media: ProviderMedia = {
        media_id_key: String((track as any).sourceId || (track as any).songId || (track as any).id || track.path || ''),
        media_title: String((track as any).name || (track as any).title || ''),
        media_image_url: String((track as any).coverUrl || track.cover || ''),
        media_duration: Number((track as any).duration || 0)
    };
    if (url) {
        media.media_url = url;
        media.media_src = url;
        media.url = url;
    }
    return media;
}

(function registerMediaPlayerListProvider() {
    class NetEaseMediaPlayerList extends Base {
        /** Called when the player opens our album; keep it for `playOptions`. */
        private newOptions: any = null;

        private connected = false;

        onCreate() {
            plog('onCreate');
            // Reach the player's service so the channel is bidirectional; the
            // player also connects to us, but it expects us to know the path.
            try {
                if (typeof (this as any).connect === 'function') {
                    (this as any).connect('falcon://8001650599023931/mediaPlayerService');
                }
            } catch (error) {
                plog('connect failed', String(error));
            }
        }

        onNewOptions(options: any) {
            this.newOptions = options || null;
            plog('onNewOptions', JSON.stringify(options || null).slice(0, 200));
        }

        onDestroy() {
            plog('onDestroy');
            this.connected = false;
            try {
                if (typeof (this as any).disconnect === 'function') {
                    (this as any).disconnect();
                }
            } catch (error) {
                plog('disconnect failed', String(error));
            }
        }

        onConnected() {
            this.connected = true;
            plog('onConnected -> providerReady');
            this.sendProviderReady();
        }

        getProviderType(callback?: (type: string) => void) {
            const type = 'mediaplayer_list';
            if (typeof callback === 'function') callback(type);
            return type;
        }

        /** Spelled "Povider" on purpose — see the file header. */
        getPoviderName() {
            return 'nemusic-MediaPlayerListProvider';
        }

        sendProviderReady() {
            try {
                if (typeof (this as any).sendCommand === 'function') {
                    (this as any).sendCommand('providerReady');
                }
            } catch (error) {
                plog('providerReady failed', String(error));
            }
        }

        onCommand(command: string, params: any, callback?: any) {
            const respond = (payload: any) => {
                if (typeof callback === 'function') callback(payload);
                return payload;
            };
            plog('command', command, JSON.stringify(params || null).slice(0, 160));
            switch (command) {
                case 'getCurrentAlbum':
                case 'entryAlbum':
                    return respond(this.buildAlbum());
                case 'loadMore':
                    // The queue is already fully materialised, so there is
                    // nothing more to append.
                    return respond({ has_more: false, media_list: [] });
                case 'getCurrentMediaCount':
                    return respond(this.queue().length);
                case 'getFavoriteState':
                    return respond({ favorite: false });
                case 'addToFavorite':
                case 'removeFromFavorite':
                case 'clearMediaList':
                case 'delMedia':
                case 'delMedias':
                case 'notifyMediaPlayAction':
                    return respond({ success: true });
                case 'downloadSubtitleFile':
                    return respond({ success: false });
                case 'loadMedia':
                case 'loadFirstMedia':
                case 'loadLastMedia':
                case 'previous':
                case 'next':
                case 'random':
                    // These need a resolved stream URL, so answer asynchronously.
                    void this.resolveAndRespond(command, params, callback);
                    return undefined;
                default:
                    plog('no handled action=', command);
                    return respond(null);
            }
        }

        private queue(): PlayableTrack[] {
            const state: any = (musicPlayer as any).state || {};
            const playlist: PlayableTrack[] = Array.isArray(state.playlist) ? state.playlist : [];
            if (playlist.length) return playlist;
            const current = state.currentTrack;
            return current ? [current] : [];
        }

        /** Which entry the player asked for. */
        private pickIndex(command: string, params: any): number {
            const list = this.queue();
            if (!list.length) return -1;
            const current: any = (musicPlayer as any).state?.currentTrack;
            const currentIndex = current
                ? list.findIndex((item) => item.path === current.path)
                : 0;
            switch (command) {
                case 'loadFirstMedia':
                    return 0;
                case 'loadLastMedia':
                    return list.length - 1;
                case 'previous':
                    return Math.max(0, (currentIndex < 0 ? 0 : currentIndex) - 1);
                case 'next':
                    return Math.min(list.length - 1, (currentIndex < 0 ? 0 : currentIndex) + 1);
                case 'random':
                    return Math.floor(Math.random() * list.length);
                case 'loadMedia': {
                    const key = String((params && params.media_id_key) || '');
                    const found = list.findIndex((item) => String(
                        (item as any).songId || (item as any).id || item.path || ''
                    ) === key);
                    return found >= 0 ? found : 0;
                }
                default:
                    return currentIndex < 0 ? 0 : currentIndex;
            }
        }

        private buildAlbum(): any {
            const list = this.queue();
            return {
                album_key: ALBUM_KEY,
                album_title: '网易云音乐',
                album_image_url: String(((musicPlayer as any).state?.currentTrack || {}).cover || ''),
                media_list: list.map((track) => toMedia(track, String((track as any).streamUrl || ''))),
                playInfo: this.newOptions && this.newOptions.playInfo ? this.newOptions.playInfo : {},
                playOptions: this.newOptions && this.newOptions.playOptions
                    ? this.newOptions.playOptions
                    : { playModeType: 0, playType: 0 }
            };
        }

        private async resolveAndRespond(command: string, params: any, callback: any) {
            const list = this.queue();
            const index = this.pickIndex(command, params);
            if (index < 0) {
                if (typeof callback === 'function') callback(null);
                return;
            }
            const track = list[index];
            let url = String((track as any).streamUrl || '');
            if (!url && (track as any).songId) {
                try {
                    const info = await getSongUrlInfo(String((track as any).songId));
                    url = String((info && info.url) || '');
                } catch (error) {
                    plog('url resolve failed', String(error));
                }
            }
            const media = toMedia(track, url);
            plog('respond', command, 'index', index, 'hasUrl', !!url);
            if (typeof callback === 'function') callback(media);
        }
    }

    // The runtime pulls the provider out of `$falcon` by name when the app
    // config lists it; exporting default is what the official bundle does.
    (globalThis as any).__NetEaseMediaPlayerListProvider = NetEaseMediaPlayerList;
})();

export default (globalThis as any).__NetEaseMediaPlayerListProvider;
