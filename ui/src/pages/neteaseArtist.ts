import { defineComponent } from 'vue';
import { ArtistSummary, AlbumSummary, Song, getArtistDetailPage, getArtistSongPage, getArtistAlbums, formatDuration } from '../utils/musicApi';
import { chunkRowsFor, reachedListEnd } from '../utils/listLayout';
import { getSongTapAction } from '../utils/musicService';
import { setPendingSongDetail } from '../utils/songDetailNav';
import { playSongFromList, openDetailForSong } from '../utils/songTap';
import { pageBodyHeight } from '../utils/viewport';

/** 234px band minus the artist header; only used for the end-of-list test. */
// Height of the scroller body in design px; the 180/200 constants were
// measured on the 960×266 strip and mis-fire the end-of-list test on the
// taller 800×254 X3S panel.
const LIST_VIEWPORT_HEIGHT = pageBodyHeight();

export default defineComponent({
    data() {
        return {
            $page: {} as FalconPage<{ id?: string; name?: string }>,
            artistId: '',
            artistName: '',
            artist: null as ArtistSummary | null,
            hotSongs: [] as Song[],
            songs: [] as Song[],
            albums: [] as AlbumSummary[],
            totalSongs: 0,
            offset: 0,
            hasMore: false,
            isLoading: false,
            isLoadingMore: false,
            statusText: '',
            autoLoadTimer: 0 as any,
            lastLoadMoreAt: 0
        };
    },
    async mounted() {
        this.artistId = String(this.$page.options?.id || '');
        this.artistName = this.$page.options?.name || '';
        await this.loadArtist();
    },
    methods: {
        formatDuration,
        /** Albums by this artist, loaded after the song list is already visible. */
        async loadAlbums() {
            if (!this.artistName) return;
            try {
                const albums = await getArtistAlbums(this.artistId, this.artistName, 24);
                this.albums = albums;
            } catch (error) {
                console.log('[neteaseArtist] loadAlbums error:', error);
            }
        },
        /** Rows of six album cards, matching the home feed's grid. */
        albumRows(): AlbumSummary[][] {
            const rows: AlbumSummary[][] = [];
            for (let index = 0; index < this.albums.length; index += 6) {
                rows.push(this.albums.slice(index, index + 6));
            }
            return rows;
        },
        openAlbum(album: AlbumSummary) {
            if (!album || !album.id) return;
            $falcon.navTo('neteaseAlbum', { id: album.id, name: album.name });
        },
        async loadArtist() {
            if (!this.artistId) {
                this.statusText = '缺少歌手 ID';
                return;
            }
            this.isLoading = true;
            this.statusText = '';
            try {
                const page = await getArtistDetailPage(this.artistId, 50, 0);
                if (!page) {
                    this.statusText = '歌手信息加载失败';
                    return;
                }
                this.artist = page.artist;
                this.artistName = page.artist?.name || this.artistName;
                this.hotSongs = page.hotSongs;
                this.songs = page.songs;
                this.totalSongs = page.total;
                this.offset = page.songs.length;
                this.hasMore = page.hasMore && this.offset < this.totalSongs;
                // Albums are a second request and must not block the song list:
                // the artist page is useful without them, and the search-based
                // lookup can be slow on a cold connection.
                void this.loadAlbums();
            } catch (error) {
                console.log('[neteaseArtist] loadArtist error:', error);
                this.statusText = '歌手信息加载失败';
            } finally {
                this.isLoading = false;
            }
        },
        async loadMoreSongs() {
            if (!this.artistId || this.isLoadingMore || !this.hasMore) return;
            this.isLoadingMore = true;
            try {
                const page = await getArtistSongPage(this.artistId, 50, this.offset);
                if (page.songs.length) {
                    const nextSongs = this.songs.concat(page.songs);
                    const seen = new Set<string>();
                    this.songs = nextSongs.filter((song: Song) => {
                        if (!song.mid || seen.has(song.mid)) return false;
                        seen.add(song.mid);
                        return true;
                    });
                    this.offset = this.songs.length;
                }
                this.totalSongs = page.total || this.totalSongs;
                this.hasMore = page.hasMore && this.offset < this.totalSongs;
            } catch (error) {
                console.log('[neteaseArtist] loadMoreSongs error:', error);
            } finally {
                this.isLoadingMore = false;
            }
        },
        shouldLoadMore(event?: any): boolean {
            // Falcon's scroll event carries no viewport size (official scroller
            // docs: contentSize + contentOffset only), so the band height is a
            // layout constant — see utils/listLayout.ts.
            return reachedListEnd(event, LIST_VIEWPORT_HEIGHT, 120);
        },
        /** Native end-of-list event: the reliable trigger when the scroll event
         *  payload is incomplete. */
        onLoadMore() {
            if (!this.hasMore || this.isLoadingMore) return;
            this.loadMoreSongs();
        },
        /** Home-feed style rows of six cards. */
        hotRows(): Song[][] {
            return chunkRowsFor(this.hotSongs);
        },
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
                this.loadMoreSongs();
            }, 120);
        },

        /** [2.0.0] 点击歌曲按设置分流：直接播放（队列=热门/全部歌曲列表）或
         *  打开详情页。详情模式保留 refresh 事件广播。 */
        async openSong(song: Song, source: 'hot' | 'all') {
            const contextSongs = source === 'hot' ? this.hotSongs : this.songs;
            if (getSongTapAction() === 'play') {
                await playSongFromList(contextSongs, song);
                return;
            }
            const songData = {
                id: song.mid,
                name: song.name,
                singer: song.singer,
                album: song.album,
                cover: song.albumImg,
                duration: song.duration,
                fee: song.fee || 0,
                contextType: 'artist',
                contextId: this.artistId,
                contextName: this.artistName,
                contextSongs,
                autoPlay: false
            };
            // [RECOVERED] Trigger refresh event before navigation (evidence: disasm neteaseArtist.txt openSong function)
            // [PENMUSIC-PORT] plus the pending-store deposit: the refresh event
            // only reaches an ALREADY-MOUNTED detail page, the deposit covers
            // the fresh-instance case and the stale-options case alike.
            setPendingSongDetail(songData);
            $falcon.trigger('netease_song_detail_refresh', songData);
            $falcon.navTo('neteaseSongDetail', songData);
        }
    }
});
