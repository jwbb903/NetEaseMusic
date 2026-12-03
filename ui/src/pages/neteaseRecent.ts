/**
 * neteaseRecent — 「最近播放」, the account's time-ordered listening history.
 *
 * Reads the official `play-record/song/list`, so it shows the same history the
 * phone app does. The list only fills when plays are scrobbled — the scrobble
 * route writes the `startplay` log that feeds this list.
 *
 * Rows are PenMusic's SongRow shape (same as the hub), with "when" shown where
 * the hub shows the track number: a history is about time.
 */
import { defineComponent } from 'vue';
import { getNeteaseSession, getRecentSongs, RecentSong, Song } from '../utils/musicApi';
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
                this.entries = await getRecentSongs(100);
            } catch (error) {
                console.warn('[neteaseRecent] load failed:', String(error));
                this.errorText = '读取最近播放失败，请检查登录状态后重试';
                this.entries = [];
            } finally {
                this.isLoading = false;
            }
            // [FIX 2.0.3] Distinguish the three "no rows" outcomes — the old
            // wording ("还没有播放记录") also showed when the account WAS logged
            // in but both cloud endpoints failed/returned empty, which read as
            // "the app never uploads". Say which case it actually is.
            if (!this.entries.length && !this.errorText) {
                try {
                    const session = await getNeteaseSession();
                    if (!session?.cookie || session.isAnonymous) {
                        this.errorText = '未登录网易云，请先在「我的」页登录';
                    } else {
                        this.statusText = '云端暂无播放记录；刚听过的歌曲需要几分钟同步，可下拉刷新';
                    }
                } catch (_) { /* keep the generic empty wording */ }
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
            const queue = this.entries.filter((item) => !!item.song.mid).map((item) => item.song);
            const song = queue[index];
            if (!song) return;
            // [2.0.0] 「点击歌曲」= 打开详情页时，历史页也进详情（不自动播放）。
            if (getSongTapAction() === 'detail') {
                openDetailForSong(song, { contextType: 'recent', contextSongs: queue });
                return;
            }
            try {
                const tracks = queue.map(toPlayableTrack);
                musicPlayer.setPlaylist(tracks, `netease:${song.mid}`);
                await musicPlayer.play(tracks[index] as any, { playlistIndex: index });
            } catch (error) {
                console.warn('[neteaseRecent] play failed:', String(error));
                this.statusText = '播放失败，请重试';
            }
        }
    }
});
