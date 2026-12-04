import { defineComponent } from 'vue';
import {
    CloudSong,
    Song,
    getCloudDisk,
    deleteCloudSong,
    getSongUrlInfo,
    getLyric,
    formatDuration,
    formatFileSize
} from '../utils/musicApi';
import { musicPlayer } from '../utils/musicPlayer';
import { musicDownloader, storage, getSongTapAction } from '../utils/musicService';
import { openDetailForSong } from '../utils/songTap';
import { getNeteaseSession } from '../utils/musicApi';
import { pageBodyHeight } from '../utils/viewport';

const NETEASE_QUALITY_KEY = 'netease_download_quality';
/** Design height minus the title bar; only used for the end-of-list test. */
// Height of the scroller body in design px; the 180/200 constants were
// measured on the 960×266 strip and mis-fire the end-of-list test on the
// taller 800×254 X3S panel.
const LIST_VIEWPORT_HEIGHT = pageBodyHeight();
const PAGE_SIZE = 100;

/**
 * 音乐云盘 — the user's own uploads.
 *
 * Play: `simpleSong.songId` is a normal catalogue id, so the standard play-URL
 * and lyric endpoints answer for it. Unmatched uploads (`songId === 0`) play
 * from the cloud URL endpoint but have no lyrics: that is a server-side fact,
 * not a bug, and the row says so instead of silently showing an empty lyric
 * page — which is what the "云盘歌词显示不出来" report was about.
 */
