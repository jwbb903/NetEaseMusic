/**
 * `systemProvider` — the Provider the pen's system media service instantiates
 * when our app hands it a queue via `playAlbum`.
 *
 * This runs in its own JS context: it must not touch page state or closures.
 * The queue arrives through the private `backgroundQueue` field we pack into
 * `playInfo` (the reference implementation's technique), so nothing global is
 * shared between the two contexts.
 *
 * Protocol essentials (all from the SPlayer Pen reference, verified field by
 * field against it — these are not stylistic choices):
 *
 *   - every reply is `callback([status, payload])`, status 0 = ok;
 *     status 1/2 = before-first/after-last, 3 = identity mismatch, 8 = error;
 *   - `getProviderType` → `'mediaplayer_list'`;
 *   - `entryAlbum` receives `play_album_unique_id` + `backgroundQueue`;
 *   - `getCurrentAlbum` → `{albumInfo: JSON.stringify(...)}`, and the card's
 *     second line is `albumInfo.appName`, which we set to the current lyric;
 *   - `notifyCurrentAlbum` re-broadcasts `appName` to the card (>= 800 ms apart).
 */
import {
    APPID,
    SERVICE,
    MEDIA_SOURCE,
    mediaFor,
    parseMediaKey
} from '../utils/systemMediaContract';
// Static imports: the bundler has no `require`, and the Provider needs its own
// copy of the URL resolver because it runs in a separate JS context.
import { getSongUrlInfo } from '../utils/musicApi';

declare const $falcon: any;

function object(value: any): any {
    return typeof value === 'string' ? JSON.parse(value) : (value || {});
}

function plog(...args: any[]) {
    try {
        console.warn('[PROV]', ...args);
    } catch (error) {
        /* ignore */
    }
}

const Base: any = ServiceProvider;

class NeteaseSystemProvider extends Base {
    private items: any[] = [];

    private album = '';

    private index = 0;

    private revision = 0;

    private first: any = null;

    /** Current lyric line shown under the song title on the card. */
    private caption = '';

    private captionTimer: any = null;

    private lines: any[] = [];

    private lineKey = '';

    onCreate(options?: any) {
        if (super.onCreate) super.onCreate(options || {});
        plog('onCreate');
        this.connect(SERVICE);
    }

    onConnected(options?: any) {
        if (super.onConnected) super.onConnected(options || {});
        this.sendCommand('providerReady', options || {});
        plog('onConnected -> providerReady');
    }

    onNewOptions(options?: any) {
        if (super.onNewOptions) super.onNewOptions(options || {});
        this.sendCommand('providerReady', options || {});
    }

    onDestroy() {
        this.resetSession();
        if (super.onDestroy) super.onDestroy();
    }

    private resetSession() {
        this.revision += 1;
        this.items = [];
        this.first = null;
        this.album = '';
        this.lines = [];
        this.caption = '';
        this.lineKey = '';
        if (this.captionTimer) {
            clearTimeout(this.captionTimer);
            this.captionTimer = null;
        }
    }

    /** Resolve a playable URL for one queue slot. */
    private async openSession(track: any): Promise<any> {
        if (track && track.mediaUrl) return { mediaUrl: track.mediaUrl, startMs: 0 };
        if (!track || !track.id) throw Error('no url');
        const info = await getSongUrlInfo(String(track.id));
        if (!info || !info.url) throw Error('url resolve failed');
        return { mediaUrl: info.url, startMs: 0 };
    }

    private async load(action: string, data: any): Promise<any> {
        const revision = ++this.revision;
        let at = this.index;
        if (action === 'next') at += 1;
        else if (action === 'previous') at -= 1;
        else if (action === 'loadFirstMedia') at = 0;
        else if (action === 'loadLastMedia') at = this.items.length - 1;
        else {
            const wanted = parseMediaKey(data.media_id_key);
            if (!wanted || wanted.albumKey !== this.album) return { status: 3 };
            at = wanted.position;
            const slot = this.items[at];
            if (!slot || slot.source !== wanted.source || String(slot.id) !== wanted.id) {
                return { status: 3 };
            }
        }
        if (at < 0 || at >= this.items.length) return { status: at < 0 ? 1 : 2 };
        const track = this.items[at];
        const first = this.first;
        this.first = null;
        let timer: any;
        try {
            const limit = new Promise((_resolve, reject) => {
                timer = setTimeout(() => reject(Error('media prepare timeout')), 8000);
            });
            const session = await Promise.race([
                first && first.index === at ? first.session : this.openSession(track),
                limit
            ]);
            if (revision !== this.revision) return { status: 8 };
            const media = mediaFor(track, this.album, at, session);
            this.index = at;
            this.selectLyrics(track, media.media_history_pos);
            plog('loadMedia at', at, String(track.title || ''));
            return { status: 0, mediaInfo: JSON.stringify(media) };
        } finally {
            clearTimeout(timer);
        }
    }

