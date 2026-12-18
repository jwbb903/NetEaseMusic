import sixi from 'sixi';
import { getSongUrlInfo, getLyric, getLyricBundle, getSongDetail, SongUrlInfo } from './musicApi';
import * as db from './db';
import { AUDIO_EXT, META_EXT, stripExtension } from './localMusicShared';

export type DownloadStage = 'prepare' | 'audio' | 'lyric' | 'cover' | 'done';

export interface DownloadTask {
    mid: string;
    name: string;
    singer: string;
    quality: number;
    qualityName: string;
    status: 'pending' | 'downloading' | 'completed' | 'error' | 'paused';
    progress: number;
    stage?: DownloadStage;
    stageText?: string;
    error?: string;
    savedPath?: string;
    coverPath?: string;
    /** `<base>.json` sidecar with album/artist metadata. */
    metaPath?: string;
    lyricSaved?: boolean;
    /** Human-readable payload size, e.g. "9.4 MB". */
    sizeText?: string;
    /** Wall-clock timing, used to derive the average transfer speed. */
    startedAt?: number;
    finishedAt?: number;
    speedText?: string;
    /** 1-based position while waiting in the batch queue. */
    queuePosition?: number;
    /** [2.1.31] When the task was registered; the downloads page orders
     * same-status rows by this (newest first). */
    enqueuedAt?: number;
}

/** [2.1.33] A set of tracks downloaded together and kept together on disk. */
export interface DownloadCollection {
    /** `playlist` | `album` — decides the parent folder name. */
    type: 'playlist' | 'album';
    id: string;
    name: string;
    /** NetEase CDN url of the playlist/album cover, saved next to the tracks. */
    cover?: string;
    /** Track count at enqueue time, written into the manifest. */
    count?: number;
}

export interface DownloadOptions {
    mid: string;
    name: string;
    singer: string;
    quality: number;
    cover?: string;
    /** Written into the sidecar so the local library can group by album. */
    album?: string;
    albumId?: string;
    duration?: number;
    /** [2.1.33] Where this download belongs. Set by the playlist / album page
     *  when the user downloads a whole collection: the files then land in a
     *  `<music dir>/歌单/<name>/` (or `专辑/`) subfolder next to the cover and a
     *  `<name>.collection.json` manifest, and the per-track sidecar records the
     *  membership so the local library can group by playlist. */
    collection?: DownloadCollection;
    onProgress?: (progress: number) => void;
    onComplete?: (path: string) => void;
    onError?: (error: string) => void;
}

/** [2.1.36] Persisted form of a queued download (no callbacks). */
export interface SavedDownload {
    mid: string;
    name: string;
    singer: string;
    quality: number;
    cover?: string;
    album?: string;
    albumId?: string;
    duration?: number;
    collection?: DownloadCollection;
}

/** Where the pending queue is stored so it survives an app restart. */
const DOWNLOAD_QUEUE_KEY = 'download_queue';

/** [2.1.42] Task ids whose "已完成" row the user cleared with 清除已完成.
 *  `clearFinished()` used to drop them from the in-memory map only, while
 *  `restoreFromDisk()` rebuilds one `disk:<path>` task per audio file on every
 *  cold start — so the rows came straight back after a restart (PStore ticket
 *  2026-12-08: 下载管理中清除已完成的记录后，退出重进应用还是会照旧显示).
 *  Both the live task id and `disk:<path>` are remembered, because the task id
 *  of an active download is the song id while the restored one is the path. */
const CLEARED_TASKS_KEY = 'download_cleared_tasks';
const CLEARED_TASKS_MAX = 500;

/** Where downloads land. `MUSIC_DIR` is a `let` (not `const`) so the user can
 *  point the downloader at a different folder: every use site below reads the
 *  variable at call time, so changing it takes effect for the next download
 *  without touching any of them. */
const DEFAULT_MUSIC_DIR = '/userdisk/Music';
const MUSIC_DIR_KEY = 'music_download_dir';
let MUSIC_DIR = DEFAULT_MUSIC_DIR;

/** [1.0.99] 下载布局开关：true = 每首歌一个独立文件夹（音频/.lrc/.json 在
 *  一起，目录清爽）；false = 全部平铺在下载目录下。持久化，本地音乐扫描
 *  （递归）两种布局都认。 */
const FOLDER_MODE_KEY = 'music_download_folder_mode';
let FOLDER_PER_SONG = true;

/** [2.0.0] 点击歌曲的行为，两种操控方式（设置页可切换）：
 *  - 'play'（默认）：点击歌曲直接播放（队列跟随当前列表）；
 *  - 'detail'：点击歌曲打开详情页（不自动播放），由用户在详情页选播放。
 *  长按永远打开详情页，不受此设置影响。 */
const TAP_ACTION_KEY = 'song_tap_action';
export type SongTapAction = 'play' | 'detail';
let SONG_TAP_ACTION: SongTapAction = 'play';

/** [2.1.42] Truthiness for persisted booleans. `!!saved` turned the strings
 *  `'false'` / `'0'` (possible if the file was written by an older build or by
 *  hand) into `true`. */
function parseBool(value: any, fallback: boolean): boolean {
    if (value === true || value === 1 || value === 'true' || value === '1') return true;
    if (value === false || value === 0 || value === 'false' || value === '0') return false;
    return fallback;
}

export function getSongTapAction(): SongTapAction {
    return SONG_TAP_ACTION;
}

export async function setSongTapAction(value: SongTapAction): Promise<void> {
    SONG_TAP_ACTION = value === 'detail' ? 'detail' : 'play';
    try {
        await storage.set(TAP_ACTION_KEY, SONG_TAP_ACTION);
    } catch (error) {
        console.warn('[MusicDownloader] tap action persist failed:', error);
    }
}

export function getFolderPerSong(): boolean {
    return FOLDER_PER_SONG;
}

/** [2.1.33] Parent folder name for a collection download. Kept Chinese so it
 *  reads naturally next to the user's own folders in the file manager. */
export function collectionRootFolder(type: DownloadCollection['type']): string {
    return `${getMusicDir()}/${type === 'album' ? '专辑' : '歌单'}`;
}

/** `<music>/歌单/<name>` for a playlist, `<music>/专辑/<name>` for an album. */
export function collectionFolder(collection: DownloadCollection): string {
    return `${collectionRootFolder(collection.type)}/${musicDownloader.sanitizeFileName(collection.name)}`;
}

const COLLECTION_MANIFEST_SUFFIX = '.collection.json';

/**
 * Write `<folder>/<name>.collection.json` and pull the cover down as
 * `<folder>/cover.<ext>`. Idempotent: 600 songs of one playlist all call this
 * and only the first one does the work; the manifest records the intended
 * track count so a half-finished download can be told apart from a complete
 * one. The local-music scan treats the cover as the folder's artwork.
 */
