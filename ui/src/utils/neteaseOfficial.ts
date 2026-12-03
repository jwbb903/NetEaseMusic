/**
 * neteaseOfficial.ts — compatibility router: api-enhanced REST paths → official eapi.
 *
 * `musicApi.ts` was recovered against an api-enhanced gateway and calls ~30 REST
 * paths such as `/cloudsearch`, `/song/detail`, `/lyric/new`. Rather than rewrite
 * 1300 lines of response parsing, every path is translated here to the official
 * `eapi` uri + payload, and the official response is normalised back into the
 * shape the existing parsing code already expects.
 *
 * Mapping (all live-verified against interfacepc.music.163.com):
 *
 *   /search                → /api/search/get
 *   /cloudsearch           → /api/cloudsearch/pc
 *   /song/detail           → /api/v3/song/detail            (c = [{id}])
 *   /lyric/new             → /api/song/lyric/v1             (yrc = 逐字歌词)
 *   /lyric                 → /api/song/lyric
 *   /song/url/v1           → /api/song/enhance/player/url/v1
 *   /playlist/detail       → /api/v6/playlist/detail        (n=1000 → all tracks)
 *   /playlist/track/all    → /api/v6/playlist/detail + /api/v3/song/detail
 *   /artists               → /api/v1/artist/{id}
 *   /artist/songs          → /api/v1/artist/songs
 *   /comment/music         → /api/v1/resource/comments/R_SO_4_{id}
 *   /comment/floor         → /api/resource/comment/floor/get
 *   /comment/info/list     → derived from the comment thread total
 *   /personalized          → /api/personalized/playlist
 *   /personalized/newsong  → /api/personalized/newsong
 *   /recommend/resource    → /api/v1/discovery/recommend/resource (falls back)
 *   /recommend/songs       → /api/v3/discovery/recommend/songs
 *   /personal_fm           → /api/v1/radio/get
 *   /login/status          → /api/w/nuser/account/get
 *   /logout                → /api/logout
 *   /user/playlist         → /api/user/playlist
 *   /user/detail           → /api/v1/user/detail/{uid}
 *   /likelist              → /api/song/like/get
 *   /song/like             → /api/song/like
 *   /song/like/check       → /api/song/like/check
 *   /login/qr/key          → /api/login/qrcode/unikey
 *   /login/qr/check        → /api/login/qrcode/client/login
 */

import { eapiRequest, legacyRequest, readCookieValue, takeResponseCookie } from './neteaseEapi';

/** The play log (scrobble) is served by a different cluster from the interface
 *  API. Taken from the official client's `clDomian` setting. */
const CLIENTLOG_DOMAIN = 'https://clientlog.music.163.com';

export interface OfficialRequestOptions {
    method?: 'GET' | 'POST';
    params?: Record<string, any>;
    body?: Record<string, any>;
    timeout?: number;
}

function toIdList(value: any): string[] {
    if (value === undefined || value === null || value === '') return [];
    if (Array.isArray(value)) return value.map((item) => String(item)).filter(Boolean);
    const text = String(value).trim();
    if (text.startsWith('[')) {
        try {
            const parsed = JSON.parse(text);
            if (Array.isArray(parsed)) {
                return parsed
                    .map((item) => String(item && typeof item === 'object' ? item.id : item))
                    .filter(Boolean);
            }
        } catch (_) { /* fall through to the split below */ }
    }
    return text.split(',').map((item) => item.trim()).filter(Boolean);
}

function num(value: any, fallback: number): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Dispatch one api-enhanced-style call through the official eapi gateway.
 * Returns the parsed JSON in api-enhanced's shape, or null.
 */
