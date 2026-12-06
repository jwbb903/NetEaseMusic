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
import { musicDownloader, getLocalTrackDurations, saveLocalTrackDuration } from './musicService';
import * as db from './db';
import { imageSrc, stripExtension, AUDIO_EXT, IMAGE_EXT, META_EXT } from './localMusicShared';
import sixi from 'sixi';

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
    /** [2.1.33] Name of the playlist/album this file was downloaded as part of,
     *  read from the sidecar's `collection`. Empty for loose downloads. */
    playlist: string;
    /** The playlist's own cover (from its `.collection.json`), if saved. */
    playlistCover: string;
}

const CACHE_KEY = 'local_music_index_v1';

function parentDirOf(path: string): string {
    const slash = path.lastIndexOf('/');
    return slash > 0 ? path.slice(0, slash) : '';
}

/**
 * [1.0.97] Probe missing durations with `gst-discoverer-1.0 <file>` and parse
 * the `Duration: 0:04:12.345` line from its output. Serial on purpose — each
 * probe spawns a GStreamer process and the pen only has 256 MB of RAM. Runs
 * in the background; every resolved track is persisted and republished so an
 * open local-music page updates live. Skipped entirely when `Shell` is
 * unavailable (e.g. unit-test environments).
 */
let measuringDurations = false;
async function measureMissingDurations(list: LocalTrack[]): Promise<void> {
    if (measuringDurations) return;
    const shell = (sixi as any)?.Shell;
    if (!shell || typeof shell.exec !== 'function') return;
    const pending = list.filter((track) => !track.duration);
    if (!pending.length) return;
    measuringDurations = true;
    try {
        for (const track of pending) {
            // The index may have been rescanned mid-loop; re-check liveness.
            const current = tracks.find((item) => item.path === track.path);
            if (current && current.duration) continue;
            try {
                const output = String(await shell.exec(
                    `gst-discoverer-1.0 '${track.path.replace(/'/g, '')}' 2>/dev/null`
                ) || '');
                const match = output.match(/Duration:\s*(\d+):(\d{2}):(\d{2})\.\d+/);
                if (!match) continue;
                const seconds = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
                if (!(seconds > 0)) continue;
                if (current) {
                    current.duration = seconds;
                }
                void saveLocalTrackDuration(track.path, seconds);
                publish();
            } catch (error) {
                // Single-file probe failure is not fatal; keep going.
            }
        }
    } finally {
        measuringDurations = false;
    }
}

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
        // [2.1.33] `<name>.collection.json` manifests, keyed by the folder they
        // live in, so tracks under it can borrow the playlist cover.
        const manifests: Record<string, string> = {};
        files.forEach((file) => {
            if (file.isDirectory) return;
            if (IMAGE_EXT.test(file.path)) covers[stripExtension(file.path).toLowerCase()] = file.path;
            else if (/\.collection\.json$/i.test(file.path)) manifests[parentDirOf(file.path)] = file.path;
            else if (META_EXT.test(file.path)) metas[stripExtension(file.path).toLowerCase()] = file.path;
        });
        const playlistCovers: Record<string, string> = {};
        await Promise.all(Object.keys(manifests).map(async (dir) => {
            try {
                const manifest = await musicDownloader.readTrackMeta(manifests[dir]);
                if (manifest && manifest.name && manifest.cover) {
                    playlistCovers[String(manifest.name)] = imageSrc(String(manifest.cover));
                }
            } catch (error) {
                /* unreadable manifest: fall back to a track cover */
            }
        }));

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
            // Trim everywhere: filename-parsed artists like "Zella Day " broke
            // the artist drill-down's exact-match filter (the tap matched
            // nothing, so the unfiltered list stayed on screen).
            const parsedTitle = parts.length > 1 ? parts[0] : fallback;
            const parsedArtist = parts.length > 1 ? parts[1] : '';
            built.push({
                path: file.path,
                size: file.size,
                title: String((meta && meta.title) || parsedTitle).trim() || fallback,
                artist: (String((meta && meta.artist) || parsedArtist || '未知歌手')).trim() || '未知歌手',
                album: (String((meta && meta.album) || '未知专辑')).trim() || '未知专辑',
                cover: imageSrc(String((meta && meta.cover) || covers[base.toLowerCase()] || '')),
                // No sidecar duration means unknown. It used to guess
                // from the file size assuming 320 kbps, but pen downloads
                // are often 64 kbps, so a 4-minute track was listed as
                // 1 minute. A wrong number is worse than none: the real
                // value is written back the first time the track plays
                // (see `persistLocalDuration`).
                duration: Number((meta && meta.duration) || 0),
                format: ext.toUpperCase(),
                // [2.1.33] Playlist membership comes from the sidecar, never
                // from the folder name: a user may move or rename the folder
                // in the file manager and the grouping must survive that.
                playlist: String((meta && meta.collection && meta.collection.name) || '').trim(),
                playlistCover: playlistCovers[String((meta && meta.collection && meta.collection.name) || '').trim()] || ''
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
        // [1.0.97] Tracks still without a duration (downloaded elsewhere or
        // before the sidecar system) get measured in the background with
        // `gst-discoverer-1.0`, which is present in the pen firmware. Results
        // persist through `saveLocalTrackDuration`, so this is one-time work
        // per file and durations fill in progressively while the page is open.
        void measureMissingDurations(built);
        return tracks;
    } catch (error) {
        console.warn('[localMusicIndex] scan error:', String(error));
        return tracks;
    } finally {
        scanning = false;
    }
}

/**
 * [2.1.30] Remove deleted tracks from the in-memory index without touching
 * the filesystem.
 *
 * Deleting used to end in `refresh()` — a full walk of every music root plus
 * one sidecar read per song — which is what made "delete" feel frozen on the
 * pen's slow storage. The deleted files are already gone, so the only thing
 * the rescan could discover is the new list; building it here is O(N) in
 * memory and publishes immediately.
 */
export function dropTracks(paths: string[]): number {
    const gone = new Set(paths);
    const before = tracks.length;
    tracks = tracks.filter((t) => !gone.has(t.path));
    const removed = before - tracks.length;
    if (removed) {
        publish();
        void db.set(CACHE_KEY, tracks);
    }
    return removed;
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