async function ensureCollectionManifest(collection: DownloadCollection, folder: string): Promise<void> {
    const key = `${collection.type}:${collection.id}`;
    if (collectionManifests.has(key)) return;
    collectionManifests.add(key);
    try {
        const manifestPath = `${folder}/${musicDownloader.sanitizeFileName(collection.name)}${COLLECTION_MANIFEST_SUFFIX}`;
        if (shellInstance.fileExists && await shellInstance.fileExists(manifestPath)) return;
        let coverPath = '';
        if (collection.cover) {
            const ext = musicDownloader.getCoverExtension(collection.cover);
            const target = `${folder}/cover.${ext}`;
            try {
                const response = await shellInstance.httpDownload({
                    method: 'GET',
                    url: collection.cover,
                    filePath: target,
                    followLocation: true,
                    timeout: 60,
                    connectTimeout: 10
                });
                if (response && response.filePath === target && response.status >= 200 && response.status < 400) {
                    coverPath = target;
                }
            } catch (error) {
                /* cover is optional */
            }
        }
        await shellInstance.writeFile({
            path: manifestPath,
            content: JSON.stringify({
                type: collection.type,
                id: collection.id,
                name: collection.name,
                cover: coverPath,
                count: Number(collection.count || 0),
                savedAt: Date.now()
            })
        });
    } catch (error) {
        // Let a later track retry if the manifest did not get written.
        collectionManifests.delete(key);
        console.log('[MusicDownloader] collection manifest error:', error);
    }
}

const collectionManifests = new Set<string>();

export async function setFolderPerSong(value: boolean): Promise<void> {
    FOLDER_PER_SONG = !!value;
    try {
        const saved = await storage.set(FOLDER_MODE_KEY, FOLDER_PER_SONG);
        if (!saved) console.warn('[MusicDownloader] persist folder mode failed (write returned false)');
    } catch (error) {
        console.warn('[MusicDownloader] persist folder mode failed:', String(error));
    }
}

/** Folders offered in 设置 → 下载目录. All are writable by the app. */
export const MUSIC_DIR_CHOICES = [
    '/userdisk/Music',
    '/userdisk/Favorite/netease/music',
    '/userdisk/Download/music'
];

export function getMusicDir(): string {
    return MUSIC_DIR;
}

export async function setMusicDir(dir: string): Promise<void> {
    const target = MUSIC_DIR_CHOICES.indexOf(dir) >= 0 ? dir : DEFAULT_MUSIC_DIR;
    MUSIC_DIR = target;
    try {
        const saved = await storage.set(MUSIC_DIR_KEY, target);
        if (!saved) console.warn('[MusicDownloader] persist dir failed (write returned false)');
    } catch (error) {
        console.warn('[MusicDownloader] persist dir failed:', String(error));
    }
    try {
        if (shellInstance) await shellInstance.makeDirs(target);
    } catch (error) {
        console.warn('[MusicDownloader] makeDirs failed:', String(error));
    }
}

const LOCAL_DURATIONS_KEY = 'local_track_durations';

/** Remember how long a local file really is.
 *
 *  The native library has no tag reader and `readFile()` only returns text, so
 *  the only way to learn a local file's length is to play it — the player reports
 *  it. Kept as one map instead of per-file sidecars so it also covers files
 *  downloaded before sidecars existed. */
export async function saveLocalTrackDuration(path: string, seconds: number): Promise<void> {
    const total = Math.round(Number(seconds || 0));
    if (!path || total <= 0) return;
    try {
        await saveLocalTrackDurations({ [path]: total });
    } catch (e) {
        console.warn('[musicService] saveLocalTrackDuration error:', String(e));
    }
}

/** [2.1.42] Serialise the read-modify-write of the duration map. Two tracks
 *  finishing close together used to read the same old map and the later write
 *  dropped the other track's new duration. */
let durationWriteChain: Promise<void> = Promise.resolve();

/** [2.1.34] Persist several measured durations with ONE read and ONE write of
 *  the duration map. The per-track version read, parsed, re-serialised and
 *  rewrote the whole map once per song, so a 600-song library with no sidecar
 *  durations did 1200 file operations during the background probe. */
export function saveLocalTrackDurations(entries: Record<string, number>): Promise<void> {
    const batch = entries || {};
    durationWriteChain = durationWriteChain.then(
        () => writeLocalTrackDurations(batch),
        () => writeLocalTrackDurations(batch)
    );
    return durationWriteChain;
}

async function writeLocalTrackDurations(entries: Record<string, number>): Promise<void> {
    const keys = Object.keys(entries || {}).filter((path) => path && Math.round(Number(entries[path] || 0)) > 0);
    if (!keys.length) return;
    try {
        const raw = await storage.get(LOCAL_DURATIONS_KEY);
        const map = (raw && typeof raw === 'object') ? raw : {};
        let changed = false;
        keys.forEach((path) => {
            const total = Math.round(Number(entries[path] || 0));
            if (Math.abs(Number(map[path] || 0) - total) < 1) return;
            map[path] = total;
            changed = true;
        });
        if (changed) await storage.set(LOCAL_DURATIONS_KEY, map);
    } catch (e) {
        console.warn('[musicService] saveLocalTrackDurations error:', String(e));
    }
}

export async function getLocalTrackDurations(): Promise<Record<string, number>> {
    try {
        const raw = await storage.get(LOCAL_DURATIONS_KEY);
        return (raw && typeof raw === 'object') ? raw : {};
    } catch (e) {
        return {};
    }
}
const shellInstance = (sixi as any).Shell;

/** [2.1.32] Download concurrency is user-selectable now. The old fixed value
 *  of 3 was measured on X7 as "4+ made the audio pipeline stutter", but that
 *  was with the default output path; with `$falcon.soundPlayer` handing the
 *  stream to the native sink the headroom is larger, and users with a stable
 *  Wi-Fi / a big batch explicitly asked for more. Each active download is one
 *  native thread doing its own segmented transfer, so this multiplies fast:
 *  10 × 4 segments = 40 sockets. That is the real ceiling, not the pen's CPU. */
export const DOWNLOAD_CONCURRENCY_CHOICES = [1, 2, 3, 4, 5, 6, 8, 10];
const CONCURRENCY_KEY = 'download_concurrency';
const DEFAULT_CONCURRENCY = 3;
let downloadConcurrency: number = DEFAULT_CONCURRENCY;

export function getDownloadConcurrency(): number {
    return downloadConcurrency;
}

/** Called once at startup (and by the settings page) to hydrate the value. */
export async function loadDownloadConcurrency(): Promise<number> {
    try {
        const saved = await db.get<any>(`settings_${CONCURRENCY_KEY}`);
        const n = Number(saved);
        if (DOWNLOAD_CONCURRENCY_CHOICES.indexOf(n) >= 0) downloadConcurrency = n;
    } catch (e) {
        /* keep default */
    }
    return downloadConcurrency;
}

export async function saveDownloadConcurrency(value: number): Promise<number> {
    const n = DOWNLOAD_CONCURRENCY_CHOICES.indexOf(Number(value)) >= 0 ? Number(value) : DEFAULT_CONCURRENCY;
    downloadConcurrency = n;
    try {
        await db.set(`settings_${CONCURRENCY_KEY}`, n);
    } catch (e) {
        /* non-fatal */
    }
    // Raising the limit must start the queued items right away instead of
    // waiting for the next completion to free a slot.
    musicDownloader.pump();
    return n;
}

class MusicDownloader {
    private initialized: boolean = false;