export async function officialRequest(
    path: string,
    options: OfficialRequestOptions,
    cookie: string
): Promise<any> {
    const params: Record<string, any> = { ...(options.params || {}), ...(options.body || {}) };
    const timeout = options.timeout || 15;
    const call = (uri: string, data: Record<string, any> = {}, extra: any = {}) =>
        eapiRequest(uri, data, { cookie, timeout, ...extra });

    switch (path) {
        // ---------------------------------------------------------------- search
        case '/search':
            return call('/api/search/get', {
                s: params.keywords || params.s || '',
                type: num(params.type, 1),
                limit: num(params.limit, 30),
                offset: num(params.offset, 0),
                total: true
            });
        case '/cloudsearch':
            return call('/api/cloudsearch/pc', {
                s: params.keywords || params.s || '',
                type: num(params.type, 1),
                limit: num(params.limit, 30),
                offset: num(params.offset, 0),
                total: true
            });

        // ----------------------------------------------------------------- songs
        case '/song/detail': {
            const ids = toIdList(params.ids);
            if (!ids.length) return null;
            return call('/api/v3/song/detail', {
                c: JSON.stringify(ids.map((id) => ({ id: Number(id) || id })))
            });
        }
        case '/song/url/v1': {
            const ids = toIdList(params.id);
            if (!ids.length) return null;
            return call('/api/song/enhance/player/url/v1', {
                ids: JSON.stringify(ids.map((id) => Number(id) || id)),
                level: params.level || 'standard',
                encodeType: 'flac'
            });
        }
        case '/song/url/match':
            // api-enhanced-only convenience route; the official gateway has no
            // equivalent. Callers fall back to `/song/url/v1`.
            return null;

        // ---------------------------------------------------------------- lyrics
        case '/lyric/new':
            return call('/api/song/lyric/v1', {
                id: Number(params.id) || params.id,
                cp: false,
                tv: 0,
                lv: 0,
                rv: 0,
                kv: 0,
                yv: 0,
                ytv: 0,
                yrv: 0
            });
        case '/lyric':
            return call('/api/song/lyric', {
                id: Number(params.id) || params.id,
                lv: -1,
                kv: -1,
                tv: -1
            });

        // ------------------------------------------------------------- playlists
        case '/playlist/detail':
            return call('/api/v6/playlist/detail', {
                id: Number(params.id) || params.id,
                n: 1000,
                s: 8
            });
        case '/playlist/track/all': {
            const id = Number(params.id) || params.id;
            const limit = Math.max(1, num(params.limit, 1000));
            const offset = Math.max(0, num(params.offset, 0));
            // Step 1: the full id list (the official gateway still returns every
            // trackId for n=1000, verified with 200-track playlists).
            const detail = await call('/api/v6/playlist/detail', { id, n: 1000, s: 8 });
            const trackIds = detail?.playlist?.trackIds;
            if (!Array.isArray(trackIds) || !trackIds.length) {
                const inlineTracks = Array.isArray(detail?.playlist?.tracks) ? detail.playlist.tracks : [];
                return {
                    songs: inlineTracks.slice(offset, offset + limit),
                    total: Number(detail?.playlist?.trackCount || inlineTracks.length)
                };
            }
            const total = trackIds.length;
            const slice = trackIds.slice(offset, offset + limit);
            if (!slice.length) return { songs: [], total };
            // Step 2: hydrate the slice (the id list carries no names/covers).
            const hydrated = await call('/api/v3/song/detail', {
                c: JSON.stringify(slice.map((item: any) => ({ id: item.id })))
            });
            return { songs: Array.isArray(hydrated?.songs) ? hydrated.songs : [], total };
        }

        // --------------------------------------------------------------- artists
        case '/artists':
            return call(`/api/v1/artist/${Number(params.id) || params.id}`, {});
        case '/artist/songs':
            return call('/api/v1/artist/songs', {
                id: Number(params.id) || params.id,
                offset: num(params.offset, 0),
                limit: num(params.limit, 50),
                order: params.order || 'hot'
            });

        // --------------------------------------------------------------- cloud
        // NetEase cloud disk (音乐云盘). `simpleSong` carries a normal `songId`, so
        // the regular lyric / play-url endpoints work with it — only the listing
        // is cloud-specific. `songId == 0` entries are files NetEase could not
        // match; they are still playable through `/cloud/song/url` but have no
        // lyrics or metadata, and the page says so.
        case '/cloud/list':
            return call('/api/v1/cloud/get', {
                limit: Math.max(1, Math.min(500, num(params.limit, 100))),
                offset: num(params.offset, 0)
            });
        case '/cloud/song/url':
            return call('/api/song/enhance/player/url/v1', {
                ids: `[${String(params.id || '')}]`,
                br: num(params.br, 320000),
                encodeType: 'aac'
            });
        case '/cloud/delete':
            return call('/api/cloud/del', { songIds: `[${String(params.id || '')}]` });

        // ---------------------------------------------------------------- albums
        case '/album':
            // One call returns both the album metadata and its track list.
            return call(`/api/v1/album/${Number(params.id) || params.id}`, {});
        case '/search/album':
            // `type: 10` is the album bucket of the combined cloud search; the
            // dedicated `/search/album` route rejects the eapi signature.
            return call('/api/cloudsearch/pc', {
                s: params.keyword || params.s || '',
                type: 10,
                offset: num(params.offset, 0),
                limit: num(params.limit, 20),
                total: true
            });

        // -------------------------------------------------------------- comments
        case '/comment/music': {
            const id = Number(params.id) || params.id;
            const rid = `R_SO_4_${id}`;
            return call(`/api/v1/resource/comments/${rid}`, {
                rid,
                offset: num(params.offset, 0),
                limit: num(params.limit, 20),
                total: params.total !== false
            });
        }
        case '/comment/floor': {
            const id = Number(params.id) || params.id;
            return call('/api/resource/comment/floor/get', {
                threadId: `R_SO_4_${id}`,
                parentCommentId: String(params.parentCommentId || params.commentId || ''),
                time: num(params.time, -1),
                limit: num(params.limit, 20)
            });
        }
        case '/comment/like': {
            const threadId = params.threadId || `R_SO_4_${Number(params.id) || params.id}`;
            return call(`/api/v1/comment/${threadId}/like`, {
                threadId,
                commentId: String(params.commentId || ''),
                csrf_token: readCookieValue(cookie, '__csrf')
            });
        }
        case '/comment/info/list': {
            // No official bulk "comment info" route; derive the counts from the
            // thread header so the detail page still shows a comment total.
            const ids = toIdList(params.ids);
            if (!ids.length) return { data: [] };
            const threads = await Promise.all(
                ids.map((id) => call(`/api/v1/resource/comments/R_SO_4_${id}`, {
                    rid: `R_SO_4_${id}`,
                    offset: 0,
                    limit: 1,
                    total: true
                }))
            );
            return {
                data: threads.map((thread: any) => ({
                    commentCount: Number(thread?.total || 0),
                    shareCount: Number(thread?.shareCount || 0),
                    likedCount: Number(thread?.likedCount || 0)
                }))
            };
        }

        // ------------------------------------------------------------ discovery
        // Real-time hot search keywords, used as tappable chips on the empty
        // search page so a search needs no keyboard.
        case '/search/hot':
            return call('/api/search/hot', { type: 1111 });
        case '/personalized':
            return call('/api/personalized/playlist', {
                limit: num(params.limit, 10),
                // Paging: the 推荐歌单 feed scrolls forever, so the offset has to
                // survive this hop (it used to be dropped, which is why every
                // page returned the same first block).
                offset: num(params.offset, 0),
                total: true,
                n: 1000
            });
        // 歌单广场. Unlike `/personalized` (a fixed pool of ~40 that wraps
        // around), this honours `offset` across 500 entries, which is what an
        // infinite 推荐歌单 feed needs.
        case '/playlist/list':
            return call('/api/playlist/list', {
                cat: params.cat || '全部',
                order: params.order || 'hot',
                offset: num(params.offset, 0),
                limit: num(params.limit, 20),
                total: true
            });
        case '/personalized/newsong':
            return call('/api/personalized/newsong', {
                limit: num(params.limit, 10),
                areaId: 0,
                type: 'recommend'
            });
        case '/recommend/resource': {
            const result = await call('/api/v1/discovery/recommend/resource', {});
            if (result && result.code === 200) return result;
            // Requires a logged-in session; degrade to the public 推荐歌单 so the
            // home page never comes back empty.
            const fallback = await call('/api/personalized/playlist', { limit: 10, total: true, n: 1000 });
            return { code: 200, recommend: Array.isArray(fallback?.result) ? fallback.result : [] };
        }
        case '/recommend/songs':
            return call('/api/v3/discovery/recommend/songs', {});
        case '/personal_fm':
            return call('/api/v1/radio/get', {});

        // ----------------------------------------------------------------- user
        case '/login/status': {
            const result = await call('/api/w/nuser/account/get', {});
            if (!result) return null;
            return {
                ...result,
                data: {
                    code: Number(result.code || 0),
                    account: result.account || null,
                    profile: result.profile || null
                }
            };
        }
        case '/logout':
            return call('/api/logout', {});
        case '/user/playlist':
            return call('/api/user/playlist', {
                uid: String(params.uid || ''),
                limit: num(params.limit, 30),
                offset: num(params.offset, 0)
            });
        case '/user/detail':
            return call(`/api/v1/user/detail/${String(params.uid || '')}`, {});
        case '/likelist':
            return call('/api/song/like/get', { uid: String(params.uid || '') });

        // ----------------------------------------------------------------- likes
        case '/song/like':
            return call('/api/song/like', {
                trackId: Number(params.id || params.trackId) || params.id,
                like: params.like !== false && params.like !== 'false',
                userid: String(params.uid || '')
            });
        case '/song/like/check': {
            const result = await call('/api/song/like/check', { trackIds: params.ids });
            if (result && result.code === 200) return result;
            // 301 = not logged in; report "not liked" instead of throwing.
            return { code: 200, ids: [] };
        }

        // ------------------------------------------- writes (1.0.92, playlist/comment management)
        // [NetEaseMusic] Write endpoints behind the same eapi identity as reads
        // (os=pc; appver=2.9.7 cookie). Success contract: code 200 (subscribe
        // returns 200 with no body; manipulate returns bodyCode 200).
        case '/comment/add':
            // Song comments live on thread R_SO_4_<songId> (same thread the
            // floor reader resolves). t=1 = add, t=2 = reply (needs
            // parentCommentId), matching the official client contract.
            return call('/api/comment', {
                threadId: String(params.threadId || `R_SO_4_${params.id || ''}`),
                content: String(params.content || ''),
                t: params.parentCommentId ? 2 : 1,
                ...(params.parentCommentId ? { parentCommentId: String(params.parentCommentId) } : {})
            });
        case '/playlist/create':
            return call('/api/playlist/create', { name: String(params.name || '') });
        case '/playlist/rename':
            return call('/api/playlist/name/update', {
                id: Number(params.id) || params.id,
                name: String(params.name || '')
            });
        case '/playlist/delete':
            return call('/api/playlist/delete', { id: Number(params.id) || params.id });
        case '/playlist/subscribe':
            // t=1 collect, t=2 cancel (matches official client semantics).
            return call('/api/playlist/subscribe', {
                id: Number(params.id) || params.id,
                t: Number(params.t) === 2 ? 2 : 1
            });
        case '/playlist/manipulate': {
            const trackIds = Array.isArray(params.trackIds)
                ? (params.trackIds as Array<string | number>).map((t) => String(t))
                : String(params.trackIds || '').split(',').filter(Boolean);
            if (!trackIds.length) return { code: 400, message: 'no tracks' };
            // [FIXED 1.0.101] The official client sends trackIds as a
            // bracketed string ("[123,456]") — api-enhanced builds it as
            // `[${query.trackIds}]` for the same endpoint. A bare
            // comma-joined string ("123,456") gets a fast 502/400 back from
            // the gateway and the track never lands in the playlist (the
            // 13:52:51 device log showed 142 ms round trips with no error
            // surfaced — silent failure). Log the response code too: the
            // write path had zero observable evidence before.
            const result = await call('/api/playlist/manipulate/tracks', {
                op: params.op === 'del' ? 'del' : 'add',
                pid: Number(params.pid) || params.pid,
                trackIds: `[${trackIds.join(',')}]`
            });
            console.warn('[neteaseOfficial] manipulate:', params.op, params.pid,
                trackIds.join(','), '->', JSON.stringify(result || {}).slice(0, 200));
            return result;
        }

        // ------------------------------------------------------------ qr login
        case '/login/qr/key': {
            // [NetEaseMusic] Legacy endpoint on purpose: the eapi gateway answers
            // `code:400 参数错误` for `/eapi/login/qrcode/unikey` (verified with
            // type 1/3 and pc/android/desktop cookies), while the plain endpoint
            // hands out a `unikey` right away.
            const result = await legacyRequest('/api/login/qrcode/unikey', { type: 1 }, { cookie });
            const unikey = result && (result.unikey || result.data?.unikey);
            if (!unikey) return null;
            return { code: 200, data: { code: 200, unikey: String(unikey) } };
        }
        case '/login/qr/create':
            // The QR *image* is rendered locally by utils/qrCode.ts; this keeps the
            // api-enhanced response contract (data.qrurl / data.qrimg).
            return {
                code: 200,
                data: {
                    code: 200,
                    qrurl: `https://music.163.com/login?codekey=${String(params.key || '')}`
                }
            };
        case '/login/qr/check': {
            const result = await legacyRequest(
                '/api/login/qrcode/client/login',
                { key: String(params.key || ''), type: 1 },
                { cookie }
            );
            // The 803 confirmation returns MUSIC_U as a `Set-Cookie` header; the
            // transport stashes it for exactly this branch.
            const freshCookie = takeResponseCookie();
            if (!result) return null;
            const code = Number(result.code || 0);
            if (code === 803) {
                return {
                    code: 803,
                    message: '登录成功',
                    cookie: freshCookie || String(result.cookie || '')
                };
            }
            return { code, message: result.message || '' };
        }
        case '/register/anonimous':
            // Guest tokens are not required for eapi: anonymous calls work without
            // MUSIC_U. Keep the contract so loginAnonymously() stays a no-op.
            return { code: 200, cookie: '' };

        // -------------------------------------------------------------- scrobble
        // The official client does NOT post to a single "playrecord" endpoint.
        // It writes two `feedback/weblog` records, and they feed two different
        // features: `startplay` is what puts the song into 「最近播放」 (the
        // listening history), `play` is what bumps the 「听歌排行」 play count.
        // Posting only the second one — which is what this route used to do —
        // incremented the count but the history never filled, which is the
        // "历史不同步" bug. Both go to the clientlog cluster, not interfacepc.
        case '/scrobble':
        case '/scrobble/v1': {
            const id = String(params.id || '');
            const sourceId = String(params.sourceid || params.sourceId || '');
            const time = num(params.time, 0);
            if (!id) {
                return { code: 400, msg: '缺少歌曲 id' };
            }
            const weblog = (uri: string, action: string, json: Record<string, any>) =>
                call(uri, { logs: JSON.stringify([{ action, json }]) }, { domain: CLIENTLOG_DOMAIN, timeout: 10 });
            const startplay = await weblog('/api/feedback/weblog', 'startplay', {
                id, type: 'song', mainsite: '1', mainsiteWeb: '1', content: `id=${sourceId}`
            });
            let play: any = null;
            // The `play` record needs a real duration; skip it for a zero-length
            // scrobble rather than sending a nonsense time.
            if (time > 0) {
                play = await weblog('/api/feedback/weblog', 'play', {
                    download: 0, end: 'playend', id, sourceId, time, type: 'song', wifi: 0,
                    source: 'list', mainsite: '1', mainsiteWeb: '1', content: `id=${sourceId}`
                });
            }
            return { code: 200, data: 'success', details: { startplay, play } };
        }

        // ------------------------------------------------- listening history
        // 「最近播放」: time-ordered history, the list the official app shows under
        // that name. The live app calls `/api/record/recent/song` (payload
        // `{limit}`), whose response is `{ code, data: { total, list: [ { playTime,
        // resource, data: <song> } ] } }`. The previous mapping used the obsolete
        // `/api/play-record/song/list`, which the gateway no longer serves for
        // this shape — that is why the page always said 读取最近播放失败.
        // (`/api/v1/play/record` is a different feature — play counts ranked, for
        // the profile page.)
        case '/record/recent/song':
            return call('/api/record/recent/song', {
                limit: Math.max(1, Math.min(300, num(params.limit, 100)))
            }, { timeout: 20 });

        // [FIX 2.0.3] Ranked all-time play record — getRecentSongs' fallback
        // when /api/record/recent/song comes back empty. `type: 0` = 所有时间
        // (`1` = 周榜); rows are `{ playCount, score, song }`, no timestamps.
        case '/play/record':
            return call('/api/v1/play/record', {
                uid: String(params.uid || ''),
                type: num(params.type, 0)
            }, { timeout: 20 });
    }

    console.log('[neteaseOfficial] unmapped path:', path);
    return null;
}
