import sixi from 'sixi';
import * as db from './db';

// [RECOVERED] exact bytecode default; used when no setting is persisted.
// [FIXED] v1.6.56 shipped a DEAD NetEase API endpoint here:
//   original bytecode atom = 'http://103.236.75.12:10103/'  (a bare IP, no DNS)
// That host is unreachable (curl -> 000 / connection refused), which took out
// every NetEase feature at once: search, song detail, lyrics and artist pages.
//
// Do NOT point this at a public mirror. Measured from the LAN this app is used
// on, against the same endpoints this module calls:
//   http://172.16.0.44:45678   (local NeteaseCloudMusicApi Enhanced)
//        /search 0.43s | /song/detail 0.11s | /lyric/new 0.15s | /artist/detail 0.27s
//   https://wy.sixi.cc
//        /lyric/new 5.83s | /song/detail 14.25s  (12.58s just to open the TCP connection)
// A 14s endpoint blows past the 20s request timeout as soon as two calls queue,
// which is exactly the 'Timeout after 20006ms' seen in the device log. The local
// service binds 0.0.0.0, so the device reaches it over the LAN.
// Users can still override this at runtime in 功能设置 -> 网易云 API 地址.
export const DEFAULT_NETEASE_API_BASE = 'http://172.16.0.44:45678/';
const MUSIC_CONFIG_KEY = 'music_config';

interface MusicConfig {
    neteaseApiBase: string;
}

// [RECOVERED] This manager is internal: the artifact imports only `sixi` and `db`.
class MusicConfigManager {
    private config: MusicConfig | null = null;
    private listeners: ((config: MusicConfig) => void)[] = [];

    async load(): Promise<MusicConfig> {
        if (this.config) return this.config;
        const saved = await db.get<MusicConfig>(MUSIC_CONFIG_KEY);
        this.config = saved
            ? { ...saved, neteaseApiBase: saved.neteaseApiBase || DEFAULT_NETEASE_API_BASE }
            : { neteaseApiBase: DEFAULT_NETEASE_API_BASE };
        return this.config;
    }

    async save(config: Partial<MusicConfig>): Promise<boolean> {
        if (!this.config) await this.load();
        this.config = { ...this.config!, ...config };
        const success = await db.set(MUSIC_CONFIG_KEY, this.config);
        if (success) this._notifyListeners();
        return success;
    }

    get(): MusicConfig {
        return this.config || { neteaseApiBase: DEFAULT_NETEASE_API_BASE };
    }

    onConfigChange(callback: (config: MusicConfig) => void): () => void {
        this.listeners.push(callback);
        return () => {
            const index = this.listeners.indexOf(callback);
            if (index !== -1) this.listeners.splice(index, 1);
        };
    }

    private _notifyListeners(): void {
        if (this.config) this.listeners.forEach((callback) => callback(this.config!));
    }
}

const musicConfig = new MusicConfigManager();
const NETEASE_LIKE_CACHE_TTL = 5 * 60 * 1000;
const neteaseLikeCache = new Map<string, { liked: boolean; at: number }>();
let neteaseLikeVersion = 0;

const NETEASE_SESSION_KEY = 'netease_session';

export interface SongArtist {
    id: string;
    name: string;
    /** Filled when the payload already carries the artist picture. */
    picUrl?: string;
}

export interface Song {
    mid: string;
    name: string;
    singer: string;
    album: string;
    /** Album id, so the album name on the detail page can open that album. */
    albumId?: string;
    albumImg: string;
    duration: number;
    fee?: number;
    subtitle?: string;
    artistIds?: string[];
    /** [NetEaseMusic] id+name pairs, so a song with several artists can render
     *  one clickable entry per artist instead of a single joined label. */
    artists?: SongArtist[];
    artistPicUrl?: string;
    source?: 'netease';
    sourceId?: string;
    sourceType?: string;
}

export interface AlbumSummary {
    id: string;
    name: string;
    picUrl: string;
    songCount: number;
    publishTime: number;
    artistId: string;
    artistName: string;
    description: string;
}

export interface SongUrlInfo {
    url: string;
    quality: string;
    size: string;
    /** Raw payload size in bytes; `size` is the formatted label. */
    sizeBytes?: number;
    format: string;
    songName: string;
    singerName: string;
    fallbackUrls: string[];
    // [RECOVERY] neteaseSongDetail's bytecode reads `usedFallback` off the object
    // returned by the song-url resolver (`get_loc1 s; get_field usedFallback`),
    // so the resolver's contract carries it. Optional so callers that build the
    // object without a fallback stay assignable.
    usedFallback?: boolean;
    /** Official play-record key from the song-url response; what `/scrobble`
     *  needs. Empty when the backend omits it. */
    sourceId?: string;
    /** Absolute ms timestamp when the URL stops being accepted, if known. */
    expiresAt?: number;
}

export interface NeteaseProfile {
    userId: number;
    nickname: string;
    avatarUrl: string;
    vipType?: number;
}

export interface NeteaseSession {
    cookie: string;
    profile: NeteaseProfile | null;
    isAnonymous?: boolean;
}

export interface PlaylistSummary {
    id: string;
    name: string;
    coverImgUrl: string;
    playCount: number;
    trackCount: number;
    description?: string;
    creator?: string;
}

export interface PlaylistDetail extends PlaylistSummary {
    tracks: Song[];
}

export interface PlaylistTrackPage {
    tracks: Song[];
    offset: number;
    limit: number;
    total: number;
    hasMore: boolean;
}

export interface PlaylistDetailPage extends PlaylistDetail {
    trackOffset: number;
    trackLimit: number;
    totalTracks: number;
    hasMoreTracks: boolean;
}

export interface UserPlaylistPage {
    playlists: PlaylistSummary[];
    offset: number;
    limit: number;
    nextOffset: number;
    hasMore: boolean;
}

export interface SongComment {
    id: string;
    parentCommentId?: string;
    userId?: string;
    userName: string;
    userAvatar: string;
    content: string;
    likedCount: number;
    liked?: boolean;
    replyCount?: number;
    timeText: string;
}

export interface SongCommentPage {
    comments: SongComment[];
    total: number;
    hasMore: boolean;
}

export interface SongCommentFloorPage {
    ownerComment: SongComment | null;
    comments: SongComment[];
    total: number;
    hasMore: boolean;
    nextTime: number;
}

export interface ArtistSummary {
    id: string;
    name: string;
    picUrl: string;
    albumSize: number;
    musicSize: number;
    alias?: string[];
}

export interface ArtistSongPage {
    artist: ArtistSummary | null;
    songs: Song[];
    total: number;
    offset: number;
    limit: number;
    hasMore: boolean;
}

export interface ArtistDetailPage extends ArtistSongPage {
    hotSongs: Song[];
}

export interface NeteaseUserStatus {
    userId: number;
    nickname: string;
    avatarUrl: string;
    level: number;
    listenSongs: number;
    playlistCount: number;
    likedSongCount: number;
    vipType: number;
    createDays: number;
}

export interface SongDetail extends Song {
    commentCount?: number;
    shareCount?: number;
    likedCount?: number;
    vipLabel?: string;
    maxQuality?: string;
    publishTime?: string;
    alias?: string[];
    liked?: boolean;
}

export interface QrLoginState {
    key: string;
    qrUrl: string;
    qrImage?: string;
    statusCode: number;
    statusText: string;
}

export interface NeteaseHomeData {
    recommendSongs: Song[];
    recommendPlaylists: PlaylistSummary[];
    userPlaylists: PlaylistSummary[];
    isLoggedIn: boolean;
}

// [FIXED] A `QQ_QUALITY_OPTIONS` table used to sit here. It was INVENTED:
// the bytecode defines exactly ONE quality table (disasm `array_from 9`, the 9
// entries below), and the strings '无损FLAC' / '高品质320K' / '标准128K' / '~4MB'
// / '~1MB' appear nowhere in atoms/musicApi-88626c68.txt or the disassembly.
// It was also exported but never imported. Do not re-add it.
export const NETEASE_QUALITY_OPTIONS = [
    { code: 9, name: '超清母带', size: '~200MB', level: 'jymaster' },
    { code: 8, name: '沉浸声', size: '~150MB', level: 'sky' },
    { code: 7, name: '臻品母带', size: '~100MB', level: 'jymaster' },
    { code: 6, name: 'Hi-Res', size: '~50MB', level: 'hires' },
    { code: 5, name: '无损', size: '~30MB', level: 'lossless' },
    { code: 4, name: '极高', size: '~10MB', level: 'exhigh' },
    { code: 3, name: '较高', size: '~8MB', level: 'higher' },
    { code: 2, name: '标准', size: '~5MB', level: 'standard' },
    { code: 1, name: '试听', size: '~3MB', level: 'standard' }
];

const shellInstance = (sixi as any).Shell;
const NETEASE_PLAYLIST_CACHE_PREFIX = 'netease_playlist_first_page_';