    /** [2.1.42] Settings are read from disk once. `init()` used to re-read them
     *  every time it ran, which could overwrite a value the user had just
     *  changed (it raced with a pending write). */
    private settingsLoaded: boolean = false;

    /** [2.1.42] Concurrent lazy `init()` calls share one promise; before this,
     *  two callers could both pass the `initialized` guard and run the disk scan
     *  and queue restore twice. */
    private initPromise: Promise<void> | null = null;
    private tasks: Map<string, DownloadTask> = new Map();
    private listeners: Map<string, Function[]> = new Map();
    /** Batch queue. [2.1.29] Up to `getDownloadConcurrency()` run at once (it
     *  used to be strictly serial, which is what "多首同时下载" asked for).
     *  [2.1.32] The ceiling is user-selectable (1–10, default 3) — see
     *  `saveDownloadConcurrency`. Each `httpDownload` is its own native thread
     *  plus its own multi-connection segmented transfer. */
    private queue: DownloadOptions[] = [];
    private draining: boolean = false;
    private active: number = 0;

    /** [2.1.36] True while the user has pressed 停止. The queue survives (in
     *  memory and on disk) but `drain()` refuses to start anything, so
     *  reopening the app restores the list exactly as it was left. */
    private stopped: boolean = false;

    /** Serialised form of a queued download. `DownloadOptions` carries three
     *  callbacks that cannot survive a restart — and are not needed to, since
     *  the downloads page re-reads `tasks` rather than relying on them. */
    private serializableQueue(): SavedDownload[] {
        return this.queue.map((item) => ({
            mid: item.mid,
            name: item.name,
            singer: item.singer,
            quality: item.quality,
            cover: item.cover,
            album: item.album,
            albumId: item.albumId,
            duration: item.duration,
            collection: item.collection
        }));
    }

    /** Write the pending list so a restart can rebuild it. Fire-and-forget:
     *  a failed write must never block a download. */
    private persistQueue(): void {
        const payload = { stopped: this.stopped, items: this.serializableQueue() };
        void db.set(DOWNLOAD_QUEUE_KEY, payload).catch(() => { /* non-fatal */ });
    }

    /** Re-queue whatever the previous session left pending.
     *
     *  Public so `app.js` can run it at startup: without that the queue would
     *  only come back once the user opened 下载管理, and an interrupted batch
     *  would sit still until then. Idempotent — `init()` calls it again after
     *  the disk scan and the `tasks.has` guard skips what is already there. */
    async restoreQueue(): Promise<void> {
        let saved: any = null;
        try {
            saved = await db.get<any>(DOWNLOAD_QUEUE_KEY);
        } catch (error) {
            return;
        }
        const items: SavedDownload[] = Array.isArray(saved?.items) ? saved.items : [];
        if (!items.length) {
            this.stopped = !!saved?.stopped;
            return;
        }
        this.stopped = !!saved?.stopped;
        let restored = 0;
        for (const item of items) {
            if (!item || !item.mid) continue;
            if (this.tasks.has(item.mid)) continue;
            const options: DownloadOptions = {
                mid: item.mid,
                name: item.name || '',
                singer: item.singer || '',
                quality: Number(item.quality || 0),
                cover: item.cover,
                album: item.album,
                albumId: item.albumId,
                duration: item.duration,
                collection: item.collection
            };
            this.tasks.set(item.mid, {
                mid: item.mid,
                name: options.name,
                singer: options.singer,
                quality: options.quality,
                qualityName: '',
                status: this.stopped ? 'paused' : 'pending',
                progress: 0,
                stage: 'prepare',
                stageText: this.stopped ? '已停止' : '等待中',
                lyricSaved: false,
                queuePosition: this.queue.length + 1,
                enqueuedAt: Date.now()
            });
            this.queue.push(options);
            restored += 1;
        }
        if (restored) {
            console.log('[MusicDownloader] restored', restored, 'queued downloads');
            this._notify('queueChanged', restored);
            if (!this.stopped) void this.drain();
        }
    }

    /** [2.1.36] Stop every download: abort the transfers already running and
     *  hold the rest of the queue. Nothing is lost — 继续 resumes them. */
    async stopAll(): Promise<number> {
        this.stopped = true;
        const running = Array.from(this.tasks.values()).filter((task) => task.status === 'downloading');
        for (const task of running) {
            this.updateTask(task.mid, { status: 'paused', stageText: '正在停止', speedText: '' });
        }
        for (const item of this.queue) {
            const task = this.tasks.get(item.mid);
            if (task && task.status === 'pending') {
                this.updateTask(item.mid, { status: 'paused', stageText: '已停止', queuePosition: undefined });
            }
        }
        this.persistQueue();
        this._notify('queueChanged', running.length);
        if (shellInstance && typeof shellInstance.cancelDownload === 'function') {
            await Promise.all(running.flatMap((task) => [
                shellInstance.cancelDownload({ downloadId: task.mid }).catch(() => { /* already finished */ }),
                shellInstance.cancelDownload({ downloadId: task.mid + '#cover' }).catch(() => { /* no cover in flight */ })
            ]));
        }
        return running.length;
    }

    /** [2.1.36] Resume everything that `stopAll` parked. */
    resumeAll(): number {
        this.stopped = false;
        let resumed = 0;
        const pending: DownloadOptions[] = [];
        // Rebuild the queue from the paused rows, keeping the original order.
        for (const task of Array.from(this.tasks.values())) {
            if (task.status !== 'paused') continue;
            const options = this.optionsFor(task.mid);
            if (!options) {
                // A paused row restored from disk whose payload we still hold in
                // `queue` — reuse that entry rather than dropping the task.
                continue;
            }
            pending.push(options);
        }
        for (const options of pending) {
            if (!this.queue.some((item) => item.mid === options.mid)) {
                this.queue.push(options);
            }
            this.updateTask(options.mid, { status: 'pending', stageText: '等待中' });
            resumed += 1;
        }
        this.queue.forEach((item, index) => {
            const task = this.tasks.get(item.mid);
            if (task && task.status === 'pending') task.queuePosition = index + 1;
        });
        this.persistQueue();
        this._notify('queueChanged', resumed);
        if (resumed) void this.drain();
        return resumed;
    }

    /** Stop a single task: abort it if running, drop it from the queue otherwise. */
    async cancelTask(mid: string): Promise<boolean> {
        const task = this.tasks.get(mid);
        if (!task) return false;
        const wasRunning = task.status === 'downloading';
        this.queue = this.queue.filter((item) => item.mid !== mid);
        this.queue.forEach((item, index) => {
            const queued = this.tasks.get(item.mid);
            if (queued && queued.status === 'pending') queued.queuePosition = index + 1;
        });
        if (wasRunning) {
            this.updateTask(mid, { status: 'paused', stageText: '正在停止', speedText: '' });
            if (shellInstance && typeof shellInstance.cancelDownload === 'function') {
                await Promise.all([
                    shellInstance.cancelDownload({ downloadId: mid }).catch(() => { /* already done */ }),
                    shellInstance.cancelDownload({ downloadId: mid + '#cover' }).catch(() => { /* none */ })
                ]);
            }
        } else {
            this.tasks.delete(mid);
        }
        this.persistQueue();
        this._notify('queueChanged', 1);
        return true;
    }