export default defineComponent({
    data() {
        return {
            $page: {} as FalconPage<{}>,
            songs: [] as CloudSong[],
            total: 0,
            offset: 0,
            hasMore: false,
            used: 0,
            capacity: 0,
            isLoading: false,
            isLoadingMore: false,
            errorText: '',
            statusText: '',
            deleteMode: false,
            pendingDelete: null as CloudSong | null,
            loggedIn: false,
            lastLoadMoreAt: 0
        };
    },
    async mounted() {
        await this.reload();
    },
    methods: {
        formatDuration,
        formatFileSize,
        usageText(): string {
            if (!this.capacity) return '';
            return formatFileSize(this.used) + ' / ' + formatFileSize(this.capacity);
        },
        async reload() {
            this.errorText = '';
            this.songs = [];
            this.offset = 0;
            await this.load(false);
        },
        async load(append: boolean) {
            const session = await getNeteaseSession();
            this.loggedIn = !!(session && session.cookie);
            if (!this.loggedIn) {
                this.errorText = '云盘需要登录后查看';
                return;
            }
            if (this.isLoading || this.isLoadingMore) return;
            this.isLoading = !append;
            this.isLoadingMore = append;
            try {
                const page = await getCloudDisk(PAGE_SIZE, append ? this.offset : 0);
                if (append) {
                    // De-dupe by cloud id: the listing may repeat a file across pages.
                    const seen = new Set(this.songs.map((item) => item.songId));
                    this.songs = this.songs.concat(page.songs.filter((item) => !seen.has(item.songId)));
                } else {
                    this.songs = page.songs;
                }
                this.total = page.total;
                this.offset = this.songs.length;
                this.hasMore = page.hasMore;
                this.used = page.used;
                this.capacity = page.capacity;
                if (!append && this.songs.length === 0) {
                    this.errorText = '';
                }
            } catch (error) {
                console.warn('[neteaseCloud] load error:', String(error));
                if (!append) this.errorText = '云盘加载失败，请稍后重试';
            } finally {
                this.isLoading = false;
                this.isLoadingMore = false;
            }
        },
        handleScroll(event: any) {
            if (!this.hasMore || this.isLoadingMore || !this.songs.length) return;
            const contentHeight = Number(event?.contentSize?.height || 0);
            const offsetY = Number(event?.contentOffset?.y || 0);
            if (!contentHeight || contentHeight - (offsetY + LIST_VIEWPORT_HEIGHT) > 160) return;
            const now = Date.now();
            if (now - this.lastLoadMoreAt < 700) return;
            this.lastLoadMoreAt = now;
            void this.load(true);
        },
        async playSong(item: CloudSong, index: number) {
            if (this.deleteMode) {
                this.pendingDelete = item;
                return;
            }
            // [FIX 2.1.6] Honour the 「点击歌曲」 setting (every other list does):
            // 'detail' opens the song page without starting playback.
            if (getSongTapAction() === 'detail') {
                openDetailForSong(item.song, { contextType: 'cloud' } as any);
                return;
            }
            try {
                const quality = Number(await storage.get(NETEASE_QUALITY_KEY)) || 5;
                const id = item.catalogId || item.songId;
                const info = await getSongUrlInfo(id, quality, 'netease', false);
                if (!info || !info.url) {
                    this.showStatus('无法获取播放链接（云盘文件可能已失效）');
                    return;
                }
                // Lyrics only exist for matched uploads; for the rest skip the
                // request instead of waiting on an empty answer.
                const lyric = item.unmatched ? '' : await getLyric(id, 'netease');
                const track = buildStreamTrack(item.song, info.url, lyric, (info as any).fallbackUrls, info.sourceId);
                const queue = this.songs.map((entry) => buildStreamTrack(entry.song, '', ''));
                queue[index] = track;
                musicPlayer.setPlaylist(queue as any[], track.path);
                await musicPlayer.play(track as any);
                if (item.unmatched) {
                    this.showStatus('这个文件没有歌词（云盘未匹配到曲库）');
                }
            } catch (error) {
                console.warn('[neteaseCloud] play error:', String(error));
                this.showStatus('播放失败');
            }
        },
        async downloadSong(item: CloudSong) {
            if (!item.catalogId) {
                this.showStatus('未匹配的云盘文件无法下载');
                return;
            }
            const quality = Number(await storage.get(NETEASE_QUALITY_KEY)) || 5;
            musicDownloader.enqueue({
                mid: item.catalogId,
                name: item.name,
                singer: item.artist || '未知歌手',
                album: item.album,
                cover: item.albumImg,
                duration: item.duration,
                quality
            });
            this.showStatus('已加入下载队列');
        },
        enterDeleteMode() {
            this.deleteMode = true;
        },
        cancelDeleteMode() {
            this.deleteMode = false;
            this.pendingDelete = null;
        },
        cancelDelete() {
            this.pendingDelete = null;
        },
        async confirmDelete() {
            const item = this.pendingDelete;
            this.pendingDelete = null;
            if (!item) return;
            try {
                const ok = await deleteCloudSong(item.songId);
                if (ok) {
                    this.songs = this.songs.filter((entry) => entry.songId !== item.songId);
                    this.total = Math.max(0, this.total - 1);
                    this.showStatus('已从云盘删除');
                } else {
                    this.showStatus('删除失败');
                }
            } catch (error) {
                this.showStatus('删除失败');
            }
        },
        showStatus(text: string) {
            this.statusText = text;
            if ((this as any)._statusTimer) clearTimeout((this as any)._statusTimer);
            (this as any)._statusTimer = setTimeout(() => { this.statusText = ''; }, 1800);
        },
        goBack() {
            $falcon.back();
        }
    }
});

/** Same track shape the album/playlist pages build, so the player sees no
 *  difference between a cloud song and a catalogue one (and `sourceId` keeps
 *  the listening-history report working). */
/** Same shape the album page builds for stream playback. `sourceId` is the
 *  official play-record key from the song-url response; without it the listen
 *  is never credited to 听歌记录. */
function buildStreamTrack(song: Song, url: string, lyric: string, streamFallbackUrls?: string[], sourceId?: string) {
    return {
        name: song.name,
        path: 'netease:' + song.mid,
        streamUrl: url,
        streamFallbackUrls: streamFallbackUrls || [],
        forceStandardStream: Number(song.fee || 0) === 8,
        size: 0,
        artist: song.singer,
        alias: song.subtitle || '',
        cover: song.albumImg,
        lyricText: lyric || '',
        sourceId: sourceId || song.sourceId || '',
        duration: song.duration || 0,
        sourceType: 'stream' as const
    };
}
