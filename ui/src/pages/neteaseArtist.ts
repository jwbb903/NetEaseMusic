import { defineComponent } from 'vue';
import { ArtistSummary, Song, getArtistDetailPage, getArtistSongPage, formatDuration } from '../utils/musicApi';

export default defineComponent({
    data() {
        return {
            $page: {} as FalconPage<{ id?: string; name?: string }>,
            artistId: '',
            artistName: '',
            artist: null as ArtistSummary | null,
            hotSongs: [] as Song[],
            songs: [] as Song[],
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
            const offsetY = Number(event?.contentOffset?.y || event?.offsetY || 0);
            const contentHeight = Number(event?.contentSize?.height || event?.contentHeight || 0);
            const viewHeight = Number(event?.layoutMeasurement?.height || event?.height || 0);
            if (!contentHeight || !viewHeight) {
                return false;
            }
            return contentHeight - (offsetY + viewHeight) <= 120;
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

        openSong(song: Song, source: 'hot' | 'all') {
            const contextSongs = source === 'hot' ? this.hotSongs : this.songs;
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
                contextSongs
            };
            // [RECOVERED] Trigger refresh event before navigation (evidence: disasm neteaseArtist.txt openSong function)
            $falcon.trigger('netease_song_detail_refresh', songData);
            $falcon.navTo('neteaseSongDetail', songData);
        }
    }
});