    /** [2.1.36] Options of the transfers currently in flight. `drain()` shifts
     *  them off `queue`, so without this a 停止 during an active transfer would
     *  leave a `paused` row that 继续 could never restart (no options left). */
    private activeOptions: Map<string, DownloadOptions> = new Map();

    /** Mids the user asked to resume while their abort was still in flight. The
     *  worker's completion handler re-queues them once the slot is free. */
    private pendingResume: Set<string> = new Set();

    /** The queue entry for a task, if we still have it (needed by resumeAll). */
    private optionsFor(mid: string): DownloadOptions | null {
        return this.activeOptions.get(mid) || this.queueOptionsFor(mid);
    }

    private queueOptionsFor(mid: string): DownloadOptions | null {
        return this.queue.find((item) => item.mid === mid) || null;
    }

    /** [2.1.36] Resume one stopped task. */
    resumeTask(mid: string): boolean {
        const task = this.tasks.get(mid);
        if (!task || task.status !== 'paused') return false;
        this.stopped = false;
        // The abort may still be winding down; drain()'s completion handler
        // picks the task up again through `pendingResume`.
        if (this.activeOptions.has(mid)) {
            this.pendingResume.add(mid);
            return true;
        }
        const options = this.optionsFor(mid);
        if (!options) return false;
        if (!this.queue.some((item) => item.mid === mid)) this.queue.push(options);
        this.updateTask(mid, { status: 'pending', progress: 0, stage: 'prepare' });
        this.queue.forEach((item, index) => {
            const queued = this.tasks.get(item.mid);
            if (queued && queued.status === 'pending') queued.queuePosition = index + 1;
        });
        this.persistQueue();
        this._notify('queueChanged', 1);
        void this.drain();
        return true;
    }

    isStopped(): boolean {
        return this.stopped;
    }

    /** Public so the settings page can top the queue up after raising the limit. */
    pump(): void {
        void this.drain();
    }

    /**
     * [NetEaseMusic 2.1.38] Load only the persisted download settings.
     *
     * `init()` used to be the only thing that read these back, but it is a lazy
     * getter that no page calls at startup — it only runs from `download()`,
     * `getAllLocalFiles()`, `scanMusicLibrary()` and `deleteMusic()`. So on a
     * cold start `getMusicDir()` / `getFolderPerSong()` / `getSongTapAction()`
     * returned the hard-coded defaults until the user happened to download or
     * delete something: the settings page showed the wrong folder, and a song
     * tapped in the local list opened the detail page (or played) according to
     * the default rather than the saved choice.
     *
     * This is deliberately separate from `init()` so `app.js onLaunch` can
     * restore the three settings without paying for the full music-library
     * scan that `init()` performs. Idempotent and cheap.
     */
    async loadSettings(): Promise<void> {
        if (!shellInstance) return;
        if (this.settingsLoaded) return;
        // `Shell.initialize` is a *sync* native method that returns `true`
        // (JSShell.cpp `SetProtoMethod("initialize")`), so it has no
        // `.catch` — chaining one threw `TypeError: not a function` here and
        // aborted the whole `loadSettings()` before any setting was read
        // (so 2.1.42/2.1.43 still booted with the hard-coded defaults).
        try {
            await shellInstance.initialize();
        } catch (error) {
            /* keep going: the reads below fall back to the defaults */
            console.warn('[MusicDownloader] initialize failed:', String(error));
        }
        try {
            const saved = await storage.get(MUSIC_DIR_KEY);
            if (saved && MUSIC_DIR_CHOICES.indexOf(String(saved)) >= 0) {
                MUSIC_DIR = String(saved);
            }
        } catch (error) {
            console.warn('[MusicDownloader] load music dir failed:', String(error));
        }
        try {
            const savedMode = await storage.get(FOLDER_MODE_KEY);
            if (savedMode !== undefined && savedMode !== null) {
                FOLDER_PER_SONG = parseBool(savedMode, FOLDER_PER_SONG);
            }
        } catch (error) {
            console.warn('[MusicDownloader] load folder mode failed:', String(error));
        }
        try {
            const savedTap = await storage.get(TAP_ACTION_KEY);
            if (savedTap === 'play' || savedTap === 'detail') {
                SONG_TAP_ACTION = savedTap;
            }
        } catch (error) {
            console.warn('[MusicDownloader] load tap action failed:', String(error));
        }
        this.settingsLoaded = true;
    }

    async init() {
        if (this.initialized) return;
        if (this.initPromise) return this.initPromise;
        this.initPromise = (async () => {
            try {
                if (shellInstance) {
                    await this.loadSettings();
                    await shellInstance.makeDirs(MUSIC_DIR);
                    console.log('[MusicDownloader] initialized, music dir:', MUSIC_DIR);
                }
            } catch (e) {
                console.warn('[MusicDownloader] init error:', String(e));
            }

            this.initialized = true;
            await this.restoreFromDisk();
            await this.restoreQueue();
        })();
        try {
            await this.initPromise;
        } finally {
            this.initPromise = null;
        }
    }

    /**
     * Rebuild the task list from what is actually on disk.
     *
     * `tasks` is an in-memory Map filled only by downloads started in this
     * session, so after a restart 下载管理 showed nothing at all — no rows to
     * play, and nothing to delete. The disk is the source of truth: every audio
     * file in the music tree becomes a completed task, with its name and artist
     * read back from the `.json` sidecar written at download time.
     */
    private async restoreFromDisk() {
        if (!shellInstance) return;
        let entries: { name: string; path: string; size: number; isDirectory: boolean }[] = [];
        try {
            entries = await this.getAllLocalFiles();
        } catch (error) {
            console.log('[MusicDownloader] restore scan failed:', error);
            return;
        }
        const audio = entries.filter((entry) => !entry.isDirectory
            && /\.(mp3|flac|m4a|wav|aac|ogg|opus)$/i.test(entry.name));
        const cleared = await this.loadCleared();
        for (const file of audio) {
            const mid = 'disk:' + file.path;
            if (this.tasks.has(mid)) continue;
            if (cleared.has(mid)) continue;
            const stem = file.path.replace(/\.[^.]+$/, '');
            let name = '';
            let singer = '';
            let album = '';
            let coverPath = '';
            try {
                const raw = await shellInstance.readFile(stem + '.json');
                if (raw) {
                    const meta = JSON.parse(String(raw));
                    name = String(meta.name || meta.title || '');
                    singer = String(meta.singer || meta.artist || '');
                    album = String(meta.album || '');
                    coverPath = String(meta.cover || '');
                }
            } catch (error) {
                /* sidecar missing or unreadable — fall back to the file name */
            }
            if (!name) {
                const base = file.name.replace(/\.[^.]+$/, '');
                const parts = base.split(' - ');
                if (parts.length > 1) {
                    singer = parts[0];
                    name = parts.slice(1).join(' - ');
                } else {
                    name = base;
                }
            }
            let lyricSaved = false;
            try {
                lyricSaved = !!(await shellInstance.fileExists(stem + '.lrc'));
            } catch (error) {
                lyricSaved = false;
            }
            const megabytes = Number(file.size || 0) / 1024 / 1024;
            this.tasks.set(mid, {
                mid,
                name,
                singer,
                album,
                coverPath,
                quality: 0,
                qualityName: '本地',
                status: 'completed',
                progress: 100,
                savedPath: file.path,
                lyricSaved,
                sizeText: megabytes >= 0.1 ? megabytes.toFixed(1) + ' MB' : ''
            } as DownloadTask);
        }
        if (audio.length) {
            console.log('[MusicDownloader] restored', audio.length, 'completed tasks from disk');
            this._notify('taskUpdated', null);
        }
    }

