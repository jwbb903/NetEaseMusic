/**
 * System media card integration — shared contract.
 *
 * Adapted from the SPlayer Pen reference (AGPL-3.0): `feature/system-media-contract.js`.
 * The field names, the `[status, payload]` reply shape and the identity scheme
 * are protocol, not preference — the system media service compares
 * `media_source` and the parsed `albumKey` before it lets us control playback.
 */

export const APPID = '8001749691786668';
export const SERVICE = 'falcon://8001650599023931/mediaPlayerService';
export const MEDIA_SOURCE = 'nemusic';
export const PROVIDER = 'falcon://' + APPID + '/systemProvider';

const escape = (text: any) => encodeURIComponent(String(text)).replace(/~/g, '%7E');

/** `sp1~<albumKey>~<source>~<id>~<position>` — identity of one queue slot.
 *  [2.1.42] Prefix is `sp1` as the POSC contract requires
 *  (docs/posc/practice/system-media/index.md); it used to be `nm1`, which a
 *  firmware that validates the format would reject outright. */
export function mediaKey(track: any, albumKey: string, position: number): string {
    return ['sp1', escape(albumKey), escape(track.source || 'nemusic'), escape(track.id), position].join('~');
}

export function parseMediaKey(raw: any): { albumKey: string; source: string; id: string; position: number } | null {
    const parts = String(raw || '').split('~');
    if (parts.length !== 5 || parts[0] !== 'sp1' || !/^\d+$/.test(parts[4])) return null;
    try {
        return {
            albumKey: decodeURIComponent(parts[1]),
            source: decodeURIComponent(parts[2]),
            id: decodeURIComponent(parts[3]),
            position: Number(parts[4])
        };
    } catch (error) {
        return null;
    }
}

/** Media descriptor. `media_duration` is MILLISECONDS here, unlike the
 *  `media_duration` in seconds that the USB import path uses. */
export function mediaFor(track: any, albumKey: string, position: number, session: any): any {
    if (!session || !session.mediaUrl) throw Error('音频地址未就绪');
    return {
        media_source: MEDIA_SOURCE,
        media_id_key: mediaKey(track, albumKey, position),
        media_title: track.title,
        media_artist: track.artist || '',
        media_url: session.mediaUrl,
        media_file: '',
        media_lrc_file: '',
        media_duration: Number(track.durationMs) || 0,
        media_history_pos: Number(session.startMs) || 0
    };
}

/** The service hands media back wrapped in strings/`mediaInfo` up to 4 deep. */
export function readMedia(value: any): any {
    let item = value;
    for (let i = 0; i < 4 && item; i++) {
        if (typeof item === 'string') {
            try {
                item = JSON.parse(item);
            } catch (error) {
                return null;
            }
        } else if (item.media_source !== undefined) {
            return item;
        } else {
            item = item.mediaInfo || item.media_info || item.currentMedia;
        }
    }
    return null;
}

/** Every service call answers `[status, payload]`; status 0 means success. */
export function call(proxy: any, method: string, params: any = {}): Promise<any> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error(method + ' timeout')), 3500);
        try {
            proxy.sendCommand(method, params, (...args: any[]) => {
                clearTimeout(timer);
                const pair = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
                if (pair.length > 1 && Number(pair[0]) !== 0) {
                    reject(Error(method + ' failed'));
                    return;
                }
                resolve(pair.length === 1 ? pair[0] : pair[1]);
            });
        } catch (error) {
            clearTimeout(timer);
            reject(error);
        }
    });
}