async function buildUrl(path: string): Promise<string> {
    if (path.startsWith('http://') || path.startsWith('https://')) {
        return path;
    }
    const config = await musicConfig.load();
    const base = (config.neteaseApiBase || DEFAULT_NETEASE_API_BASE).replace(/\/+$/, '');
    return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

function appendQuery(url: string, params: Record<string, string | number | boolean | undefined>): string {
    const query = Object.entries(params)
        .filter(([, value]) => value !== undefined && value !== null && value !== '')
        .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
        .join('&');
    if (!query) {
        return url;
    }
    return `${url}${url.includes('?') ? '&' : '?'}${query}`;
}

import { officialRequest } from './neteaseOfficial';
import { encodeQr } from './qrCode';
import { qrToDataUri } from './qrPng';

/**
 * [NetEaseMusic] All NetEase traffic now goes straight to the official `eapi`
 * gateway instead of an api-enhanced server. `officialRequest` maps this
 * module's api-enhanced-style paths (`/cloudsearch`, `/lyric/new`, …) onto the
 * official uris and normalises the responses back to the shapes parsed below;
 * the session cookie is handed to the transport (it becomes the `Cookie:`
 * header) rather than being passed as a query parameter.
 */
async function requestJson(
    path: string,
    options: {
        method?: 'GET' | 'POST';
        params?: Record<string, string | number | boolean | undefined>;
        body?: Record<string, string | number | boolean | undefined>;
        timeout?: number;
    } = {}
): Promise<any> {
    const startedAt = Date.now();
    try {
        const session = await getNeteaseSession();
        const cookie = String(session?.cookie || '');
        const result = await officialRequest(path, options as any, cookie);
        const elapsed = Date.now() - startedAt;
        if (elapsed > 2000) {
            console.log('[musicApi] slow request:', path, `${elapsed}ms`);
        }
        return result;
    } catch (error) {
        console.log('[musicApi] requestJson error:', path, `after ${Date.now() - startedAt}ms`, error);
        return null;
    }
}

// [RECOVERED] Applies the artifact's music.126.net thumbnail policy only.
function normalizeImageUrl(value: unknown): string {
    const url = String(value || '');
    if (url && /^https?:\/\//.test(url) && /music\.126\.net/.test(url) && !/[?&]param=\d+y\d+/.test(url)) {
        return `${url}${url.includes('?') ? '&' : '?'}param=400y400`;
    }
    return url;
}

/** [NetEaseMusic] Some endpoints (`/api/v1/artist/songs`, `/api/v1/album/…`)
 *  return `album`/`artist`/`singer` as OBJECTS while others (`/api/v3/song/detail`)
 *  return plain strings. Picking the object straight out of the `||` chain made
 *  the templates print `[object Object]`, so every text field goes through here. */
function textField(value: unknown): string {
    if (typeof value === 'string') return value;
    if (typeof value === 'number') return String(value);
    if (value && typeof value === 'object') {
        const nested = (value as any).name;
        return typeof nested === 'string' ? nested : '';
    }
    return '';
}

/** Same object/string problem as `textField`, for image slots: some payloads
 *  carry `{ url }` / `{ picUrl }` instead of a bare URL string. */
function imageField(value: unknown): string {
    if (typeof value === 'string') return value;
    if (value && typeof value === 'object') {
        const nested = (value as any).url || (value as any).picUrl || (value as any).img1v1Url;
        return typeof nested === 'string' ? nested : '';
    }
    return '';
}

function normalizeSong(item: any): Song {
    const rawArtists = Array.isArray(item?.ar)
        ? item.ar
        : (Array.isArray(item?.artists) ? item.artists : []);
    const artists = rawArtists.map((artist: any) => artist?.name).filter(Boolean);
    const artistIds = rawArtists.map((artist: any) => String(artist?.id || '')).filter(Boolean);
    // [NetEaseMusic] Keep the pairs: `/song/detail` only carries id+name per
    // artist, which is exactly what the per-artist links need.
    const artistPairs: SongArtist[] = rawArtists
        .filter((artist: any) => artist && (artist.id || artist.name))
        .map((artist: any) => ({
            id: String(artist?.id || ''),
            name: String(artist?.name || ''),
            // Present on `/api/v1/artist/songs` (free avatar), absent on song detail.
            picUrl: normalizeImageUrl(imageField(artist?.picUrl) || imageField(artist?.img1v1Url))
        }));
    const singer = textField(item?.singer)
        || textField(item?.artist)
        || artists.join('/')
        || '未知歌手';
    const albumName = textField(item?.album)
        || textField(item?.al?.name)
        || '';
    const albumImg = normalizeImageUrl(imageField(item?.cover) || imageField(item?.albumImg) || imageField(item?.picUrl) || imageField(item?.al?.picUrl) || imageField(item?.album?.picUrl));
    const duration = Math.floor(Number(item?.dt || item?.duration || 0) / 1000);
    return {
        mid: String(item?.id || item?.mid || ''),
        name: item?.name || item?.song || item?.title || '未知歌曲',
        singer,
        album: albumName,
        albumId: String(item?.al?.id || item?.album?.id || item?.albumId || ''),
        albumImg,
        duration,
        fee: Number(item?.fee || item?.privilege?.fee || 0),
        sourceId: String(item?.sourceId || item?.sourceid || item?.al?.id || item?.album?.id || item?.albumId || ''),
        sourceType: item?.sourceType === 'playlist' || item?.sourceType === 'album' ? item.sourceType : 'song',
        subtitle: item?.alia?.[0] || item?.reason || '',
        artistIds,
        artists: artistPairs,
        source: 'netease'
    };
}

function normalizePlaylist(item: any): PlaylistSummary {
    return {
        id: String(item?.id || ''),
        name: item?.name || '未命名歌单',
        coverImgUrl: normalizeImageUrl(item?.coverImgUrl || item?.picUrl || ''),
        playCount: Number(item?.playcount || item?.playCount || 0),
        trackCount: Number(item?.trackCount || 0),
        description: item?.description || item?.copywriter || '',
        creator: item?.creator?.nickname || ''
    };
}

function normalizeAlbum(item: any): AlbumSummary {
    const artist = item?.artist || (Array.isArray(item?.artists) ? item.artists[0] : null) || {};
    return {
        id: String(item?.id || ''),
        name: item?.name || '未命名专辑',
        picUrl: normalizeImageUrl(item?.picUrl || item?.blurPicUrl || ''),
        songCount: Number(item?.size || item?.songCount || 0),
        publishTime: Number(item?.publishTime || 0),
        artistId: String(artist?.id || ''),
        artistName: String(artist?.name || ''),
        description: String(item?.description || item?.briefDesc || '')
    };
}

function normalizeComment(item: any): SongComment {
    const floor = item?.showFloorComment || {};
    return {
        id: String(item?.commentId || item?.commentIdStr || item?.id || ''),
        parentCommentId: item?.parentCommentId ? String(item.parentCommentId) : '',
        userId: item?.user?.userId ? String(item.user.userId) : '',
        userName: item?.user?.nickname || '匿名用户',
        userAvatar: item?.user?.avatarUrl || '',
        content: item?.content || '',
        likedCount: Number(item?.likedCount || 0),
        liked: !!item?.liked,
        replyCount: Number(floor?.replyCount || floor?.commentCount || item?.replyCount || 0),
        timeText: item?.timeStr || normalizeTimestamp(Number(item?.time || 0))
    };
}

function normalizeArtist(item: any): ArtistSummary {
    return {
        id: String(item?.id || ''),
        name: item?.name || '未知歌手',
        picUrl: normalizeImageUrl(item?.picUrl || item?.img1v1Url || ''),
        albumSize: Number(item?.albumSize || 0),
        musicSize: Number(item?.musicSize || item?.songSize || 0),
        alias: Array.isArray(item?.alias) ? item.alias.filter(Boolean) : []
    };
}

function normalizeTimestamp(timestamp: number): string {
    if (!timestamp) {
        return '';
    }
    const date = new Date(timestamp);
    const year = date.getFullYear();
    const month = `${date.getMonth() + 1}`.padStart(2, '0');
    const day = `${date.getDate()}`.padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function getVipLabel(fee: number): string {
    if (fee === 1) {
        return 'VIP';
    }
    if (fee === 8) {
        return '会员可高音质';
    }
    if (fee === 4) {
        return '专辑购买';
    }
    return '免费';
}

function getSongMaxQuality(item: any): string {
    if (item?.hr) return 'Hi-Res';
    if (item?.sq) return '无损';
    if (item?.h) return '高品质';
    if (item?.m) return '标准';
    if (item?.l) return '低品质';
    return '';
}

function parseSongUrl(data: any): SongUrlInfo | null {
    const rawUrl = data?.url || data?.data?.url || data?.data?.[0]?.url || data?.urlData || '';
    if (!rawUrl) {
        return null;
    }
    const size = Number(data?.size || data?.data?.size || data?.data?.[0]?.size || 0);
    const type = String(data?.type || data?.data?.type || data?.data?.[0]?.type || '').toLowerCase();
    const format = type || getExtensionFromUrl(rawUrl);
    // [FIXED] `sourceId` rides on THIS response and nowhere else reliable. It is
    // the key `/scrobble` needs to credit a play to the official listening
    // history; the catalogue endpoints do not carry it, so every play used to be
    // dropped by `reportNeteaseFullDuration` (`!sourceId` guard) and the user's
    // 听歌记录 never synced.
    const sourceId = String(
        data?.sourceId ?? data?.sourceid ?? data?.data?.sourceId ?? data?.data?.sourceid ?? ''
    );
    return {
        url: rawUrl,
        quality: data?.level || data?.quality || data?.br || '',
        size: size > 0 ? formatFileSize(size) : '',
        sizeBytes: size > 0 ? size : 0,
        format,
        songName: data?.song || data?.name || '',
        singerName: data?.singer || data?.artist || '',
        // Expiry in ms, when present; used to refresh a URL before it lapses.
        expiresAt: Number(data?.time || data?.data?.time || data?.data?.[0]?.time || 0) || 0,
        sourceId,
        fallbackUrls: []
    };
}

function splitLyricLine(line: string): { tags: string; text: string } {
    const matches = line.match(/^(\[[^\]]+\])+/);
    if (!matches) {
        return { tags: '', text: line.trim() };
    }
    return {
        tags: matches[0],
        text: line.substring(matches[0].length).trim()
    };
}

/** [FIXED] `[mm:ss.xxx]` formatter used to re-emit a translation line at an
 *  exact millisecond offset (see the karaoke branch in `mergeLyrics`). */
function formatLrcTimestamp(ms: number): string {
    const total = Math.max(0, Math.round(ms));
    const mm = String(Math.floor(total / 60000)).padStart(2, '0');
    const ss = String(Math.floor((total % 60000) / 1000)).padStart(2, '0');
    const xxx = String(total % 1000).padStart(3, '0');
    return `[${mm}:${ss}.${xxx}]`;
}

// [RECOVERED] Supports both YRC `[milliseconds,duration]` and LRC timestamps.
function getLyricTimestamp(line: string): number {
    const yrc = String(line || '').match(/^\[(\d+),\d+\]/);
    if (yrc) return Number(yrc[1]);
    const lrc = String(line || '').match(/\[(\d{2}:\d{2}(?:[.:]\d{1,3})?)\]/);
    if (!lrc) return -1;
    const parts = lrc[1].match(/^(\d{2}):(\d{2})(?:[.:](\d{1,3}))?$/);
    if (!parts) return -1;
    const milliseconds = (parts[3] || '').padEnd(3, '0').substring(0, 3);
    return (60 * Number(parts[1]) + Number(parts[2])) * 1000 + Number(milliseconds || 0);
}

/** Credit / meta lines: `作词: …`, `作曲: …`, `OP: …` and friends.
 *
 *  Lives here (not only in the player) because `mergeLyrics()` has to know it
 *  BEFORE it copies a translation onto a line. NetEase's yrc starts with
 *  word-level JSON credit entries (`{"t":0,"c":[{"tx":"作词: "},…]}`), which
 *  `normalizeNeteaseLyric()` turns into `[00:00.000]作词: Lin-Manuel Miranda`.
 *  The player drops those lines, but the translation attached to them survived as
 *  an orphan plain-text line pinned at 00:00 — a line with no word timings sitting
 *  in the middle of an otherwise word-by-word lyric, i.e. the user-visible
 *  "逐字歌词里混了几行逐行的". Measured on We Don't Talk About Bruno
 *  (id 1896087128): 72 parsed lines, 2 of them orphaned credits at 0.00 s / 0.57 s;
 *  70 lines, 0 orphaned after this check. */
export function isCreditLine(text: string): boolean {
    return /^(作词|作曲|编曲|制作人|出品|监制|混音|母带|录音|配唱|和声|吉他|贝斯|鼓|键盘|弦乐|统筹|企划|策划|发行|词|曲|OP|SP)\s*[:：]/.test(String(text || '').trim());
}

function mergeLyrics(lrc: string, translated: string): string {
    if (!lrc || !translated) {
        return lrc || translated || '';
    }
    // The translation track does NOT share the main timeline. Measured against the
    // local API (song 186016): the main track stamps [00:00.000],[00:01.000],...
    // while its translation stamps [00:00.950],[00:01.950],... — a ~950 ms offset,
    // fewer lines (60 vs 62), occasional EMPTY translation lines and non-monotonic
    // jumps. Exact-timestamp Map lookups therefore matched only 51/62 lines, and the
    // misses showed up on-device as "歌词翻译无法显示". Match by NEAREST timestamp
    // inside a tolerance instead, and skip translations with no text.
    const translationEntries: Array<{ time: number; text: string }> = [];
    translated.split('\n').forEach((line) => {
        const time = getLyricTimestamp(line);
        if (time < 0) return;
        const parsed = splitLyricLine(line);
        if (!parsed.text) return; // drop empty translation lines
        translationEntries.push({ time, text: parsed.text });
    });
    if (!translationEntries.length) {
        return lrc;
    }
    translationEntries.sort((a, b) => a.time - b.time);
    const TRANSLATION_TOLERANCE_MS = 1500;
    const nearestTranslation = (time: number): string => {
        let best: string = '';
        let bestDelta = Number.MAX_SAFE_INTEGER;
        for (const entry of translationEntries) {
            const delta = Math.abs(entry.time - time);
            if (delta < bestDelta) {
                bestDelta = delta;
                best = entry.text;
            }
            if (entry.time > time + TRANSLATION_TOLERANCE_MS) break;
        }
        return bestDelta <= TRANSLATION_TOLERANCE_MS ? best : '';
    };
    const merged: string[] = [];
    lrc.split('\n').forEach((line) => {
        if (!line.trim()) return;
        merged.push(line);
        const time = getLyricTimestamp(line);
        if (time < 0) return;
        // A credit line is dropped by the player anyway; attaching a translation to
        // it left an orphan line with no word timings (see `isCreditLine`).
        if (isCreditLine(splitLyricLine(line).text)) return;
        const translation = nearestTranslation(time);
        if (!translation) return;
        // [FIXED] A YRC/karaoke line `[startMs,dur](w,d,0)字(w,d,0)字` carries the
        // per-character timeline. Rewriting it as `${tags}${translation}` produced
        // `[startMs,dur]译文`, which `parseKaraokeLine` rejects -> `wordTimings`
        // became empty -> the per-character lift/highlight animation vanished for
        // every song that had BOTH 逐字歌词 and a translation (the common case).
        // Keep the karaoke line byte-identical and emit the translation as a
        // separate plain LRC line at the SAME millisecond: `parseLyricContent`
        // then folds it into `previous.translation` (delta 0 < 0.12 s) without
        // touching the word timings, so both the 逐字 animation and the
        // translation render together.
        if (/^\[\d+,\d+\]/.test(line)) {
            merged.push(`${formatLrcTimestamp(time)}${translation}`);
            return;
        }
        const parsed = splitLyricLine(line);
        merged.push(`${parsed.tags}${translation}`);
    });
    return merged.join('\n');
}

function getQualityLevel(quality: number): string {
    return NETEASE_QUALITY_OPTIONS.find((item) => item.code === quality)?.level || 'lossless';
}

function getQualityFallbacks(quality: number): string[] {
    const levels = [getQualityLevel(quality), 'jymaster', 'sky', 'hires', 'lossless', 'exhigh', 'higher', 'standard'];
    return levels.filter((level, index) => levels.indexOf(level) === index);
}

async function saveSession(session: NeteaseSession | null): Promise<void> {
    if (!session) {
        await db.remove(NETEASE_SESSION_KEY);
        return;
    }
    await db.set(NETEASE_SESSION_KEY, session);
}

export async function getNeteaseSession(): Promise<NeteaseSession | null> {
    return await db.get<NeteaseSession>(NETEASE_SESSION_KEY);
}

export async function clearNeteaseSession(): Promise<void> {
    await saveSession(null);
}

export async function loginAnonymously(): Promise<NeteaseSession | null> {
    // [NetEaseMusic] No guest handshake is needed against the official gateway:
    // anonymous eapi calls (search / song detail / lyric / recommendations) work
    // without MUSIC_U. Returning an anonymous session keeps the call sites and
    // the "未登录" UI state unchanged.
    const session: NeteaseSession = {
        cookie: '',
        profile: {
            userId: 0,
            nickname: '游客',
            avatarUrl: '',
            vipType: 0
        },
        isAnonymous: true
    };
    await saveSession(session);
    return session;
}

export async function logoutNetease(): Promise<boolean> {
    const result = await requestJson('/logout');
    await clearNeteaseSession();
    return !!result && result.code === 200;
}

export async function getLoginStatus(): Promise<NeteaseSession | null> {
    const localSession = await getNeteaseSession();
    if (!localSession?.cookie) {
        return null;
    }
    const result = await requestJson('/login/status');
    const profile = result?.data?.profile;
    if (!result || !profile) {
        return null;
    }
    const session: NeteaseSession = {
        cookie: localSession.cookie,
        profile: {
            userId: Number(profile.userId || 0),
            nickname: profile.nickname || '',
            avatarUrl: profile.avatarUrl || '',
            vipType: Number(profile.vipType || 0)
        },
        isAnonymous: !!localSession.isAnonymous
    };
    await saveSession(session);
    return session;
}

export async function getUserPlaylistPage(uid: number | string, limit: number = 20, offset: number = 0): Promise<UserPlaylistPage> {
    const safeLimit = Math.max(1, Math.min(100, Number(limit || 20)));
    const safeOffset = Math.max(0, Number(offset || 0));
    const result = await requestJson('/user/playlist', {
        params: { uid, limit: safeLimit, offset: safeOffset }
    });
    const list = Array.isArray(result?.playlist) ? result.playlist : [];
    return {
        playlists: list.map(normalizePlaylist),
        offset: safeOffset,
        limit: safeLimit,
        nextOffset: safeOffset + list.length,
        hasMore: !!result?.more && list.length > 0
    };
}

export async function getUserPlaylists(uid: number | string): Promise<PlaylistSummary[]> {
    const playlists: PlaylistSummary[] = [];
    let offset = 0;
    let hasMore = true;
    while (hasMore) {
        const page = await getUserPlaylistPage(uid, 100, offset);
        playlists.push(...page.playlists);
        hasMore = page.hasMore;
        offset = page.nextOffset;
        if (!page.playlists.length) {
            break;
        }
    }
    return playlists;
}

export async function getRecommendPlaylists(limit: number = 10): Promise<PlaylistSummary[]> {
    const result = await requestJson('/recommend/resource');
    const list = Array.isArray(result?.recommend) ? result.recommend : [];
    return list.slice(0, limit).map(normalizePlaylist);
}

/** Album detail plus its tracks, in one round trip.
 *
 *  `/api/v1/album/<id>` is the only album endpoint the eapi gateway still
 *  accepts (the `/api/album/v3/detail` route returns `参数错误`), and it already
 *  carries both halves. */
export async function getAlbumDetail(
    id: string
): Promise<{ album: AlbumSummary; songs: Song[] }> {
    const result = await requestJson('/album', { params: { id } });
    const album = normalizeAlbum(result?.album || {});
    if (!album.id) {
        album.id = String(id);
    }
    const songs = (Array.isArray(result?.songs) ? result.songs : []).map(normalizeSong);
    return { album, songs };
}

/** Album search (the `type: 10` bucket of the combined cloud search).
 *
 *  `/search/album` gets an empty body back from the eapi gateway — not even an
 *  error, so the album section silently never appeared. `cloudsearch` carries
 *  albums under `result.albums` with `picUrl`, `size` and `artists`.
 */
export async function searchAlbums(
    keyword: string,
    offset: number = 0,
    limit: number = 20
): Promise<{ items: AlbumSummary[]; total: number }> {
    const result = await requestJson('/cloudsearch', {
        params: { keywords: keyword, offset, limit, type: 10 }
    });
    const albums = Array.isArray(result?.result?.albums) ? result.result.albums : [];
    return {
        items: albums.map(normalizeAlbum).filter((album: AlbumSummary) => !!album.id),
        total: Number(result?.result?.albumCount || 0)
    };
}

/** Albums by one artist.
 *
 *  The dedicated `/api/artist/albums` route answers `参数错误` on both the eapi
 *  and the legacy endpoint (it now requires a logged-in CSRF token), so this
 *  searches albums by the artist's name and keeps only the ones whose primary
 *  artist id matches — exact, just a slightly larger payload. */
export async function getArtistAlbums(
    artistId: string,
    artistName: string,
    limit: number = 30
): Promise<AlbumSummary[]> {
    if (!artistName) return [];
    const result = await requestJson('/search/album', {
        params: { keyword: artistName, offset: 0, limit: 60 }
    });
    const albums = Array.isArray(result?.result?.albums) ? result.result.albums : [];
    const seen: Record<string, true> = {};
    const out: AlbumSummary[] = [];
    for (const raw of albums) {
        const album = normalizeAlbum(raw);
        if (!album.id || album.artistId !== String(artistId)) continue;
        if (seen[album.id]) continue;
        seen[album.id] = true;
        out.push(album);
        if (out.length >= limit) break;
    }
    return out;
}

/** Real-time 热门搜索 keywords.
 *
 *  Used as tappable chips on the empty search page: the pen's on-screen keyboard
 *  is slow enough that typing a full query is the worst part of the flow. */
export async function getHotSearchKeywords(limit: number = 8): Promise<string[]> {
    try {
        const result = await requestJson('/search/hot');
        const hots = Array.isArray(result?.result?.hots) ? result.result.hots : [];
        return hots
            .map((item: any) => String(item?.first || '').trim())
            .filter((word: string) => !!word)
            .slice(0, limit);
    } catch {
        return [];
    }
}

/** One page of the public 歌单广场, used by the infinite 推荐歌单 feed.
 *
 *  `/personalized` looks like it supports `offset` but is backed by a fixed pool
 *  of roughly 40 entries that wraps around, so a second page returns titles the
 *  user already scrolled past. This endpoint pages through 500 real entries.
 *
 *  Returns the page plus the server's total, so the caller can stop at the end
 *  instead of probing until a page comes back empty. */
export async function getPlaylistSquarePage(
    offset: number = 0,
    limit: number = 20
): Promise<{ items: PlaylistSummary[]; total: number }> {
    const result = await requestJson('/playlist/list', {
        params: { cat: '全部', order: 'hot', offset, limit }
    });
    const list = Array.isArray(result?.playlists) ? result.playlists : [];
    return {
        items: list.map(normalizePlaylist).filter((item: PlaylistSummary) => !!item.id),
        total: Number(result?.total || 0)
    };
}

export async function getFallbackPlaylists(limit: number = 10): Promise<PlaylistSummary[]> {
    const result = await requestJson('/personalized', {
        params: { limit }
    });
    const list = Array.isArray(result?.result) ? result.result : [];
    return list.map(normalizePlaylist);
}

function dedupeSongs(songs: Song[]): Song[] {
    const seen = new Set<string>();
    const result: Song[] = [];
    for (const song of songs) {
        if (!song.mid || seen.has(song.mid)) {
            continue;
        }
        seen.add(song.mid);
        result.push(song);
    }
    return result;
}

export async function getPersonalFmSongs(limit: number = 12): Promise<Song[]> {
    const songs: Song[] = [];
    const rounds = Math.max(1, Math.ceil(limit / 3));
    for (let index = 0; index < rounds; index += 1) {
        const result = await requestJson('/personal_fm');
        const list = Array.isArray(result?.data) ? result.data : [];
        songs.push(...list.map(normalizeSong));
        if (!list.length) {
            break;
        }
    }
    return dedupeSongs(songs).slice(0, limit);
}

export async function getRecommendSongs(limit: number = 30): Promise<Song[]> {
    const result = await requestJson('/recommend/songs');
    const list = Array.isArray(result?.data?.dailySongs) ? result.data.dailySongs : [];
    const dailySongs = list.map(normalizeSong);
    if (dailySongs.length >= limit) {
        return dailySongs.slice(0, limit);
    }
    const fmSongs = await getPersonalFmSongs(limit - dailySongs.length);
    return dedupeSongs([...dailySongs, ...fmSongs]).slice(0, limit);
}

export async function getFallbackSongs(limit: number = 30): Promise<Song[]> {
    const result = await requestJson('/personalized/newsong', {
        params: { limit }
    });
    const list = Array.isArray(result?.result) ? result.result : [];
    const songs = list.map((item: any) => normalizeSong(item?.song || item));
    if (songs.length >= limit) {
        return songs.slice(0, limit);
    }
    const fmSongs = await getPersonalFmSongs(limit - songs.length);
    return dedupeSongs([...songs, ...fmSongs]).slice(0, limit);
}

function playlistCacheKey(id: string | number): string {
    return `${NETEASE_PLAYLIST_CACHE_PREFIX}${String(id || '')}`;
}

export async function getCachedPlaylistDetailPage(id: string | number): Promise<PlaylistDetailPage | null> {
    const cached = await db.get<PlaylistDetailPage>(playlistCacheKey(id));
    if (!cached || !Array.isArray(cached.tracks)) {
        return null;
    }
    return cached;
}

async function cachePlaylistDetailPage(id: string | number, detail: PlaylistDetailPage): Promise<void> {
    try {
        await db.set(playlistCacheKey(id), detail);
    } catch (_) {}
}

export async function getPlaylistTrackPage(id: string | number, limit: number = 50, offset: number = 0): Promise<PlaylistTrackPage> {
    const safeLimit = Math.max(1, Math.min(200, Number(limit || 50)));
    const safeOffset = Math.max(0, Number(offset || 0));
    const trackResult = await requestJson('/playlist/track/all', {
        params: { id, limit: safeLimit, offset: safeOffset }
    });
    const batch = Array.isArray(trackResult?.songs) ? trackResult.songs : [];
    const total = Number(trackResult?.total || 0);
    const tracks = batch.map(normalizeSong);
    return {
        tracks,
        offset: safeOffset,
        limit: safeLimit,
        total,
        hasMore: batch.length >= safeLimit && (!total || safeOffset + batch.length < total)
    };
}

export async function getPlaylistDetailPage(id: string | number, limit: number = 50, offset: number = 0): Promise<PlaylistDetailPage | null> {
    const safeLimit = Math.max(1, Math.min(200, Number(limit || 50)));
    const safeOffset = Math.max(0, Number(offset || 0));
    const [detailResult, trackPage] = await Promise.all([
        requestJson('/playlist/detail', {
            params: { id, n: safeLimit }
        }),
        getPlaylistTrackPage(id, safeLimit, safeOffset)
    ]);
    const playlist = detailResult?.playlist;
    if (!playlist) {
        return null;
    }
    const fallbackTracks = safeOffset === 0 && Array.isArray(playlist.tracks)
        ? playlist.tracks.map(normalizeSong).slice(0, safeLimit)
        : [];
    const tracks = trackPage.tracks.length ? trackPage.tracks : fallbackTracks;
    const normalized = normalizePlaylist(playlist);
    const totalTracks = Number(trackPage.total || normalized.trackCount || playlist.trackCount || tracks.length || 0);
    const detail: PlaylistDetailPage = {
        ...normalized,
        trackCount: totalTracks || normalized.trackCount,
        tracks,
        trackOffset: safeOffset,
        trackLimit: safeLimit,
        totalTracks,
        hasMoreTracks: trackPage.hasMore || (totalTracks > safeOffset + tracks.length)
    };
    if (safeOffset === 0 && tracks.length) {
        await cachePlaylistDetailPage(id, detail);
    }
    return detail;
}

export async function searchMusic(keyword: string, page: number = 1, num: number = 10, source: 'tencent' | 'netease' = 'netease'): Promise<Song[]> {
    if (source !== 'netease') {
        return [];
    }
    const offset = Math.max(0, page - 1) * num;
    const result = await requestJson('/cloudsearch', {
        params: {
            keywords: keyword,
            limit: num,
            offset,
            type: 1
        }
    });
    const list = Array.isArray(result?.result?.songs) ? result.result.songs : [];
    return list.map(normalizeSong);
}

// [RECOVERED] Exact outer URL format used after API candidates are exhausted.
function getNeteaseOuterUrl(id: string | number): string {
    return `https://music.163.com/song/media/outer/url?id=${encodeURIComponent(String(id || ''))}.mp3`;
}

export async function getSongUrlInfo(
    mid: string,
    quality: number = 5,
    source: 'tencent' | 'netease' = 'netease',
    forceStandard: boolean = false
): Promise<SongUrlInfo | null> {
    if (source !== 'netease') return null;

    let primary: SongUrlInfo | null = null;
    const fallbackUrls: string[] = [];
    for (const level of (forceStandard ? ['standard'] : getQualityFallbacks(quality))) {
        const result = await requestJson('/song/url/v1', { params: { id: mid, level } });
        const parsed = parseSongUrl({ ...(Array.isArray(result?.data) ? result.data[0] : null), level });
        if (!parsed?.url) continue;
        parsed.quality = level;
        if (!primary) primary = parsed;
        else fallbackUrls.push(parsed.url);
    }

    if (!primary) {
        // Bytecode carries BOTH 'id' (atom 166) and 'ids' (atom 324) in this
        // module. Probed against the local API: /song/url/match only accepts the
        // PLURAL form — `?id=...` yields a misleading 404-ish 500 after 8s, while
        // `?ids=...` reaches the handler. It can still answer
        // {code:500, msg:"Cannot read properties of null (reading 'url')",
        //  data:[]} when the song has no matchable source, so parseSongUrl is
        // guarded by an explicit code check instead of trusting the envelope.
        const matchResult = await requestJson('/song/url/match', { params: { ids: mid } });
        if (matchResult && matchResult.code === 200) {
            primary = parseSongUrl(matchResult.data || matchResult);
            if (primary) primary.quality = primary.quality || 'match';
        }
    }

    const outerUrl = getNeteaseOuterUrl(mid);
    const urls = [
        ...fallbackUrls,
        ...(primary?.fallbackUrls || []),
        outerUrl
    ].filter((url, index, all) => !!url && url !== primary?.url && all.indexOf(url) === index);
    if (primary) {
        primary.fallbackUrls = urls;
        return primary;
    }
    return {
        url: '', quality: '', size: '', format: 'mp3', songName: '', singerName: '', fallbackUrls: urls
    };
}

// [RECOVERED] The bytecode accepts a string or an object containing `lyric`.
// [FIXED] Some NetEase-compatible backends answer /lyric/new with the WORD-LEVEL
// payload instead of LRC, one JSON object per line:
//   {"t":0,"c":[{"tx":"作词: "},{"tx":"周杰伦"}]}
// wy.sixi.cc does exactly this, while its /lyric returns plain LRC. v1.6.56 asks
// /lyric/new FIRST and returns as soon as the field is non-empty, so the player's
// lyric parser (which only understands "[mm:ss.xx]text" plus optional QRC word
// tags) received that JSON verbatim and rendered it as raw text -> wrong lyrics.
// Normalise the word-level form into LRC lines; anything already LRC passes through.
function normalizeNeteaseLyric(raw: string): string {
    if (!raw || !raw.trimStart().startsWith('{')) {
        return raw;
    }
    const lines: string[] = [];
    let converted = 0;
    for (const entry of raw.split('\n')) {
        const text = entry.trim();
        if (!text) continue;
        if (!text.startsWith('{')) {
            lines.push(text); // plain LRC line inside a mixed payload
            continue;
        }
        let parsed: { t?: number; c?: Array<{ tx?: string }> } | null = null;
        try {
            parsed = JSON.parse(text);
        } catch {
            parsed = null;
        }
        if (!parsed || !Array.isArray(parsed.c)) {
            lines.push(text);
            continue;
        }
        const ms = Number(parsed.t ?? 0);
        const body = parsed.c.map((chunk) => String(chunk?.tx ?? '')).join('');
        const mm = String(Math.floor(ms / 60000)).padStart(2, '0');
        const ss = String(Math.floor((ms % 60000) / 1000)).padStart(2, '0');
        const xxx = String(ms % 1000).padStart(3, '0');
        lines.push(`[${mm}:${ss}.${xxx}]${body}`);
        converted += 1;
    }
    return converted > 0 ? lines.join('\n') : raw;
}

// [FIXED] The v1.6.56 bytecode walks yrc -> klyric -> lrc and returns the first
// value that merely HAS a string `lyric` field. Backends such as wy.sixi.cc answer
// /lyric/new with {"lrc":{...real words...},"klyric":{"version":0,"lyric":""}},
// so the EMPTY klyric won the race, the real lrc was discarded, getLyric() saw an
// empty string, and the player fell back to /lyric -> a second HTTP request on a
// connection the server had already closed (Keep-Alive: timeout=5) -> 20s hang.
// Skip empty payloads and keep looking, so the first NON-EMPTY lyric wins.
function extractLyric(...values: unknown[]): string {
    for (const value of values) {
        let raw: string | null = null;
        if (typeof value === 'string') {
            raw = value;
        } else if (value && typeof (value as { lyric?: unknown }).lyric === 'string') {
            raw = (value as { lyric: string }).lyric;
        }
        if (raw === null) continue;
        const normalized = normalizeNeteaseLyric(raw);
        if (normalized.trim()) return normalized;
    }
    return '';
}

export async function getLyric(mid: string, source: 'tencent' | 'netease' = 'netease'): Promise<string> {
    if (source !== 'netease') return '';
    let result = await requestJson('/lyric/new', { params: { id: mid } });
    let lyric = extractLyric(result?.yrc, result?.klyric, result?.lrc);
    if (!lyric) {
        // [FIXED] The fallback must never discard what /lyric/new already gave us and
        // must never turn a slow/failed second hop into a rejected promise that the
        // player renders as "no lyrics". Keep the original result as the fallback.
        try {
            const fallback = await requestJson('/lyric', { params: { id: mid } });
            lyric = extractLyric(fallback?.yrc, fallback?.klyric, fallback?.lrc) || lyric;
            if (fallback) result = fallback;
        } catch {
            // keep whatever /lyric/new produced (possibly empty) and carry on
        }
    }
    return mergeLyrics(lyric, extractLyric(result?.ytlrc, result?.tlyric));
}

/** Strip the per-word spans of a karaoke line, keeping a standard LRC line.
 *
 *  Input forms handled:
 *    `[120,340](120,80,0)He(200,140,0)llo`   karaoke (ms start, ms duration)
 *    `[00:12.00]Hello`                      plain LRC, left untouched
 */
export function toPlainLrc(lyric: string): string {
    const out: string[] = [];
    let lastTime = -1;
    for (const raw of String(lyric || '').split('\n')) {
        const line = raw.trim();
        if (!line) continue;
        let time = -1;
        let body = '';
        const karaoke = line.match(/^\[(\d+),(\d+)\](.*)$/);
        if (karaoke) {
            time = Number(karaoke[1]);
            body = karaoke[3].replace(/\(\d+,\d+,\d+\)/g, '');
        } else {
            const plain = line.match(/^\[(\d+):(\d+)\.(\d+)\](.*)$/);
            if (!plain) continue;
            time = Number(plain[1]) * 60000 + Number(plain[2]) * 1000 + Number(plain[3]);
            body = plain[4].replace(/\(\d+,\d+,\d+\)/g, '');
        }
        body = body.trim();
        if (!body) continue;
        // Translations are merged in as a second line carrying the same stamp;
        // a player would then show every line twice.
        if (time === lastTime) continue;
        lastTime = time;
        const mm = String(Math.floor(time / 60000)).padStart(2, '0');
        const ss = String(Math.floor((time % 60000) / 1000)).padStart(2, '0');
        const xx = String(Math.floor((time % 1000) / 10)).padStart(2, '0');
        out.push(`[${mm}:${ss}.${xx}]${body}`);
    }
    return out.join('\n');
}

/** Both lyric flavours for one song.
 *
 *  The pen's system player only understands a plain line-level `.lrc`, while this
 *  app needs the karaoke timeline (per-character word timings) plus translations.
 *  One file cannot serve both, so downloads write two:
 *
 *    `<base>.lrc`    plain LRC  — system player / any third-party player
 *    `<base>.nelrc`  rich LRC   — this app (word timings + translations)
 */
export async function getLyricBundle(
    mid: string,
    source: 'tencent' | 'netease' = 'netease'
): Promise<{ rich: string; plain: string }> {
    if (source !== 'netease') return { rich: '', plain: '' };
    let result = await requestJson('/lyric/new', { params: { id: mid } });
    let lyric = extractLyric(result?.yrc, result?.klyric, result?.lrc);
    if (!lyric) {
        try {
            const fallback = await requestJson('/lyric', { params: { id: mid } });
            lyric = extractLyric(fallback?.yrc, fallback?.klyric, fallback?.lrc) || lyric;
            if (fallback) result = fallback;
        } catch {
            // keep what we already have
        }
    }
    const rich = mergeLyrics(lyric, extractLyric(result?.ytlrc, result?.tlyric));
    // `/lyric/new` ships a line-level track next to the karaoke one; that is the
    // authoritative plain version (original text only, no translations).
    const served = extractLyric(result?.lrc);
    const plain = served && !/^\[\d+,\d+\]/.test(served) ? served : toPlainLrc(rich);
    return { rich, plain };
}

export async function getSongComments(mid: string, limit: number = 20, offset: number = 0): Promise<SongCommentPage> {
    const result = await requestJson('/comment/music', {
        params: { id: mid, limit, offset }
    });
    const hotComments = offset === 0 && Array.isArray(result?.hotComments) ? result.hotComments : [];
    const comments = Array.isArray(result?.comments) ? result.comments : [];
    const normalized = [...hotComments, ...comments].map(normalizeComment).filter((item: SongComment) => !!item.content);
    return {
        comments: normalized,
        total: Number(result?.total || normalized.length || 0),
        hasMore: !!result?.more || normalized.length >= limit
    };
}

export async function getSongCommentFloor(
    mid: string | number,
    parentCommentId: string | number,
    limit: number = 20,
    time: number = 0
): Promise<SongCommentFloorPage> {
    const params: Record<string, string | number | boolean | undefined> = {
        id: mid,
        parentCommentId,
        type: 0,
        limit
    };
    if (time) {
        params.time = time;
    }
    const result = await requestJson('/comment/floor', { params });
    const data = result?.data || {};
    const comments = Array.isArray(data.comments) ? data.comments.map(normalizeComment).filter((item: SongComment) => !!item.content) : [];
    return {
        ownerComment: data.ownerComment ? normalizeComment(data.ownerComment) : null,
        comments,
        total: Number(data.totalCount || comments.length || 0),
        hasMore: !!data.hasMore,
        nextTime: Number(data.time || 0)
    };
}

export async function toggleSongCommentLike(mid: string | number, commentId: string | number, like: boolean): Promise<boolean> {
    const result = await requestJson('/comment/like', {
        params: {
            id: mid,
            cid: commentId,
            t: like ? 1 : 0,
            type: 0,
            timestamp: Date.now()
        }
    });
    return !!result && result.code === 200;
}

// ------------------------------------------------------- writes (1.0.92)
// [NetEaseMusic] Post a song comment (top-level or reply). The floor page uses
// the same R_SO_4_ thread the reader resolves; returns true on code 200.
export async function postSongComment(
    songId: string | number,
    content: string,
    parentCommentId?: string
): Promise<boolean> {
    if (!String(content || '').trim()) return false;
    const result = await requestJson('/comment/add', {
        params: {
            id: songId,
            content: String(content).trim(),
            ...(parentCommentId ? { parentCommentId } : {}),
            timestamp: Date.now()
        }
    });
    return !!result && result.code === 200;
}

// [NetEaseMusic] Playlist management. createPlaylist parses the created summary
// out of `result.playlist` so callers can jump straight into the new playlist.
export async function createPlaylist(name: string): Promise<PlaylistSummary | null> {
    const result = await requestJson('/playlist/create', { params: { name: String(name || '').trim() } });
    if (!result || result.code !== 200) return null;
    const raw = result.playlist || result.body || null;
    if (!raw) return null;
    return {
        id: String(raw.id || ''),
        name: String(raw.name || name),
        trackCount: Number(raw.trackCount || 0),
        playCount: Number(raw.playCount || 0),
        coverImgUrl: String(raw.coverImgUrl || ''),
        creatorNickname: '',
        subscribed: false,
        ...(raw.userId ? { userId: Number(raw.userId) } : {})
    } as PlaylistSummary;
}

export async function renamePlaylist(pid: string | number, name: string): Promise<boolean> {
    const result = await requestJson('/playlist/rename', { params: { id: pid, name: String(name || '').trim() } });
    return !!result && result.code === 200;
}

export async function deletePlaylist(pid: string | number): Promise<boolean> {
    const result = await requestJson('/playlist/delete', { params: { id: pid } });
    return !!result && result.code === 200;
}

// subscribe=true → collect (t=1); false → cancel (t=2).
export async function subscribePlaylist(pid: string | number, subscribe: boolean): Promise<boolean> {
    const result = await requestJson('/playlist/subscribe', { params: { id: pid, t: subscribe ? 1 : 2 } });
    return !!result && result.code === 200;
}

// Returns how many tracks the server actually moved (manipulate reports per-id
// codes in `trackIds` only on partial failure; a clean call returns code 200).
async function manipulatePlaylistTracks(
    op: 'add' | 'del',
    pid: string | number,
    songIds: Array<string | number>
): Promise<number> {
    const ids = (songIds || []).map((item) => String(item)).filter(Boolean);
    if (!ids.length) return 0;
    const result = await requestJson('/playlist/manipulate', {
        params: { op, pid, trackIds: ids.join(','), timestamp: Date.now() }
    });
    if (!result) return 0;
    if (result.body && typeof result.body.code === 'number') {
        return result.body.code === 200 ? ids.length : 0;
    }
    return result.code === 200 ? ids.length : 0;
}

export function addSongsToPlaylist(pid: string | number, songIds: Array<string | number>): Promise<number> {
    return manipulatePlaylistTracks('add', pid, songIds);
}

export function removeSongsFromPlaylist(pid: string | number, songIds: Array<string | number>): Promise<number> {
    return manipulatePlaylistTracks('del', pid, songIds);
}

export async function getArtistDetailPage(id: string | number, limit: number = 50, offset: number = 0): Promise<ArtistDetailPage | null> {
    const safeLimit = Math.max(1, Math.min(100, Number(limit || 50)));
    const safeOffset = Math.max(0, Number(offset || 0));
    // [FIXED] '/artist/detail' answers 200 but with an EMPTY artist object on the
    // local NeteaseCloudMusicApi Enhanced build (probed: id=6452 -> img:''), so the
    // artist image never rendered. '/artists' is the endpoint that actually carries
    // the picture (artist.img1v1Url) — and the bytecode DOES contain the bare
    // 'artists' atom (musicApi-88626c68 atom 155) alongside 'img1v1Url' (atom 209).
    // My earlier check grepped for the SLASHED form '/artists' and wrongly concluded
    // the call was invented, so this used to point at '/artist/detail'.
    const [detailResult, allSongsPage] = await Promise.all([
        requestJson('/artists', { params: { id }, timeout: 10 }),
        getArtistSongPage(id, safeLimit, safeOffset)
    ]);
    const artist = detailResult?.artist ? normalizeArtist(detailResult.artist) : allSongsPage.artist;
    const hotSongs = Array.isArray(detailResult?.hotSongs) ? detailResult.hotSongs.map(normalizeSong) : [];
    return {
        artist,
        hotSongs,
        songs: allSongsPage.songs,
        total: allSongsPage.total,
        offset: allSongsPage.offset,
        limit: allSongsPage.limit,
        hasMore: allSongsPage.hasMore
    };
}

export async function getArtistSongPage(id: string | number, limit: number = 50, offset: number = 0): Promise<ArtistSongPage> {
    const safeLimit = Math.max(1, Math.min(100, Number(limit || 50)));
    const safeOffset = Math.max(0, Number(offset || 0));
    const result = await requestJson('/artist/songs', {
        params: { id, limit: safeLimit, offset: safeOffset }
    });
    const songs = Array.isArray(result?.songs) ? result.songs.map(normalizeSong) : [];
    return {
        artist: result?.artist ? normalizeArtist(result.artist) : null,
        songs,
        total: Number(result?.total || songs.length || 0),
        offset: safeOffset,
        limit: safeLimit,
        hasMore: !!result?.more || songs.length >= safeLimit
    };
}

/** Artist pictures for the song detail page.
 *
 * `/api/v3/song/detail` returns `ar: [{id, name}]` with no image at all, so the
 * picture has to come from `/artists` (the only endpoint that actually carries
 * `artist.img1v1Url`). Each response is ~100 KB, hence the module-level cache:
 * the same artist is reopened constantly, and a duet would otherwise cost two
 * downloads per song. Songs loaded from an artist page already carry the image
 * inline (`normalizeSong` keeps `artists[].img1v1Url`), so this only runs for
 * the search / playlist entry points. */
const artistAvatarCache: Record<string, string> = {};

export async function getArtistAvatar(id: string | number): Promise<string> {
    const key = String(id || '').trim();
    if (!key) return '';
    if (artistAvatarCache[key] !== undefined) return artistAvatarCache[key];
    const result = await requestJson('/artists', { params: { id: key }, timeout: 10 });
    const artist = result?.artist || null;
    const pic = artist
        ? normalizeImageUrl(artist.picUrl || artist.img1v1Url || artist.avatar || '')
        : '';
    artistAvatarCache[key] = pic;
    return pic;
}

export async function searchArtists(keyword: string, limit: number = 20, offset: number = 0): Promise<ArtistSummary[]> {
    const result = await requestJson('/search', {
        params: {
            keywords: keyword,
            type: 100,
            limit,
            offset
        }
    });
    const list = Array.isArray(result?.result?.artists) ? result.result.artists : [];
    return list.map(normalizeArtist);
}

export async function getNeteaseUserStatus(): Promise<NeteaseUserStatus | null> {
    const session = await getLoginStatus();
    const uid = session?.profile?.userId;
    if (!uid || session?.isAnonymous) {
        return null;
    }
    const [detailResult, playlistPage, likedResult] = await Promise.all([
        requestJson('/user/detail', { params: { uid } }),
        getUserPlaylistPage(uid, 1, 0),
        requestJson('/likelist', { params: { uid } })
    ]);
    const profile = detailResult?.profile || session.profile;
    return {
        userId: Number(uid),
        nickname: profile?.nickname || session.profile?.nickname || '',
        avatarUrl: profile?.avatarUrl || session.profile?.avatarUrl || '',
        level: Number(detailResult?.level || 0),
        listenSongs: Number(detailResult?.listenSongs || 0),
        playlistCount: Number(profile?.playlistCount || playlistPage.playlists.length || 0),
        likedSongCount: Array.isArray(likedResult?.ids) ? likedResult.ids.length : 0,
        vipType: Number(profile?.vipType || session.profile?.vipType || 0),
        createDays: Number(detailResult?.createDays || 0)
    };
}

export async function getNeteaseHomeData(limit: number = 30): Promise<NeteaseHomeData> {
    const session = await getLoginStatus();
    if (!session?.profile?.userId || session.isAnonymous) {
        const [recommendSongs, recommendPlaylists] = await Promise.all([
            getFallbackSongs(limit),
            getFallbackPlaylists(limit)
        ]);
        return {
            recommendSongs,
            recommendPlaylists,
            userPlaylists: [],
            isLoggedIn: false
        };
    }
    const [recommendSongs, recommendPlaylists, userPlaylistPage] = await Promise.all([
        getRecommendSongs(limit),
        getRecommendPlaylists(limit),
        getUserPlaylistPage(session.profile.userId, 10, 0)
    ]);
    return {
        recommendSongs,
        recommendPlaylists,
        userPlaylists: userPlaylistPage.playlists,
        isLoggedIn: true
    };
}

export async function createQrLogin(): Promise<QrLoginState | null> {
    const keyResult = await requestJson('/login/qr/key', {
        params: { timestamp: Date.now() }
    });
    const key = keyResult?.data?.unikey || '';
    if (!key) {
        return null;
    }
    const createResult = await requestJson('/login/qr/create', {
        params: {
            key,
            qrimg: true,
            timestamp: Date.now()
        }
    });
    const qrUrl = createResult?.data?.qrurl || '';
    let qrImage = createResult?.data?.qrimg || '';
    // [NetEaseMusic] The official gateway returns the login URL only — the
    // `qrimg` convenience field is an api-enhanced feature. The matrix is
    // rendered locally into a Base64 PNG data URI, which `<image>` accepts
    // directly, so no file has to be written to the pen filesystem.
    if (!qrImage && qrUrl) {
        try {
            const code = encodeQr(qrUrl, 'M');
            if (code) {
                // 4 px/module puts a version-5 symbol at 180 px, matching the
                // 196 px `.qr-image` box almost 1:1 (sharpest possible scan).
                qrImage = qrToDataUri(code, 4, 4);
            }
        } catch (error) {
            console.log('[musicApi] local QR render failed:', error);
        }
    }
    return {
        key,
        qrUrl,
        qrImage,
        statusCode: 801,
        statusText: '等待扫码'
    };
}

export async function checkQrLogin(key: string): Promise<QrLoginState | null> {
    const result = await requestJson('/login/qr/check', {
        params: {
            key,
            timestamp: Date.now(),
            noCookie: true
        }
    });
    if (!result) {
        return null;
    }
    if (result.code === 803 && result.cookie) {
        const session: NeteaseSession = {
            cookie: result.cookie,
            profile: null,
            isAnonymous: false
        };
        await saveSession(session);
    }
    const statusMap: Record<number, string> = {
        800: '二维码已过期',
        801: '等待扫码',
        802: '等待确认',
        803: '登录成功'
    };
    return {
        key,
        qrUrl: '',
        qrImage: '',
        statusCode: Number(result.code || 0),
        statusText: statusMap[Number(result.code || 0)] || (result.message || '状态未知')
    };
}

export async function getSongDetail(id: string | number): Promise<SongDetail | null> {
    const [detailResult, commentResult, likeResult] = await Promise.all([
        requestJson('/song/detail', {
            params: { ids: id }
        }),
        requestJson('/comment/info/list', {
            params: {
                type: 0,
                ids: id
            }
        }),
        requestJson('/song/like/check', {
            params: {
                ids: `[${id}]`
            }
        })
    ]);
    const item = Array.isArray(detailResult?.songs) ? detailResult.songs[0] : null;
    if (!item) {
        return null;
    }
    const commentInfo = Array.isArray(commentResult?.data) ? commentResult.data[0] : null;
    const baseSong = normalizeSong(item);
    // NOTE: artist picture is NOT fetched here. Probing the local API shows
    // '/artists' carries artist.img1v1Url while '/artist/detail' returns an empty
    // artist object; getArtistDetailPage() now calls '/artists'. The bytecode does
    // hold the bare 'artists' atom (155) + 'img1v1Url' (209), so the original did
    // fetch the image — just not through this function.
    return {
        ...baseSong,
        commentCount: Number(commentInfo?.commentCount || 0),
        shareCount: Number(commentInfo?.shareCount || 0),
        likedCount: Number(commentInfo?.likedCount || 0),
        vipLabel: getVipLabel(Number(item?.fee || item?.privilege?.fee || 0)),
        maxQuality: getSongMaxQuality(item),
        publishTime: normalizeTimestamp(Number(item?.publishTime || 0)),
        alias: Array.isArray(item?.alia) ? item.alia.filter(Boolean) : [],
        liked: Array.isArray(likeResult?.ids) ? likeResult.ids.map(String).includes(String(id)) : false
    };
}

export function getCachedLike(songId: string): boolean | null {
    const cached = neteaseLikeCache.get(String(songId));
    if (!cached) return null;
    if (Date.now() - cached.at > NETEASE_LIKE_CACHE_TTL) {
        neteaseLikeCache.delete(String(songId));
        return null;
    }
    return cached.liked;
}

export function getLikeVersion(): number {
    return neteaseLikeVersion;
}

// [INFERRED] The bytecode maps a track id to the `sourceid` request field.
export function getNeteaseSourceId(mid: string): string {
    return String(mid || '');
}

/** One entry of 「最近播放」: the song plus when it was played. */
export interface RecentSong {
    song: Song;
    /** Unix ms, from the official play record. */
    playedAt: number;
    /** Official play count for this song (the same list carries it). */
    playCount: number;
}

/** 「最近播放」 — the account's time-ordered listening history, exactly what
 *  the official app shows under that name. Requires a logged-in session; the
 *  record only fills if plays were scrobbled (see `reportNeteasePlayback`,
 *  which writes the `startplay` log that feeds this list). Entries arrive as
 *  `{ playTime, score, data: <song> }`, so the song is unwrapped and the
 *  timestamp kept — a history without "when" is just another playlist. */
export async function getRecentSongs(limit: number = 100): Promise<RecentSong[]> {
    const session = await getNeteaseSession();
    if (!session?.cookie || session.isAnonymous) return [];
    const safeLimit = Math.max(1, Math.min(300, Number(limit || 100)));

    // [FIX 2.0.3] The endpoint nests rows under `data.list`, each row
    // `{ playTime, resource: 'song', data: <song> }`. Unwrap BOTH wrappers:
    // some gateway shapes put the song under `resource` when it is not the
    // literal string 'song' (or drop `data` and inline the song). A parse that
    // assumed only `entry.data` silently dropped every row — the page then
    // showed an empty list even though the cloud history had entries, which is
    // exactly the "云端拉不下来" report.
    const unwrapRows = (result: any): any[] => {
        if (!result || Number(result.code) !== 200) return [];
        const container: any = result.data;
        const rows: any[] = Array.isArray(result.data)
            ? result.data
            : (container && Array.isArray(container.list) ? container.list : []);
        const out: any[] = [];
        for (const entry of rows || []) {
            if (!entry || typeof entry !== 'object') continue;
            const raw = (entry.data && typeof entry.data === 'object')
                ? entry.data
                : (entry.resource && typeof entry.resource === 'object' ? entry.resource : entry);
            if (!raw || !(raw.id || raw.mid)) continue;
            out.push({
                song: normalizeSong(raw),
                playedAt: Number(entry.playTime || entry.playTimeMs || 0),
                playCount: Number(entry.score || entry.playCount || (entry.resourceInfo && entry.resourceInfo.playCount) || 0)
            });
        }
        return out;
    };

    // Endpoint 1: the one the live app calls (eapi, payload {limit}).
    try {
        const result = await requestJson('/record/recent/song', { params: { limit: safeLimit } });
        const rows = unwrapRows(result);
        if (rows.length) return rows.slice(0, safeLimit);
        console.log('[musicApi] recent/record empty or rejected:', result && result.code);
    } catch (error) {
        console.log('[musicApi] /record/recent/song failed:', String(error));
    }

    // Endpoint 2: the ranked all-time record (`type: 0` = 所有时间). No
    // per-play timestamps — rows are `{ song, playCount }`. Better than an
    // empty page: the songs the account actually listened to, ordered by
    // plays. playedAt stays 0 so the "when" column renders empty.
    try {
        const uid = String((session.profile && session.profile.userId) || '');
        if (uid) {
            const result = await requestJson('/play/record', {
                params: { uid, type: 0, limit: safeLimit }
            });
            if (result && Number(result.code) === 200) {
                const weekData = (result.allData || result.allList || []) as any[];
                const rows = (Array.isArray(weekData) ? weekData : []).map((row: any) => ({
                    song: normalizeSong(row.song || row),
                    playedAt: 0,
                    playCount: Number(row.playCount || 0)
                })).filter((row: any) => row.song && row.song.mid);
                if (rows.length) {
                    console.log('[musicApi] recent via play/record fallback:', rows.length);
                    return rows.slice(0, safeLimit);
                }
            }
            console.log('[musicApi] play/record fallback rejected:', result && result.code);
        }
    } catch (error) {
        console.log('[musicApi] play/record fallback failed:', String(error));
    }
    return [];
}

// [RECOVERED] `/scrobble/v1` then `/scrobble` fallback and `sourceid` payload.
export async function reportNeteasePlayback(mid: string, sourceId: string, seconds: number): Promise<boolean> {
    const session = await getNeteaseSession();
    if (!mid || !sourceId || Math.floor(Number(seconds || 0)) < 5 || !session?.cookie || session.isAnonymous) return false;
    for (const path of ['/scrobble/v1', '/scrobble']) {
        const result = await requestJson(path, {
            method: 'POST',
            body: { id: String(mid), sourceid: String(sourceId), time: Math.floor(Number(seconds || 0)), type: 'song', timestamp: Date.now() }
        });
        if (result?.code === 200) return true;
    }
    console.log('[musicApi] playback report rejected:', mid);
    return false;
}

// [INFERRED] Cookie login has the status-check flow visible in the bytecode.
export async function loginWithNeteaseCookie(cookie: string): Promise<NeteaseSession | null> {
    let normalized = String(cookie || '').replace(/^cookie\s*:\s*/i, '').replace(/[\r\n]+/g, '').trim();
    if (!normalized) return null;
    if (!normalized.includes('=')) normalized = `MUSIC_U=${normalized}`;
    const session: NeteaseSession = { cookie: normalized, profile: null, isAnonymous: false };
    await saveSession(session);
    try {
        return await getLoginStatus();
    } catch (error) {
        console.log('[musicApi] loginWithCookie status check error:', error);
        return session;
    }
}

// [INFERRED] Bytecode binding `mt` implements this semantic toggle operation.
export async function toggleSongLike(id: string | number, like: boolean): Promise<boolean> {
    const session = await getLoginStatus();
    const uid = session?.profile?.userId;
    if (!uid || session?.isAnonymous) {
        return false;
    }
    const result = await requestJson('/song/like', {
        params: {
            id,
            uid,
            like: like ? 'true' : 'false',
            timestamp: Date.now()
        }
    });
    const ok = !!result && result.code === 200;
    if (ok) {
        neteaseLikeCache.set(String(id), { liked: like, at: Date.now() });
        neteaseLikeVersion += 1;
    }
    return ok;
}

function getExtensionFromUrl(url: string): string {
    const match = url.match(/\.([a-z0-9]+)(\?|$)/i);
    if (!match) {
        return 'mp3';
    }
    const ext = match[1].toLowerCase();
    if (ext === 'mflac') {
        return 'flac';
    }
    return ext;
}

export function formatDuration(seconds: number): string {
    if (!seconds) return '';
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatFileSize(bytes: number): string {
    if (!bytes) return '';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
    return (bytes / (1024 * 1024 * 1024)).toFixed(1) + ' GB';
}

// ------------------------------------------------------------------ cloud disk
// [NetEaseMusic] 音乐云盘：the user's own uploaded files. These are ordinary
// songs from the client's point of view (`simpleSong.songId` is a real song id,
// so lyrics and play URLs resolve through the regular endpoints) — the only
// cloud-specific call is the listing. Entries with `songId === 0` are files
// NetEase failed to match; they still play (via the cloud URL endpoint) but have
// no lyrics, which is the one honest case where "云盘歌词显示不出来" is a
// server-side limitation rather than a bug.

export interface CloudSong {
    /** Cloud file id — what the listing is keyed on and what deletion needs. */
    songId: string;
    /** Matched catalogue id, '' when NetEase could not match the upload. */
    catalogId: string;
    name: string;
    artist: string;
    album: string;
    albumImg: string;
    /** Seconds. */
    duration: number;
    /** Bytes; 0 when the listing omits it. */
    size: number;
    /** True when the upload could not be matched (no lyrics / no metadata). */
    unmatched: boolean;
    /** Add time, ms since epoch; 0 when unknown. */
    addedAt: number;
    /** Normalised song shape the rest of the app consumes. */
    song: Song;
}

export interface CloudPage {
    songs: CloudSong[];
    total: number;
    offset: number;
    limit: number;
    hasMore: boolean;
    /** Bytes used / allowed on the disk. */
    used: number;
    capacity: number;
}

function normalizeCloudSong(item: any): CloudSong {
    const simple = item?.simpleSong || {};
    const songId = String(item?.songId ?? simple.songId ?? '');
    const catalogId = String(simple.songId ?? '');
    const song = normalizeSong(simple);
    // The listing names uploads by filename when unmatched; prefer that name so
    // the user recognises their file over a generic "未知歌曲".
    const name = String(item?.name || simple.name || song.name || '');
    const artist = song.singer && song.singer !== '未知歌手' ? song.singer : String(item?.artist || '');
    const matchedSong: Song = {
        ...song,
        mid: catalogId || songId,
        name,
        singer: artist,
        album: textField(item?.album) || song.album,
        albumImg: normalizeImageUrl(item?.cover || item?.simpleSong?.al?.picUrl || song.albumImg || ''),
        duration: Number(item?.dt || simple.dt || 0) / 1000 || song.duration
    };
    return {
        songId,
        catalogId,
        name,
        artist,
        album: matchedSong.album,
        albumImg: matchedSong.albumImg,
        duration: Number(item?.dt || simple.dt || 0) / 1000 || Number(simple.dt || 0) / 1000 || 0,
        size: Number(item?.fileSize || item?.size || 0),
        unmatched: !catalogId || catalogId === '0',
        addedAt: Number(item?.addTime || item?.createTime || 0),
        song: matchedSong
    };
}

/** One page of the user's cloud disk. Requires a logged-in session. */
export async function getCloudDisk(limit: number = 100, offset: number = 0): Promise<CloudPage> {
    const safeLimit = Math.max(1, Math.min(200, Number(limit || 100)));
    const safeOffset = Math.max(0, Number(offset || 0));
    const result = await requestJson('/cloud/list', {
        params: { limit: safeLimit, offset: safeOffset }
    });
    if (!result || Number(result.code) !== 200) {
        return { songs: [], total: 0, offset: safeOffset, limit: safeLimit, hasMore: false, used: 0, capacity: 0 };
    }
    const songs = Array.isArray(result.data) ? result.data.map(normalizeCloudSong) : [];
    const total = Number(result.count || songs.length || 0);
    return {
        songs,
        total,
        offset: safeOffset,
        limit: safeLimit,
        hasMore: !!result.hasMore || (safeOffset + songs.length) < total,
        used: Number(result.size || 0),
        capacity: Number(result.maxSize || 0)
    };
}

/** Delete an upload from the cloud disk. Irreversible; the caller confirms. */
export async function deleteCloudSong(songId: string): Promise<boolean> {
    if (!songId) return false;
    const result = await requestJson('/cloud/delete', { params: { id: songId } });
    return Number(result?.code) === 200;
}