    /** Public: the collection folder name goes through the same scrub. */
    sanitizeFileName(name: string): string {
        return name
            .replace(/[<>:"/\\|?*]/g, '_')
            .replace(/\s+/g, ' ')
            .trim()
            .substring(0, 100);
    }

    private getStageText(stage?: DownloadStage): string {
        if (stage === 'prepare') return '准备下载';
        if (stage === 'audio') return '下载歌曲';
        if (stage === 'lyric') return '保存歌词';
        if (stage === 'cover') return '下载封面';
        if (stage === 'done') return '下载完成';
        return '';
    }

    getCoverExtension(url: string): string {
        const cleanUrl = String(url || '').split('?')[0];
        const match = cleanUrl.match(/\.([a-zA-Z0-9]+)$/);
        const ext = (match?.[1] || 'jpg').toLowerCase();
        if (ext === 'jpeg') {
            return 'jpg';
        }
        if (['jpg', 'png', 'webp', 'gif', 'bmp'].includes(ext)) {
            return ext;
        }
        return 'jpg';
    }

    /** Queue a download and return immediately.
     *
     *  The task shows up as `pending` straight away so the download manager page
     *  can list a whole playlist before the first byte moves. */
    enqueue(options: DownloadOptions): void {
        const existing = this.tasks.get(options.mid);
        if (existing && (existing.status === 'downloading' || existing.status === 'pending')) {
            return;
        }
        // Asking for a new download is an explicit "go", so it lifts a previous 停止.
        this.stopped = false;
        this.tasks.set(options.mid, {
            mid: options.mid,
            name: options.name,
            singer: options.singer,
            quality: options.quality,
            qualityName: '',
            status: 'pending',
            progress: 0,
            stage: 'prepare',
            stageText: '等待中',
            lyricSaved: false,
            queuePosition: this.queue.length + 1,
            enqueuedAt: Date.now()
        });
        this.queue.push(options);
        this._notify('taskUpdated', this.tasks.get(options.mid));
        this.persistQueue();
        void this.drain();
    }

    /** Queue many tracks at once (playlist / album / artist 全部下载). */
    enqueueAll(list: DownloadOptions[]): number {
        let added = 0;
        for (const item of list) {
            const existing = this.tasks.get(item.mid);
            if (existing && (existing.status === 'downloading' || existing.status === 'pending' || existing.status === 'completed')) {
                continue;
            }
            this.enqueue(item);
            added += 1;
        }
        return added;
    }

    private async drain(): Promise<void> {
        if (this.stopped) return;
        // Fan out: one worker per free slot, each pulling the next queued item
        // until the queue is empty. The first call spawns the workers; later
        // calls (from enqueue) only top up slots that have freed up.
        while (this.active < downloadConcurrency && this.queue.length) {
            const next = this.queue.shift()!;
            const task = this.tasks.get(next.mid);
            if (task) {
                task.queuePosition = 0;
                this._notify('taskUpdated', task);
            }
            this.queue.forEach((item, index) => {
                const queued = this.tasks.get(item.mid);
                if (queued && queued.status === 'pending') {
                    queued.queuePosition = index + 1;
                    this._notify('taskUpdated', queued);
                }
            });
            this.active += 1;
            this.draining = true;
            this.activeOptions.set(next.mid, next);
            this.persistQueue();
            void this.download(next)
                .catch(() => { /* download() already recorded the failure */ })
                .then(() => {
                    this.active -= 1;
                    this.activeOptions.delete(next.mid);
                    // A 继续 pressed while this transfer was aborting: requeue it
                    // now that the slot and the options are free again.
                    if (this.pendingResume.delete(next.mid)) {
                        const options = this.queueOptionsFor(next.mid);
                        if (options && !this.queue.some((item) => item.mid === next.mid)) {
                            this.queue.push(options);
                        }
                        const resumed = this.tasks.get(next.mid);
                        if (resumed) {
                            resumed.status = 'pending';
                            resumed.progress = 0;
                        }
                    }
                    if (this.queue.length && !this.stopped) {
                        void this.drain();
                    } else if (this.active === 0) {
                        this.draining = false;
                    }
                    this.persistQueue();
                });
        }
    }

    /** Drop everything that has not started yet. */
    clearQueue(): number {
        const dropped = this.queue.length;
        for (const item of this.queue) {
            const task = this.tasks.get(item.mid);
            if (task && task.status === 'pending') {
                this.tasks.delete(item.mid);
            }
        }
        this.queue = [];
        this._notify('queueChanged', dropped);
        this.persistQueue();
        return dropped;
    }

    isBusy(): boolean {
        return this.draining || this.queue.length > 0;
    }

    getQueueLength(): number {
        return this.queue.length;
    }

    /** Aggregate counters for the download manager header. */
    getStats(): { total: number; done: number; failed: number; active: number; queued: number } {
        let done = 0, failed = 0, active = 0, queued = 0;
        for (const task of this.tasks.values()) {
            if (task.status === 'completed') done += 1;
            else if (task.status === 'error') failed += 1;
            else if (task.status === 'downloading') active += 1;
            else queued += 1;
        }
        return { total: this.tasks.size, done, failed, active, queued };
    }

    clearFinished(): number {
        let removed = 0;
        const ids: string[] = [];
        for (const [mid, task] of Array.from(this.tasks.entries())) {
            if (task.status === 'completed' || task.status === 'error') {
                this.tasks.delete(mid);
                ids.push(mid);
                if (task.savedPath) ids.push('disk:' + task.savedPath);
                removed += 1;
            }
        }
        if (removed) {
            void this.rememberCleared(ids);
            this._notify('queueChanged', removed);
        }
        return removed;
    }

    private cleared: Set<string> | null = null;
    private clearedPromise: Promise<Set<string>> | null = null;

    private loadCleared(): Promise<Set<string>> {
        if (this.cleared) return Promise.resolve(this.cleared);
        if (this.clearedPromise) return this.clearedPromise;
        this.clearedPromise = (async () => {
            let ids: string[] = [];
            try {
                const saved = await storage.get(CLEARED_TASKS_KEY);
                if (Array.isArray(saved)) ids = saved.map((value: any) => String(value));
            } catch (error) {
                /* treat as empty — worst case the cleared rows come back once */
            }
            this.cleared = new Set(ids);
            this.clearedPromise = null;
            return this.cleared;
        })();
        return this.clearedPromise;
    }

    private persistCleared(): void {
        if (!this.cleared) return;
        const ids = Array.from(this.cleared).slice(-CLEARED_TASKS_MAX);
        this.cleared = new Set(ids);
        void storage.set(CLEARED_TASKS_KEY, ids).catch(() => { /* non-fatal */ });
    }

    private async rememberCleared(ids: string[]): Promise<void> {
        const set = await this.loadCleared();
        ids.forEach((id) => set.add(id));
        this.persistCleared();
    }

    private async forgetCleared(ids: string[]): Promise<void> {
        const set = await this.loadCleared();
        let changed = false;
        ids.forEach((id) => { if (set.delete(id)) changed = true; });
        if (changed) this.persistCleared();
    }

    private formatSize(bytes: number): string {
        if (!bytes || bytes <= 0) return '';
        if (bytes >= 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + ' MB';
        if (bytes >= 1024) return (bytes / 1024).toFixed(0) + ' KB';
        return bytes + ' B';
    }

    private formatSpeed(bytes: number, seconds: number): string {
        if (!bytes || !seconds || seconds <= 0) return '';
        const perSecond = bytes / seconds;
        if (perSecond >= 1024 * 1024) return (perSecond / 1024 / 1024).toFixed(1) + ' MB/s';
        return Math.max(1, Math.round(perSecond / 1024)) + ' KB/s';
    }

    async download(options: DownloadOptions): Promise<string> {
        await this.init();

        const { mid, name, singer, quality, cover, album, albumId, duration, collection, onProgress, onComplete, onError } = options;

        const existingTask = this.tasks.get(mid);
        if (existingTask && existingTask.status === 'downloading') {
            throw new Error('该歌曲正在下载中');
        }

        const task: DownloadTask = {
            mid,
            name,
            singer,
            quality,
            qualityName: '',
            status: 'pending',
            progress: 0,
            stage: 'prepare',
            stageText: this.getStageText('prepare'),
            lyricSaved: false,
            startedAt: Date.now()
        };
        this.tasks.set(mid, task);
        this._notify('taskUpdated', task);

        try {
            this.updateTask(mid, { status: 'downloading', progress: 5, stage: 'prepare' });
            onProgress && onProgress(5);

            const source = mid.startsWith('00') ? 'tencent' : 'netease';
            const urlInfo: SongUrlInfo | null = await getSongUrlInfo(mid, quality, source);
            if (!urlInfo || !urlInfo.url) {
                throw new Error('无法获取下载链接');
            }

            let coverUrl = cover || '';
            if (!coverUrl && source === 'netease') {
                const songDetail = await getSongDetail(mid);
                coverUrl = songDetail?.albumImg || '';
            }

            task.qualityName = urlInfo.quality;
            this.updateTask(mid, {
                qualityName: urlInfo.quality,
                progress: 15,
                stage: 'prepare',
                sizeText: urlInfo.size || ''
            });
            onProgress && onProgress(15);

            const finalName = urlInfo.songName || name;
            const finalSinger = urlInfo.singerName || singer;
            const safeName = this.sanitizeFileName(finalName);
            const safeSinger = this.sanitizeFileName(finalSinger);
            // [1.0.99] Layout toggle (设置 → 下载布局)：foldered (each song gets
            // its own folder holding the audio, .lrc and .json) or flat (all
            // files directly in MUSIC_DIR). The local-music scan walks
            // recursively, so both layouts are visible on the 本地音乐 page.
            const songStem = `${safeSinger} - ${safeName}`;
            // [2.1.33] Collection downloads (a whole playlist / album) land in their
            // own folder under `<music>/歌单` or `<music>/专辑`, with the cover and
            // a manifest beside the tracks, so the folder is self-describing and
            // the local library can offer it as one unit. Folder-per-song stays
            // honoured inside that folder.
            const collectionDir = collection ? collectionFolder(collection) : '';
            const parentDir = collectionDir || MUSIC_DIR;
            const baseFilePath = FOLDER_PER_SONG
                ? `${parentDir}/${songStem}/${songStem}`
                : `${parentDir}/${songStem}`;
            const filePath = `${baseFilePath}.${urlInfo.format}`;

            if (shellInstance) {
                try {
                    await shellInstance.makeDirs(FOLDER_PER_SONG ? `${parentDir}/${songStem}` : parentDir);
                } catch (error) {
                    console.log('[MusicDownloader] makeDirs error:', error);
                }
                if (collection) await ensureCollectionManifest(collection, parentDir);
            }

            console.log('[MusicDownloader] downloading to:', filePath);
            console.log('[MusicDownloader] url:', urlInfo.url);
            console.log('[MusicDownloader] quality:', urlInfo.quality, 'size:', urlInfo.size);

            if (shellInstance) {
                this.updateTask(mid, {
                    name: finalName,
                    singer: finalSinger,
                    progress: 30,
                    stage: 'audio'
                });
                onProgress && onProgress(30);

                const response = await shellInstance.httpDownload({
                    method: 'GET',
                    url: urlInfo.url,
                    filePath,
                    followLocation: true,
                    timeout: 300,
                    connectTimeout: 15,
                    // [2.1.36] Lets `stopAll` / `cancelTask` abort this transfer.
                    downloadId: mid
                });

                console.log('[MusicDownloader] download status:', response?.status);

                // [2.1.36] Stopped by the user. The native side already removed
                // the partial file; keep the row so 继续 can restart it and stay
                // out of the error path (a stop is not a failure).
                if (response && response.cancelled) {
                    this.updateTask(mid, {
                        status: 'paused',
                        progress: 0,
                        stage: 'prepare',
                        stageText: '已停止',
                        speedText: ''
                    });
                    return '';
                }

                if (response && response.filePath === filePath && response.status >= 200 && response.status < 400) {
                    // Two lyric files, one per consumer:
                    //   .lrc    plain line-level LRC — the pen's system player and
                    //           any third-party player read this one.
                    //   .nelrc  karaoke timeline (per-character timings) plus
                    //           translations — only this app understands it.
                    // Writing the karaoke text into `.lrc` made the system player
                    // show nothing at all, and writing plain text there cost this
                    // app the word-by-word animation.
                    const lrcPath = `${baseFilePath}.lrc`;
                    const richLrcPath = `${baseFilePath}.nelrc`;
                    let lyricSaved = false;
                    let coverPath = '';
                    this.updateTask(mid, { progress: 70, stage: 'lyric' });
                    onProgress && onProgress(70);

                    const lyricTask = (async () => {
                        try {
                            const bundle = await getLyricBundle(mid, source);
                            if (bundle.rich) {
                                await shellInstance.writeFile({
                                    path: richLrcPath,
                                    content: bundle.rich
                                });
                                lyricSaved = true;
                            }
                            if (bundle.plain) {
                                await shellInstance.writeFile({
                                    path: lrcPath,
                                    content: bundle.plain
                                });
                            }
                            console.log('[MusicDownloader] lyrics saved:', richLrcPath, lrcPath);
                        } catch (e) {
                            console.log('[MusicDownloader] lyric download failed:', e);
                        }
                    })();

                    const coverTask = (async () => {
                        if (!coverUrl) return;
                        try {
                            const coverExt = this.getCoverExtension(coverUrl);
                            const nextCoverPath = `${baseFilePath}.${coverExt}`;
                            const coverResponse = await shellInstance.httpDownload({
                                method: 'GET',
                                url: coverUrl,
                                filePath: nextCoverPath,
                                followLocation: true,
                                timeout: 120,
                                connectTimeout: 15,
                                // Cover gets its own token so stopping the song
                                // also stops a cover that is still in flight.
                                downloadId: mid + '#cover'
                            });
                            if (coverResponse && coverResponse.filePath === nextCoverPath && coverResponse.status >= 200 && coverResponse.status < 400) {
                                coverPath = nextCoverPath;
                            }
                        } catch (e) {
                            coverPath = '';
                            console.log('[MusicDownloader] cover download failed:', e);
                        }
                    })();

                    await Promise.all([lyricTask, coverTask]);

                    // Sidecar: the only way the local library can show album and
                    // artist groupings, since the native layer has no tag reader.
                    const metaPath = await this.writeTrackMeta(baseFilePath, {
                        mid,
                        title: finalName,
                        artist: finalSinger,
                        album: album || '',
                        albumId: albumId || '',
                        duration: Number(duration || 0),
                        cover: coverPath || '',
                        source,
                        quality: urlInfo.quality || '',
                        savedAt: Date.now(),
                        // [2.1.33] Membership in a downloaded collection, so the
                        // local library can list the playlist without having to
                        // walk the folder tree to infer it.
                        ...(collection ? {
                            collection: { type: collection.type, id: collection.id, name: collection.name }
                        } : {})
                    });

                    this.updateTask(mid, {
                        status: 'completed',
                        progress: 100,
                        stage: 'done',
                        savedPath: filePath,
                        coverPath,
                        metaPath,
                        lyricSaved,
                        finishedAt: Date.now(),
                        speedText: this.formatSpeed(
                            Number(urlInfo.sizeBytes || 0),
                            (Date.now() - Number(task.startedAt || Date.now())) / 1000
                        )
                    });
                    // A fresh download is an explicit "show me this again":
                    // forget any earlier 清除已完成 entry for it (both the task
                    // id and the disk-scan id the next cold start would use).
                    void this.forgetCleared([mid, 'disk:' + filePath]);
                    onProgress && onProgress(100);
                    onComplete && onComplete(filePath);
                    return filePath;
                }

                throw new Error('下载失败: HTTP ' + (response?.status ?? '未知'));
            }

            throw new Error('Shell 模块不可用');
        } catch (e: any) {
            console.log('[MusicDownloader] download error:', e);
            const errorMsg = e.message || String(e);
            // [2.1.36] A stop can also surface as a thrown error (the native
            // transfer aborts mid-flight). Keep the row paused instead of red.
            const current = this.tasks.get(mid);
            if (this.stopped || (current && current.status === 'paused')) {
                this.updateTask(mid, { status: 'paused', stageText: '已停止', speedText: '' });
                return '';
            }
            this.updateTask(mid, {
                status: 'error',
                error: errorMsg
            });
            onError && onError(errorMsg);
            throw e;
        }
    }

    private updateTask(mid: string, updates: Partial<DownloadTask>) {
        const task = this.tasks.get(mid);
        if (task) {
            Object.assign(task, updates);
            // `paused` wins over the stage text: a stopped transfer keeps its
            // stage (e.g. 'audio') but must read 已停止, not 下载歌曲.
            task.stageText = task.status === 'paused' ? '已停止' : this.getStageText(task.stage);
            this._notify('taskUpdated', task);
        }
    }

    getTask(mid: string): DownloadTask | undefined {
        return this.tasks.get(mid);
    }

    getAllTasks(): DownloadTask[] {
        return Array.from(this.tasks.values());
    }

    /**
     * Every file in the music directory, not just the audio ones.
     *
     * `getMusicLibrary` shells out to `find … *.mp3|*.flac|*.wav`, so the covers
     * and `.json` sidecars written at download time never appear in it — which is
     * why the local list had no artwork to show. `listDirectory` returns files
     * and directories with their real names.
     */
    async getAllLocalFiles(): Promise<{ name: string; path: string; size: number; isDirectory: boolean }[]> {
        await this.init();
        if (!shellInstance) return [];
        const listing = async (dir: string): Promise<any[]> => {
            try {
                const files = await shellInstance!.listDirectory(dir);
                return Array.isArray(files) ? files : [];
            } catch (error) {
                console.log('[MusicDownloader] listDirectory error:', dir, error);
                return [];
            }
        };
        try {
            // [1.0.99] Walk EVERY candidate download folder, not just the
            // currently-selected one. Downloads made under an earlier 下载目录
            // (or on another app version) used to vanish from 本地音乐 the
            // moment the setting changed — the scan now covers all three roots
            // plus the active dir, deduplicated.
            const roots: string[] = MUSIC_DIR_CHOICES.slice();
            if (roots.indexOf(MUSIC_DIR) < 0) roots.push(MUSIC_DIR);
            const result: { name: string; path: string; size: number; isDirectory: boolean }[] = [];
            const seenRoots = new Set<string>();
            const descend = async (entries: any[]) => {
                for (const file of entries) {
                    const isDirectory = String(file?.type || '') === 'directory';
                    result.push({
                        name: String(file?.name || ''),
                        path: String(file?.path || ''),
                        size: Number(file?.size || 0),
                        isDirectory
                    });
                    // Foldered downloads nest the audio one level down, so keep
                    // walking subdirectories.
                    if (isDirectory && file?.path) {
                        await descend(await listing(String(file.path)));
                    }
                }
            };
            for (const root of roots) {
                if (seenRoots.has(root)) continue;
                seenRoots.add(root);
                await descend(await listing(root));
            }
            return result;
        } catch (e) {
            console.log('[MusicDownloader] getAllLocalFiles error:', e);
            return [];
        }
    }

    /**
     * [2.1.34] Whole-library scan in ONE native call.
     *
     * `Shell.scanMusicLibrary(roots)` walks every root with opendir/stat (the
     * old `listDirectory` is a `popen("find")` per directory), pairs each audio
     * file with its `.json` sidecar by stem in the same folder, parses those
     * sidecars and the `<name>.collection.json` manifests in-process, and
     * returns `{ files, metas, manifests }`. Sidecars are keyed by the AUDIO
     * path, manifests by the directory they live in.
     *
     * Falls back to the per-directory JS walk when the native method is absent
     * (older `sixi` build); the shape is identical so callers do not care.
     */
    async scanMusicLibrary(): Promise<{
        files: { name: string; path: string; size: number; isDirectory: boolean }[];
        metas: Record<string, any>;
        manifests: Record<string, any>;
    }> {
        await this.init();
        const empty = { files: [] as { name: string; path: string; size: number; isDirectory: boolean }[], metas: {} as Record<string, any>, manifests: {} as Record<string, any> };
        if (!shellInstance) return empty;
        const shell: any = shellInstance;
        if (typeof shell.scanMusicLibrary !== 'function') {
            // Legacy path: same shape, built from the per-directory walk.
            const files = await this.getAllLocalFiles();
            const metas: Record<string, any> = {};
            const manifests: Record<string, any> = {};
            const byStem: Record<string, string> = {};
            files.forEach((file) => {
                if (file.isDirectory) return;
                if (META_EXT.test(file.path)) byStem[stripExtension(file.path).toLowerCase()] = file.path;
                else if (/\.collection\.json$/i.test(file.path)) {
                    const slash = file.path.lastIndexOf('/');
                    manifests[slash > 0 ? file.path.slice(0, slash) : ''] = file.path;
                }
            });
            await Promise.all(files.map(async (file) => {
                if (file.isDirectory || !AUDIO_EXT.test(file.path)) return;
                const metaPath = byStem[stripExtension(file.path).toLowerCase()];
                if (metaPath) metas[file.path] = await this.readTrackMeta(metaPath);
            }));
            await Promise.all(Object.keys(manifests).map(async (dir) => {
                manifests[dir] = await this.readTrackMeta(manifests[dir]);
            }));
            return { files, metas, manifests };
        }
        try {
            const roots: string[] = MUSIC_DIR_CHOICES.slice();
            if (roots.indexOf(MUSIC_DIR) < 0) roots.push(MUSIC_DIR);
            const result = await shell.scanMusicLibrary(roots);
            if (!result || !Array.isArray(result.files)) return empty;
            return {
                files: result.files.map((file: any) => ({
                    name: String(file?.name || ''),
                    path: String(file?.path || ''),
                    size: Number(file?.size || 0),
                    isDirectory: !!file?.isDirectory
                })),
                metas: result.metas && typeof result.metas === 'object' ? result.metas : {},
                manifests: result.manifests && typeof result.manifests === 'object' ? result.manifests : {}
            };
        } catch (error) {
            console.warn('[MusicDownloader] scanMusicLibrary failed, falling back:', String(error));
            return empty;
        }
    }

    /** Read a sidecar written next to a download, or null when absent. */
    async readTrackMeta(metaPath: string): Promise<any | null> {
        if (!shellInstance) return null;
        try {
            if (shellInstance.fileExists && !(await shellInstance.fileExists(metaPath))) return null;
            const raw = await shellInstance.readFile(metaPath);
            if (!raw) return null;
            return JSON.parse(String(raw));
        } catch (e) {
            return null;
        }
    }

    /**
     * Persist what the API already told us about a track.
     *
     * The native library has no tag reader (`listMusicFiles` only reports name,
     * path and size), so without this a downloaded file could never be grouped by
     * album or artist. Written next to the audio as `<base>.json`.
     */
    private async writeTrackMeta(basePath: string, meta: Record<string, any>): Promise<string> {
        if (!shellInstance) return '';
        const path = basePath + '.json';
        try {
            /* The native `writeFile` takes exactly ONE argument and asserts on
             * `info.Length() == 1` (`jsapi/src/Shell/JSShell.cpp:1843`), reading
             * `{path, content}` out of it. Calling it positionally threw
             * `ASSERT` on every download, and the exception was swallowed here —
             * which is why no `.json` sidecar ever reached the device and every
             * local track showed 未知专辑. */
            await shellInstance.writeFile({ path, content: JSON.stringify(meta) });
            return path;
        } catch (e) {
            console.log('[MusicDownloader] writeTrackMeta error:', e);
            return '';
        }
    }

    async deleteMusic(path: string): Promise<boolean> {
        await this.init();

        if (!shellInstance) return false;

        try {
            await shellInstance.removeFile(path);
            // [2.1.27] Every sidecar shares the audio file's stem. The download
            // step writes up to five of them — `.lrc`, `.nelrc`, `.json`,
            // `.<coverExt>` (jpg/png/webp, extension taken from the CDN URL)
            // — and the old cleanup only knew two, so deleting a song left the
            // cover and the karaoke lyric on disk. List the directory and drop
            // everything whose name starts with the stem (except the audio
            // itself, already gone). Falling back to a fixed extension list when
            // the listing fails keeps the old behaviour for the known names.
            const slash = path.lastIndexOf('/');
            const file = slash >= 0 ? path.slice(slash + 1) : path;
            const dot = file.lastIndexOf('.');
            const stem = dot > 0 ? file.slice(0, dot) : file;
            const prefix = slash >= 0 ? `${path.slice(0, slash)}/${stem}` : stem;
            // Only sidecar extensions. The song name may itself contain dots
            // (`A.mp3` next to `A.live.mp3`), so a bare "starts with stem."
            // match would eat the other song's files.
            //
            // [2.1.30] Probe the fixed sidecar names directly instead of listing
            // the directory. Listing is one readdir of the whole music folder
            // (hundreds of entries) PER deleted song; the probes are 8 tiny
            // independent stat calls that run concurrently, and a missing file
            // costs nothing. Interrupted segmented downloads leave
            // `<stem>.mp3.part0..N` next to the file, so those are swept too.
            const SIDE_EXT = ['lrc', 'nelrc', 'json', 'jpg', 'jpeg', 'png', 'webp'];
            await Promise.all(SIDE_EXT.map(async (ext) => {
                const sibling = `${prefix}.${ext}`;
                try {
                    if (await shellInstance.fileExists(sibling)) {
                        await shellInstance.removeFile(sibling);
                    }
                } catch (error) {
                    /* best effort */
                }
            }));
            await Promise.all([0, 1, 2, 3, 4, 5].map(async (i) => {
                const part = `${path}.part${i}`;
                try {
                    if (await shellInstance.fileExists(part)) {
                        await shellInstance.removeFile(part);
                    }
                } catch (error) {
                    /* best effort */
                }
            }));
            return true;
        } catch (e) {
            console.log('[MusicDownloader] deleteMusic error:', e);
            return false;
        }
    }

    /**
     * Delete a downloaded track by task id.
     *
     * Removes the audio file, its sidecar and its lyric, then drops the task from
     * the in-memory list so the page stops showing it. Tasks that never finished
     * have no `path`, so they are only un-listed.
     */
    async deleteTask(mid: string): Promise<boolean> {
        const task = this.tasks.get(mid);
        if (!task) return false;
        let removed = true;
        const path = String(task.savedPath || '');
        if (path) {
            removed = await this.deleteMusic(path);
        }
        this.tasks.delete(mid);
        this._notify('taskUpdated', task);
        return removed;
    }

    async deleteTasks(mids: string[]): Promise<number> {
        let done = 0;
        for (const mid of mids) {
            try {
                if (await this.deleteTask(mid)) done += 1;
            } catch (error) {
                console.log('[MusicDownloader] deleteTasks error:', error);
            }
        }
        return done;
    }

    on(event: string, callback: Function) {
        if (!this.listeners.has(event)) this.listeners.set(event, []);
        this.listeners.get(event)!.push(callback);
        return () => this.off(event, callback);
    }

    off(event: string, callback: Function) {
        const list = this.listeners.get(event);
        if (list) {
            const idx = list.indexOf(callback);
            if (idx !== -1) list.splice(idx, 1);
        }
    }

    _notify(event: string, data: any) {
        const list = this.listeners.get(event);
        if (list) list.forEach(cb => { try { cb(data); } catch (e) {} });
    }
}

export const musicDownloader = new MusicDownloader();

export const storage = {
    async get(key: string): Promise<any> {
        try {
            return await db.get<any>(`settings_${key}`);
        } catch (e) {
            return null;
        }
    },
    async set(key: string, value: any): Promise<boolean> {
        try {
            return await db.set(`settings_${key}`, value);
        } catch (e) {
            return false;
        }
    },
    async remove(key: string): Promise<boolean> {
        try {
            return await db.remove(`settings_${key}`);
        } catch (e) {
            return false;
        }
    }
};