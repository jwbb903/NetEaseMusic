import { defineComponent } from 'vue';
import { getCachedPlaylistDetailPage, getPlaylistDetailPage, getPlaylistTrackPage, PlaylistDetailPage, Song, getSongUrlInfo, getLyric, NETEASE_QUALITY_OPTIONS, removeSongsFromPlaylist } from '../utils/musicApi';
import { musicPlayer } from '../utils/musicPlayer';
import { storage, musicDownloader, getSongTapAction } from '../utils/musicService';
import { chunkRowsFor, reachedListEnd } from '../utils/listLayout';
import { openDetailForSong } from '../utils/songTap';
import { pageBodyHeight } from '../utils/viewport';

/** 234px band minus the playlist header; only used for the end-of-list test. */
// Height of the scroller body in design px; the 180/200 constants were
// measured on the 960×266 strip and mis-fire the end-of-list test on the
// taller 800×254 X3S panel.
const LIST_VIEWPORT_HEIGHT = pageBodyHeight();

// [RECOVERED] exact — function signature from bytecode
function buildStreamTrack(song: Song, url: string, lyric: string, sourceId?: string, streamFallbackUrls?: string[]) {
    // [RECOVERED] exact — forceStandardStream check from bytecode function d
    const forceStandardStream = Number(song.fee || 0) === 8;
    return {
        name: song.name,
        path: `netease:${song.mid}`,
        streamUrl: url,
        streamFallbackUrls: streamFallbackUrls || [],
        forceStandardStream,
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

const NETEASE_QUALITY_KEY = 'netease_download_quality';
const TRACK_PAGE_SIZE = 50;

export default defineComponent({
    data() {
        return {
            $page: {} as FalconPage<{ id?: string; name?: string }>,
            playlistId: '',
            playlistName: '',
            playlist: null as PlaylistDetailPage | null,
            songs: [] as Song[],
            nextOffset: 0,
            totalTracks: 0,
            hasMore: false,
            statusText: '',
            isLoading: false,
            isLoadingMore: false,
            isLoadingAll: false,
            playlistLoaded: false,
            autoLoadTimer: 0 as any,
            lastLoadMoreAt: 0,
            // [1.0.97] per-song download selection
            selectMode: false,
            selectedMids: [] as string[]
        };
    },
    async mounted() {
        this.playlistId = String(this.$page.options?.id || '');
        this.playlistName = this.$page.options?.name || '';
        await this.loadPlaylist();
    },
    computed: {
        qualityOptions() {
            return NETEASE_QUALITY_OPTIONS;
        },
        coverImage() {
            return this.playlist?.coverImgUrl || '';
        }
    },
    methods: {
        /** [FIX 2.0.1] 安装队列扩展器：播到队列末尾前自动按 50 首/页拉入歌单
         *  后续歌曲。之前队列只含已加载进页面的 ~100 首，600 首的大歌单播到
         *  第 100 首点下一曲就回绕到第 1 首。扩展返回的条目只有 netease:<mid>
         *  路径（无 URL），播放器在真正播放时按需解析，与点击直接播放一致。 */
        installQueueExtender() {
            const page = this;
            musicPlayer.setQueueExtender(async () => {
                if (!page.playlistId) return [];
                if (!page.hasMore || page.nextOffset >= page.totalTracks) return [];
                try {
                    const res = await getPlaylistTrackPage(page.playlistId, TRACK_PAGE_SIZE, page.nextOffset);
                    if (!res || !res.tracks.length) {
                        page.hasMore = false;
                        return [];
                    }
                    const detail: PlaylistDetailPage = {
                        ...(page.playlist as PlaylistDetailPage),
                        tracks: res.tracks,
                        trackOffset: res.offset,
                        trackLimit: res.limit,
                        totalTracks: res.total || page.totalTracks,
                        hasMoreTracks: res.hasMore
                    };
                    page.applyPlaylistPage(detail, true);
                    if (!res.hasMore) page.hasMore = false;
                    // Lazy entries: the player resolves netease:<mid> on play.
                    return res.tracks.map((item: Song) => buildStreamTrack(item, '', '', undefined, undefined));
                } catch (error) {
                    console.warn('[neteasePlaylist] queue extend error:', String(error));
                    return [];
                }
            });
        },
        /** Play the whole playlist from the top. */
        async playAll() {
            if (!this.songs.length) return;
            await this.playSong(this.songs[0]);
        },
        /** Batch-download EVERY song of the playlist: pages in the remaining
         *  tracks (the API returns 50 per call), showing progress, then enqueues
         *  all of them. Previously this only enqueued what was already on
         *  screen, so a 600-song playlist downloaded 50. */
        async downloadAll() {
            if (!this.playlistId) {
                this.showStatus('缺少歌单 ID');
                return;
            }
            if (this.isLoadingAll) return;
            this.isLoadingAll = true;
            try {
                // Drain the remaining pages into `songs` first.
                let guard = 0;
                while (this.hasMore && guard < 40) {
                    guard += 1;
                    this.showStatus(`正在加载全部歌曲 ${this.songs.length}/${this.totalTracks || '?'}`);
                    const page = await getPlaylistTrackPage(this.playlistId, TRACK_PAGE_SIZE, this.nextOffset);
                    if (!page) break;
                    const detail: PlaylistDetailPage = {
                        ...(this.playlist as PlaylistDetailPage),
                        tracks: page.tracks,
                        trackOffset: page.offset,
                        trackLimit: page.limit,
                        totalTracks: page.total || this.totalTracks,
                        hasMoreTracks: page.hasMore
                    };
                    this.applyPlaylistPage(detail, true);
                }
                if (!this.songs.length) {
                    this.showStatus('还没有加载到歌曲');
                    return;
                }
                const quality = Number(await storage.get('netease_download_quality') || 5);
                // [2.1.33] Keep the playlist together on disk: a `歌单/<name>/`
                // folder, its cover and a manifest, so the local library can
                // offer it as one unit. Only for whole-playlist downloads —
                // picking songs out of a playlist is a loose download.
                const collection = this.playlist ? {
                    type: 'playlist' as const,
                    id: this.playlistId,
                    name: this.playlistName || `歌单 ${this.playlistId}`,
                    cover: this.playlist.coverImgUrl || '',
                    count: this.songs.length
                } : undefined;
                const added = musicDownloader.enqueueAll(this.songs.map((song: Song) => ({
                    mid: song.mid,
                    name: song.name,
                    singer: song.singer,
                    quality,
                    cover: song.albumImg,
                    album: song.album,
                    albumId: song.albumId,
                    collection
                })));
                this.showStatus(added ? `已加入 ${added} 首到下载队列` : '这些歌曲已在队列或已下载');
            } catch (error) {
                this.showStatus('加载全部歌曲失败：' + String(error).slice(0, 40));
            } finally {
                this.isLoadingAll = false;
            }
        },
        /* ---- [1.0.97] per-song selection for downloads ---- */
        enterSelectMode() {
            if (!this.songs.length) {
                this.showStatus('还没有加载到歌曲');
                return;
            }
            this.selectMode = true;
            this.selectedMids = [];
        },
        exitSelectMode() {
            this.selectMode = false;
            this.selectedMids = [];
        },
        isSelected(song: Song) {
            return this.selectedMids.indexOf(song.mid) >= 0;
        },
        toggleSelected(song: Song) {
            const at = this.selectedMids.indexOf(song.mid);
            if (at >= 0) this.selectedMids.splice(at, 1);
            else this.selectedMids.push(song.mid);
        },
        selectAllSongs() {
            if (this.selectedMids.length >= this.songs.length) {
                this.selectedMids = [];
                return;
            }
            this.selectedMids = this.songs.map((song: Song) => song.mid);
        },
        /** [2.1.42] Remove the checked songs from this playlist. Only works
         *  for the logged-in user's own playlist — netease returns a non-200
         *  code otherwise, which `removeSongsFromPlaylist` turns into 0. */
        async removeSelected() {
            if (!this.selectedMids.length) {
                this.showStatus('先勾选要移除的歌曲');
                return;
            }
            if (!this.playlistId) {
                this.showStatus('缺少歌单 ID');
                return;
            }
            const count = await removeSongsFromPlaylist(this.playlistId, this.selectedMids);
            if (!count) {
                this.showStatus('移除失败（只能修改自己的歌单）');
                return;
            }
            const gone = new Set(this.selectedMids.map((id: string) => String(id)));
            this.songs = this.songs.filter((song: Song) => !gone.has(String(song.mid)));
            this.totalTracks = Math.max(0, this.totalTracks - count);
            this.exitSelectMode();
            this.showStatus(`已从歌单移除 ${count} 首`);
        },
        async downloadSelected() {
            if (!this.selectedMids.length) {
                this.showStatus('先勾选要下载的歌曲');
                return;
            }
            const picked = this.songs.filter((song: Song) => this.selectedMids.indexOf(song.mid) >= 0);
            const quality = Number(await storage.get('netease_download_quality') || 5);
            const added = musicDownloader.enqueueAll(picked.map((song: Song) => ({
                mid: song.mid,
                name: song.name,
                singer: song.singer,
                quality,
                cover: song.albumImg,
                album: song.album,
                albumId: song.albumId
            })));
            this.exitSelectMode();
            this.showStatus(added ? `已加入 ${added} 首到下载队列` : '这些歌曲已在队列或已下载');
        },
        showStatus(msg: string, duration = 2200) {
            this.statusText = msg;
            setTimeout(() => {
                if (this.statusText === msg) {
                    this.statusText = '';
                }
            }, duration);
        },
        applyPlaylistPage(detail: PlaylistDetailPage, append: boolean = false) {
            this.playlist = detail;
            this.playlistName = detail.name || this.playlistName;
            const nextSongs = append ? this.songs.concat(detail.tracks || []) : (detail.tracks || []);
            const seen = new Set<string>();
            this.songs = nextSongs.filter((song: Song) => {
                if (!song.mid || seen.has(song.mid)) return false;
                seen.add(song.mid);
                return true;
            });
            this.nextOffset = detail.trackOffset + (detail.tracks || []).length;
            this.totalTracks = detail.totalTracks || detail.trackCount || this.songs.length;
            this.hasMore = detail.hasMoreTracks && this.nextOffset < this.totalTracks;
            this.playlistLoaded = this.songs.length > 0;
        },
        async loadPlaylist() {
            if (!this.playlistId) {
                this.statusText = '缺少歌单 ID';
                return;
            }
            this.isLoading = true;
            this.statusText = '';
            try {
                const cached = await getCachedPlaylistDetailPage(this.playlistId);
                if (cached) {
                    this.applyPlaylistPage(cached);
                    this.isLoading = false;
                }
                const detail = await getPlaylistDetailPage(this.playlistId, TRACK_PAGE_SIZE, 0);
                if (!detail) {
                    this.statusText = cached ? '' : '歌单加载失败';
                    return;
                }
                this.applyPlaylistPage(detail);
                if (!this.songs.length) {
                    this.statusText = '歌单暂无歌曲';
                }
            } catch (error) {
                console.log('[neteasePlaylist] loadPlaylist error:', error);
                this.statusText = this.songs.length ? '' : '歌单加载失败';
            } finally {
                this.isLoading = false;
            }
        },
        async loadMore() {
            if (!this.hasMore || this.isLoadingMore || !this.playlistId) return;
            this.isLoadingMore = true;
            try {
                const page = await getPlaylistTrackPage(this.playlistId, TRACK_PAGE_SIZE, this.nextOffset);
                const detail: PlaylistDetailPage = {
                    ...(this.playlist as PlaylistDetailPage),
                    tracks: page.tracks,
                    trackOffset: page.offset,
                    trackLimit: page.limit,
                    totalTracks: page.total || this.totalTracks,
                    hasMoreTracks: page.hasMore
                };
                this.applyPlaylistPage(detail, true);
                if (!page.tracks.length) {
                    this.hasMore = false;
                }
            } catch (error) {
                console.log('[neteasePlaylist] loadMore error:', error);
                this.showStatus('加载更多失败');
            } finally {
                this.isLoadingMore = false;
            }
        },
        shouldLoadMore(event?: any): boolean {
            // Falcon's scroll event carries no viewport size (official scroller
            // docs: contentSize + contentOffset only) — see utils/listLayout.ts.
            return reachedListEnd(event, LIST_VIEWPORT_HEIGHT, 120);
        },
        /** Native end-of-list event: reliable when the scroll payload is thin. */
        onLoadMore() {
            if (!this.hasMore || this.isLoadingMore) return;
            this.loadMore();
        },
        /** Home-feed style rows of six cards. */
        songRows(): Song[][] {
            return chunkRowsFor(this.songs);
        },
        handleScroll(event?: any) {
            if (!this.hasMore || this.isLoadingMore || this.autoLoadTimer) return;
            const now = Date.now();
            if (now - this.lastLoadMoreAt < 700 || !this.shouldLoadMore(event)) return;
            this.autoLoadTimer = setTimeout(() => {
                this.autoLoadTimer = 0;
                this.lastLoadMoreAt = Date.now();
                this.loadMore();
            }, 120);
        },
        /** [PENMUSIC-PORT] autoPlay + pending-store deposit (see neteaseAlbum
         *  openSongDetail): navTo re-entry keeps stale $page.options, which is
         *  exactly the "进入专辑点歌还显示原来那首" bug. */
        /** [2.0.0] 点击歌曲按设置分流：直接播放（复用歌单播放链路）或打开详情页。 */
        async openSongDetail(song: Song) {
            if (getSongTapAction() === 'play') {
                await this.playSong(song);
                return;
            }
            openDetailForSong(song, {
                contextType: 'playlist',
                contextId: this.playlistId,
                contextName: this.playlistName,
                contextSongs: this.songs
            });
        },
        async getPlaybackQuality(): Promise<number> {
            const preferred = await storage.get(NETEASE_QUALITY_KEY);
            if (NETEASE_QUALITY_OPTIONS.some((item) => item.code === preferred)) {
                return preferred;
            }
            return 5;
        },
        async resolvePlayableInfo(song: Song) {
            // [FIXED] Bytecode (disasm/neteasePlaylist.txt 1683-1755, 87 bytes of
            // code) does a SINGLE await: this.getPlaybackQuality(), then
            //   i(song.mid, <quality>, 'netease', d(song))   ->  call 4
            // and returns { info, quality, usedFallback } when info && info.url.
            // There is NO quality fallback loop here either — 'buildQualityFallbacks'
            // does not exist in atoms/neteasePlaylist.txt (0 hits) nor anywhere in
            // the original .amr. I removed the same invented helper from
            // neteaseSongDetail.ts but missed this copy; the auditor caught it.
            // Note the bytecode's 4th argument is NOT the song object — it is
            // module-local `d` (disasm/neteasePlaylist.txt 797-813, 21 bytes):
            //   push_i8 8; Number(t.fee || 0); strict_eq; return
            // i.e. `song.fee === 8`, the NetEase VIP-track flag, passed as a boolean
            // so the resolver can ask for a usable (non-VIP-locked) URL. And
            // usedFallback is `push_1; lnot` = false — the url-lookup fallback flag,
            // not a quality comparison.
            const isVipTrack = Number(song.fee || 0) === 8;
            const preferredQuality = await this.getPlaybackQuality();
            const info = await getSongUrlInfo(song.mid, preferredQuality, 'netease', isVipTrack);
            if (info && info.url) {
                return {
                    info,
                    quality: preferredQuality,
                    usedFallback: !!info.usedFallback
                };
            }
            return null;
        },
        async playSong(song: Song) {
            try {
                const [resolved, lyric] = await Promise.all([
                    this.resolvePlayableInfo(song),
                    getLyric(song.mid, 'netease')
                ]);
                if (!resolved || !resolved.info || !resolved.info.url) {
                    this.showStatus('获取播放链接失败');
                    return;
                }
                // [RECOVERED] exact — map function from bytecode uses 5-parameter buildStreamTrack
                // [INFERRED] sourceId and fallbackUrls are properties present in the AMR's SongUrlInfo
                const info = resolved.info as any;
                const streamTracks = this.songs.map((item: Song) =>
                    buildStreamTrack(
                        item,
                        item.mid === song.mid ? resolved.info.url : '',
                        item.mid === song.mid ? lyric : '',
                        item.mid === song.mid ? info.sourceId : undefined,
                        item.mid === song.mid ? info.fallbackUrls : undefined
                    )
                );
                const currentTrack = buildStreamTrack(song, resolved.info.url, lyric, info.sourceId, info.fallbackUrls);
                musicPlayer.setPlaylist(streamTracks, currentTrack.path);
                // [FIX 2.0.1] 大歌单（600+ 首）队列分页续灌，见 installQueueExtender。
                this.installQueueExtender();
                const ok = await musicPlayer.play(currentTrack);
                if (ok) {
                    $falcon.navTo('fullscreenPlayer', { sourcePage: 'neteasePlaylist' });
                } else {
                    this.showStatus('播放失败');
                }
            } catch (error) {
                console.log('[neteasePlaylist] playSong error:', error);
                this.showStatus('播放异常');
            }
        }
    }
});
