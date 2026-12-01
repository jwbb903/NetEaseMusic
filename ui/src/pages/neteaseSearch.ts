import { defineComponent } from 'vue';
import { AlbumSummary, ArtistSummary, searchAlbums, searchArtists, searchMusic, Song } from '../utils/musicApi';
import { storage } from '../utils/musicService';
import { getGlobalModule } from '../utils/keyboard';
import { setPendingSongDetail } from '../utils/songDetailNav';

const SEARCH_HISTORY_KEY = 'music_search_history';

export default defineComponent({
    data() {
        return {
            $page: {} as FalconPage<{ keyword?: string }>,
            keyword: '',
            /** 综合 / 歌曲 / 歌手 / 专辑 — narrows the result sections. */
            searchType: 'all' as 'all' | 'song' | 'artist' | 'album',
            albumOffset: 0,
            albumHasMore: false,
            songs: [] as Song[],
            artists: [] as ArtistSummary[],
            albums: [] as AlbumSummary[],
            history: [] as string[],
            page: 1,
            hasMore: true,
            isLoading: false,
            isLoadingMore: false,
            statusText: '',
            inputTaskUuid: '',
            autoLoadTimer: 0 as any,
            lastLoadMoreAt: 0,
            editFinished: null as ((uuid: string, jsonData: string) => void) | null
        };
    },
    async mounted() {
        this.keyword = this.$page.options?.keyword || '';
        const history = await storage.get(SEARCH_HISTORY_KEY);
        this.history = Array.isArray(history) ? history : [];
        this.onEditFinished();
        if (this.keyword) {
            await this.doSearch();
        }
    },
    beforeDestroy() {
        const gm = getGlobalModule();
        if (gm.closeTextEdit && this.inputTaskUuid) {
            gm.closeTextEdit(this.inputTaskUuid);
        }
        if (gm.textEditFinished && this.editFinished) {
            gm.textEditFinished.off(this.editFinished);
        }
    },
    methods: {
        showStatus(msg: string, duration = 2200) {
            this.statusText = msg;
            setTimeout(() => {
                if (this.statusText === msg) {
                    this.statusText = '';
                }
            }, duration);
        },
        async openKeyboard() {
            const gm = getGlobalModule();
            if (!gm.startTextEdit) {
                this.showStatus('系统键盘不可用');
                return;
            }
            this.inputTaskUuid = gm.startTextEdit(JSON.stringify({
                text: this.keyword,
                placeholder: '搜索歌曲、歌手或歌单',
                placeholderColor: '#878A99',
                autofocus: true,
                maxlength: 50,
                showCursor: true,
                cursorColor: '#FF683D',
                cursorSize: 3,
                confirmButtonDisabledOnTextEmpty: true,
                inputType: 'ZhCNPreferred',
                multiLinesEditVisible: false,
                capsLockSwitchOn: false,
                enterButtonText: '搜索'
            }));
        },
        /** Switch the result filter. Re-runs the search so the section is not
         *  stuck on the previous keyword's payload. */
        setSearchType(type: 'all' | 'song' | 'artist' | 'album') {
            if (this.searchType === type) return;
            this.searchType = type;
            if (this.keyword.trim()) {
                void this.doSearch();
            }
        },
        async doSearch() {
            const keyword = this.keyword.trim();
            if (!keyword) {
                return;
            }
            this.page = 1;
            this.albumOffset = 0;
            this.hasMore = true;
            this.albumHasMore = false;
            this.isLoading = true;
            this.statusText = '';
            try {
                if (this.searchType === 'song') {
                    const results = await searchMusic(keyword, 1, 20, 'netease');
                    this.songs = results;
                    this.artists = [];
                    this.albums = [];
                    this.hasMore = results.length === 20;
                } else if (this.searchType === 'artist') {
                    this.artists = await searchArtists(keyword, 20, 0);
                    this.songs = [];
                    this.albums = [];
                    this.hasMore = false;
                } else if (this.searchType === 'album') {
                    const albumPage = await searchAlbums(keyword, 0, 20);
                    this.albums = albumPage.items;
                    this.songs = [];
                    this.artists = [];
                    this.hasMore = false;
                    this.albumOffset = albumPage.items.length;
                    this.albumHasMore = albumPage.total > this.albumOffset;
                } else {
                    const [songResults, artistResults, albumPage] = await Promise.all([
                        searchMusic(keyword, this.page, 10, 'netease'),
                        searchArtists(keyword, 10, 0),
                        searchAlbums(keyword, 0, 12)
                    ]);
                    this.songs = songResults;
                    this.artists = artistResults;
                    this.albums = albumPage.items;
                    this.hasMore = songResults.length === 10;
                }
                const nextHistory = [keyword, ...this.history.filter((item: string) => item !== keyword)].slice(0, 10);
                this.history = nextHistory;
                await storage.set(SEARCH_HISTORY_KEY, nextHistory);
                if (!this.songs.length && !this.artists.length && !this.albums.length) {
                    this.statusText = '未找到相关内容';
                }
            } catch (error) {
                console.log('[neteaseSearch] doSearch error:', error);
                this.statusText = '搜索失败';
            } finally {
                this.isLoading = false;
            }
        },
        /** Pagination depends on the active filter: albums page by offset, the
         *  other modes by the song page counter. */
        async loadMore() {
            const keyword = this.keyword.trim();
            if (this.isLoadingMore || !keyword) return;
            if (this.searchType === 'album') {
                if (!this.albumHasMore) return;
                this.isLoadingMore = true;
                try {
                    const page = await searchAlbums(keyword, this.albumOffset, 20);
                    if (page.items.length) {
                        this.albums = this.albums.concat(page.items);
                        this.albumOffset += page.items.length;
                    }
                    this.albumHasMore = page.total > this.albumOffset && page.items.length > 0;
                } catch (error) {
                    console.log('[neteaseSearch] loadMore albums error:', error);
                } finally {
                    this.isLoadingMore = false;
                }
                return;
            }
            if (!this.hasMore) return;
            this.isLoadingMore = true;
            try {
                const nextPage = this.page + 1;
                const pageSize = this.searchType === 'song' ? 20 : 10;
                const results = await searchMusic(keyword, nextPage, pageSize, 'netease');
                if (results.length) {
                    this.songs = this.songs.concat(results);
                    this.page = nextPage;
                }
                this.hasMore = results.length === pageSize;
            } catch (error) {
                console.log('[neteaseSearch] loadMore error:', error);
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
                this.loadMore();
            }, 120);
        },
        useHistory(keyword: string) {
            this.keyword = keyword;
            this.doSearch();
        },
        clearHistory() {
            this.history = [];
            storage.set(SEARCH_HISTORY_KEY, []);
        },
        openArtist(artist: ArtistSummary) {
            $falcon.navTo('neteaseArtist', {
                id: artist.id,
                name: artist.name
            });
        },
        openAlbum(album: AlbumSummary) {
            $falcon.navTo('neteaseAlbum', {
                id: album.id,
                name: album.name
            });
        },
        /** Rows of six album cards, same grid as the rest of the app. */
        albumRows(): AlbumSummary[][] {
            const rows: AlbumSummary[][] = [];
            for (let index = 0; index < this.albums.length; index += 6) {
                rows.push(this.albums.slice(index, index + 6));
            }
            return rows;
        },
        /** [PENMUSIC-PORT] autoPlay + pending-store deposit — same fix as the
         *  album/playlist pages for the stale-song-on-reentry bug. */
        openSongDetail(song: Song) {
            const payload = {
                id: song.mid,
                name: song.name,
                singer: song.singer,
                album: song.album,
                cover: song.albumImg,
                duration: song.duration,
                fee: song.fee || 0,
                contextType: 'search',
                contextKeyword: this.keyword,
                contextSongs: this.songs,
                autoPlay: true
            };
            setPendingSongDetail(payload);
            $falcon.navTo('neteaseSongDetail', payload);
        },
        onEditFinished() {
            const gm = getGlobalModule();
            this.editFinished = async (uuid: string, jsonData: string) => {
                if (uuid !== this.inputTaskUuid) {
                    return;
                }
                try {
                    const result = JSON.parse(jsonData);
                    if (result.editConfirmed) {
                        this.keyword = (result.text || '').replace(/\n/g, '').trim();
                        await this.doSearch();
                    }
                } catch (error) {
                    console.log('[neteaseSearch] parse error:', error);
                }
                this.inputTaskUuid = '';
            };
            if (gm.textEditFinished) {
                gm.textEditFinished.on(this.editFinished);
            }
        }
    }
});
