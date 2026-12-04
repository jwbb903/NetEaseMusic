/**
 * neteaseRecent — 「最近播放」, the device's own time-ordered listening history.
 *
 * [2.1.10] Reads the LOCAL listening history (utils/localHistory.ts) instead of
 * the cloud play-record list: no login, no lag, includes local files.
 *
 * Rows are PenMusic's SongRow shape (same as the hub), with "when" shown where
 * the hub shows the track number: a history is about time.
 */
import { defineComponent } from 'vue';
import { RecentSong, Song } from '../utils/musicApi';
import { getLocalRecentSongs, LocalRecentEntry } from '../utils/localHistory';
import { musicPlayer } from '../utils/musicPlayer';
import { getSongTapAction } from '../utils/musicService';
import { openDetailForSong } from '../utils/songTap';

/** Song -> player queue entry, the same shape the hub builds so the queue panel
 *  shows identical fields wherever playback started. The URL is resolved when
 *  the track is played (`netease:<mid>`), not up front for the whole list. */
function toPlayableTrack(song: Song) {
    return {
        name: song.name,
        path: `netease:${song.mid}`,
        size: 0,
        artist: song.singer,
        cover: song.albumImg,
        sourceType: 'stream' as const
    };
}

export default defineComponent({
    data() {
        return {
            $page: {} as FalconPage<{}>,
            entries: [] as RecentSong[],
            isLoading: false,
            errorText: '',
            statusText: '',
            currentMid: '',
            playerHandler: null as any
        };
    },
    async mounted() {
        // Highlight the row that is playing, same as the hub.
        this.playerHandler = (state: any) => {
            const mid = String((state && state.currentTrack && state.currentTrack.sourceId) || '');
            if (mid !== this.currentMid) this.currentMid = mid;
        };
        musicPlayer.on('stateChanged', this.playerHandler);
        this.currentMid = String((musicPlayer.getState().currentTrack || {}).sourceId || '');
        await this.reload();
    },
    beforeDestroy() {
        if (this.playerHandler) {
            musicPlayer.off('stateChanged', this.playerHandler);
            this.playerHandler = null;
        }
    },
    methods: {
        goBack() {
            $falcon.back();
        },
        async reload() {
            this.errorText = '';
            this.statusText = '';
            this.isLoading = true;
            try {
                // [2.1.10] Local history only — no cloud request, no login needed.
                // Streams resolve their URL when played (`netease:<mid>`); local
                // files keep their path so the player opens them directly.
                const list = await getLocalRecentSongs();
                this.entries = list.map((entry) => ({
                    song: {
                        mid: entry.sourceId || entry.path,
                        name: entry.name,
                        singer: entry.artist,
                        albumImg: entry.cover,
                        album: entry.album || '',
                        path: entry.sourceType === 'local' ? entry.path : ''
                    } as unknown as Song,
                    playedAt: entry.playedAt,
                    playCount: entry.playCount
                } as RecentSong));
            } catch (error) {
                console.warn('[neteaseRecent] load failed:', String(error));
                this.errorText = '读取最近播放失败';
                this.entries = [];
            } finally {
                this.isLoading = false;
            }
            if (!this.entries.length && !this.errorText) {
                this.statusText = '还没有播放记录，听过的歌曲会自动出现在这里';
            }
        },
        isCurrent(entry: RecentSong): boolean {
            return !!this.currentMid && entry.song.mid === this.currentMid;
        },
        /** "14:32" today / "昨天 14:32" / "3 天前" / "11-20". Compact: the row is short. */
        whenLabel(entry: RecentSong): string {
            const ms = Number(entry.playedAt || 0);
            if (!ms) return '';
            const d = new Date(ms);
            const now = new Date();
            const day = (x: Date) => Math.floor(new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime() / 86400000);
            const diff = day(now) - day(d);
            const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
            if (diff === 0) return hm;
            if (diff === 1) return '昨天 ' + hm;
            if (diff < 7) return diff + ' 天前';
            return (d.getMonth() + 1) + '-' + String(d.getDate()).padStart(2, '0');
        },
        playCountLabel(entry: RecentSong): string {
            return entry.playCount > 1 ? entry.playCount + ' 次' : '';
        },
        async playEntry(entry: RecentSong, index: number) {
            const song = this.entries[index] ? (this.entries[index] as any).song : null;
            const raw = this.entries[index] ? (this.entries[index] as any) : null;
            if (!song) return;
            // [2.0.0] 「点击歌曲」= 打开详情页时，历史页也进详情（不自动播放）。
            if (getSongTapAction() === 'detail' && song.mid && String(song.mid).indexOf('/') < 0) {
                openDetailForSong(song, { contextType: 'recent', contextSongs: this.entries.map((e) => e.song) });
                return;
            }
            try {
                const tracks = this.entries.map((item) => toPlayableTrack(item.song));
                const isLocal = !!(raw && raw.song && raw.song.path);
                if (isLocal) {
                    // Local file: play by path, queue is the whole history.
                    musicPlayer.setPlaylist(this.entries.map((item) => ({
                        name: item.song.name, artist: item.song.singer, path: (item as any).song.path || `netease:${item.song.mid}`,
                        size: 0, cover: item.song.albumImg, sourceType: ((item as any).song.path ? 'local' : 'stream') as any
                    })) as any[], (song as any).path);
                    await musicPlayer.play({ name: song.name, artist: song.singer, path: (song as any).path, size: 0, cover: song.albumImg, sourceType: 'local' } as any);
                } else {
                    musicPlayer.setPlaylist(tracks, `netease:${song.mid}`);
                    await musicPlayer.play(tracks[index] as any, { playlistIndex: index });
                }
            } catch (error) {
                console.warn('[neteaseRecent] play failed:', String(error));
                this.statusText = '播放失败，请重试';
            }
        }
    }
});