    /** Lyrics for the card's second line: `{lines:[{timeMs,endMs,text}]}`. */
    private async selectLyrics(track: any, startMs: number) {
        this.lines = [];
        this.caption = '';
        this.lineKey = '';
        if (!track || !track.lyricText) return;
        // Minimal LRC reader on purpose: pulling the player's parser in here
        // would drag the whole player module into the Provider chunk.
        const stamp = /^\[(\d+):(\d+)(?:[.:](\d+))?\]/;
        const text = String(track.lyricText);
        const lines: any[] = [];
        text.split('\n').forEach((raw: string) => {
            const match = stamp.exec(raw.trim());
            if (!match) return;
            const minutes = Number(match[1]) || 0;
            const seconds = Number(match[2]) || 0;
            const fraction = Number(match[3] || 0) / (String(match[3] || '').length === 3 ? 1 : 100);
            const body = raw.trim().replace(stamp, '').trim();
            if (!body) return;
            lines.push({ timeMs: minutes * 60000 + seconds * 1000 + fraction, endMs: 0, text: body });
        });
        lines.sort((a, b) => a.timeMs - b.timeMs);
        this.lines = lines;
        this.updateCaption(Number(startMs) || 0);
    }

    private updateCaption(positionMs: number) {
        if (!this.lines.length) return;
        let current = '';
        for (let i = 0; i < this.lines.length; i++) {
            if (this.lines[i].timeMs <= positionMs) current = this.lines[i].text;
            else break;
        }
        if (current === this.lineKey) return;
        this.lineKey = current;
        this.caption = current;
        if (this.captionTimer) return;
        this.captionTimer = setTimeout(() => {
            this.captionTimer = null;
            this.sendCommand('notifyCurrentAlbum', {});
        }, 800);
    }

    onCommand(action: string, params: any, callback: any) {
        const reply = (value: any) => {
            if (callback) callback([0, value]);
        };
        let data: any;
        try {
            data = object(params);
        } catch (error) {
            reply({ status: 8 });
            return;
        }
        switch (action) {
            case 'getProviderType':
                reply('mediaplayer_list');
                break;
            case 'entryAlbum': {
                this.resetSession();
                const queue = data.backgroundQueue;
                if (!Array.isArray(queue && queue.items) || !queue.items.length
                    || queue.items.length > 400
                    || !Number.isInteger(queue.index)
                    || queue.index < 0 || queue.index >= queue.items.length) {
                    reply({ status: 8 });
                    break;
                }
                this.album = data.play_album_unique_id;
                this.items = queue.items;
                this.index = queue.index;
                this.first = { index: queue.index, session: queue.firstSession };
                plog('entryAlbum items', this.items.length, 'index', this.index);
                reply({});
                break;
            }
            case 'getCurrentAlbum':
                reply({
                    albumInfo: JSON.stringify({
                        album_source: MEDIA_SOURCE,
                        album_key: this.album,
                        album_title: '网易云音乐',
                        appId: APPID,
                        // The card's second line. Lyric when we have one.
                        appName: this.caption
                    })
                });
                break;
            case 'getCurrentMediaCount':
                reply({
                    mediaCount: this.items.length,
                    currentIndex: this.index,
                    totalCount: this.items.length
                });
                break;
            case 'loadMedia':
            case 'loadFirstMedia':
            case 'loadLastMedia':
            case 'next':
            case 'previous':
                this.load(action, data).then(reply, (error: any) => {
                    plog('load failed', action, String(error));
                    reply({ status: 8, mediaInfo: '' });
                });
                break;
            case 'notifyMediaPlayAction': {
                // action 1/10 = start or progress, 3 = pause, 2/4 = clear.
                const info = data.actionInfo ? object(data.actionInfo) : data;
                const code = Number(info.action);
                if (code === 1 || code === 10) {
                    if (!this.lines.length && this.items[this.index]) {
                        this.selectLyrics(this.items[this.index], 0);
                    }
                    this.updateCaption(Number(info.pos) || 0);
                } else if (code === 3) {
                    if (this.captionTimer) {
                        clearTimeout(this.captionTimer);
                        this.captionTimer = null;
                    }
                } else if (code === 2 || code === 4) {
                    this.lines = [];
                    this.caption = '';
                    this.lineKey = '';
                }
                reply({});
                break;
            }
            case 'clearMediaList':
            case 'resetCurrentMediaList':
                this.resetSession();
                reply({});
                break;
            case 'getFavoriteState':
                reply({ favoriteState: false });
                break;
            default:
                plog('no handled action=', action);
                reply({ status: 7, mediaInfo: '' });
        }
    }
}

(globalThis as any).__NeteaseSystemProvider = NeteaseSystemProvider;

export default (globalThis as any).__NeteaseSystemProvider;
