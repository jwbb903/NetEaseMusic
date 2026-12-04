/**
 * Local listening history (replaces the cloud `play-record/song/list` call).
 *
 * [2.1.10] 「最近播放」 used to read NetEase's own play-record endpoint, which
 * needs a login, lags by minutes and shows nothing for local files / other
 * sources. It is now a purely local list: every track the player actually
 * starts is prepended here (newest first, one row per song, with a play
 * count) and persisted under `settings_<HISTORY_KEY>` through the shared
 * `storage` wrapper. No network, no login.
 */
import { storage } from './musicService';

const HISTORY_KEY = 'localRecentSongs';
const MAX_ENTRIES = 100;

export interface LocalRecentEntry {
    name: string;
    artist: string;
    /** `netease:<mid>` for streamed songs, a file path for local tracks. */
    path: string;
    cover: string;
    /** NetEase song id (sourceId) when known — lets the row open the detail page. */
    sourceId: string;
    sourceType: string;
    album?: string;
    /** Unix ms of the most recent play. */
    playedAt: number;
    playCount: number;
}

function sameSong(a: LocalRecentEntry, b: Partial<LocalRecentEntry>): boolean {
    if (a.sourceId && b.sourceId) return a.sourceId === b.sourceId;
    return a.path === b.path;
}

export async function getLocalRecentSongs(): Promise<LocalRecentEntry[]> {
    const list = await storage.get(HISTORY_KEY);
    return Array.isArray(list) ? list : [];
}

/** Records a play. Fire-and-forget: the caller does not await it. */
export function recordLocalPlay(track: any): void {
    try {
        if (!track || !track.path) return;
        const path = String(track.path || '');
        // Restore-on-launch replays the same track; still counts (it IS a play).
        const entry: Partial<LocalRecentEntry> = {
            name: String(track.name || ''),
            artist: String(track.artist || ''),
            path,
            cover: String(track.cover || ''),
            sourceId: String(track.sourceId || ''),
            sourceType: String(track.sourceType || ''),
            album: track.album ? String(track.album) : undefined,
            playedAt: Date.now(),
            playCount: 1
        };
        void (async () => {
            const list = await getLocalRecentSongs();
            const idx = list.findIndex((e) => sameSong(e, entry));
            if (idx >= 0) {
                const prev = list.splice(idx, 1)[0];
                entry.playCount = (Number(prev.playCount) || 1) + 1;
                if (!entry.cover) entry.cover = prev.cover;
                if (!entry.sourceId) entry.sourceId = prev.sourceId;
                if (!entry.album) entry.album = prev.album;
            }
            list.unshift(entry as LocalRecentEntry);
            await storage.set(HISTORY_KEY, list.slice(0, MAX_ENTRIES));
        })();
    } catch (_) { /* history is cosmetic */ }
}
