/**
 * Local-music index — built once at app startup, in the background.
 *
 * [PENMUSIC-PORT] Entering the local-music page used to walk the whole music
 * directory and read every sidecar on the spot, so each visit re-paid the full
 * scan cost on the pen's slow storage. PenMusic indexes the library once at
 * startup; the page then renders from memory instantly. This module owns the
 * scan:
 *
 *   - `ensureStartupScan()` — called from the hub page's `mounted()`, runs once
 *     per app launch (later calls while a scan is running are no-ops). It
 *     paints the cached list from the previous session immediately (persisted
 *     via `utils/db`) and refreshes it in place when the new scan lands.
 *   - `subscribe()` — page registers a callback; it is invoked after every
 *     scan so an open page updates live.
 *   - `refresh()` — explicit rescan (pull-to-refresh, post-download hooks).
 */
import { musicDownloader, getLocalTrackDurations } from './musicService';
import * as db from './db';
import { imageSrc, stripExtension, AUDIO_EXT, IMAGE_EXT, META_EXT } from './localMusicShared';

export interface LocalTrack {
    path: string;
    size: number;
    title: string;
    artist: string;
    album: string;
    /** Cover path written by the downloader, when it exists. */
    cover: string;
    duration: number;
    /** Extension, shown as the fallback badge when there is no cover. */
    format: string;
}

const CACHE_KEY = 'local_music_index_v1';

type Listener = (tracks: LocalTrack[]) => void;

let tracks: LocalTrack[] = [];
let scanning = false;
let startedOnce = false;
const listeners: Listener[] = [];

/** Last scan result (possibly the cache from the previous session). */
export function getTracks(): LocalTrack[] {
    return tracks;
}

export function isScanning(): boolean {
    return scanning;
}

export function subscribe(listener: Listener): () => void {
    listeners.push(listener);
    return () => {
        const idx = listeners.indexOf(listener);
        if (idx >= 0) listeners.splice(idx, 1);
    };
}

function publish(): void {
    for (const listener of listeners.slice()) {
        try {
            listener(tracks);
        } catch (error) {
            console.warn('[localMusicIndex] listener error:', String(error));
        }
    }
}

/** Paint the previous session's list before the scan finishes. */
async function loadCache(): Promise<void> {
    try {
        const cached = await db.get<LocalTrack[]>(CACHE_KEY);
        if (cached && cached.length && !tracks.length) {
            tracks = cached;
            publish();
        }
    } catch (error) {
        console.warn('[localMusicIndex] cache load failed:', String(error));
    }
}

/** One full walk of the music directories. Safe to run repeatedly. */
export async function refresh(): Promise<LocalTrack[]> {
    if (scanning) return tracks;
    scanning = true;
    try {
        const files = await musicDownloader.getAllLocalFiles();
        // Covers and sidecars are separate files; collect them first.
        const covers: Record<string, string> = {};
        const metas: Record<string, string> = {};
        files.forEach((file) => {
            if (file.isDirectory) return;
            if (IMAGE_EXT.test(file.path)) covers[stripExtension(file.path).toLowerCase()] = file.path;
            else if (META_EXT.test(file.path)) metas[stripExtension(file.path).toLowerCase()] = file.path;
        });

        const audio = files.filter((file) => !file.isDirectory && AUDIO_EXT.test(file.path));
        const built: LocalTrack[] = [];
        // Sidecars are small; read them in parallel rather than serially.
        const parsed = await Promise.all(audio.map((file) => {
            const metaPath = metas[stripExtension(file.path).toLowerCase()];
            return metaPath ? musicDownloader.readTrackMeta(metaPath) : Promise.resolve(null);
        }));

        audio.forEach((file, index) => {
            const base = stripExtension(file.path);
            const meta = parsed[index];
            const fallback = String(file.name || base).replace(/\.[^.]+$/, '');
            const parts = fallback.split(' - ');
            const ext = (file.path.match(/\.([^.]+)$/) || ['', ''])[1] || '';
            built.push({
                path: file.path,
                size: file.size,
                title: String((meta && meta.title) || (parts.length > 1 ? parts[0] : fallback)),
                artist: String((meta && meta.artist) || (parts.length > 1 ? parts[1] : '未知歌手')),
                album: String((meta && meta.album) || '未知专辑'),
                cover: imageSrc(String((meta && meta.cover) || covers[base.toLowerCase()] || '')),
                // No sidecar duration means unknown. It used to guess
                // from the file size assuming 320 kbps, but pen downloads
                // are often 64 kbps, so a 4-minute track was listed as
                // 1 minute. A wrong number is worse than none: the real
                // value is written back the first time the track plays
                // (see `persistLocalDuration`).
                duration: Number((meta && meta.duration) || 0),
                format: ext.toUpperCase()
            });
        });
        built.sort((a, b) => a.title.localeCompare(b.title));
        // Durations are measured the first time a track actually plays
        // (`saveLocalTrackDuration`), which retroactively fixes files that
        // were downloaded before any sidecar existed.
        const measured = await getLocalTrackDurations();
        built.forEach((track) => {
            if (!track.duration && measured[track.path]) {
                track.duration = Number(measured[track.path]);
            }
        });
        tracks = built;
        publish();
        void db.set(CACHE_KEY, built);
        return tracks;
    } catch (error) {
        console.warn('[localMusicIndex] scan error:', String(error));
        return tracks;
    } finally {
        scanning = false;
    }
}

/**
 * Startup hook: paint the cached list, then rescan once per launch. Called
 * from the hub page's `mounted()`; later calls are no-ops.
 */
export function ensureStartupScan(): void {
    if (startedOnce) return;
    startedOnce = true;
    void (async () => {
        await loadCache();
        await refresh();
    })();
}
