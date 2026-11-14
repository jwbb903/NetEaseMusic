/**
 * [RECOVERED] ui/src/pages/onlineMusic.ts
 *
 * Recovered from `onlineMusic.js.bin` (QuickJS 2020-07-05, bytecode version 1,
 * 338 atoms, 38 functions, 1 export `default`).
 *
 * Evidence:
 *   amr_recovery/disasm/onlineMusic.txt   (opcodes = ground truth)
 *   amr_recovery/PLANS/JS-onlineMusic.md
 *   amr_recovery/skeletons/onlineMusic.md
 *   amr_recovery/atoms/onlineMusic.txt
 *
 * Confidence: HIGH for structure, control flow and every string / property /
 * method name — those are byte-exact in the atom table (RECONSTRUCTION_RULES.md
 * §1; minifiers do not rename property accesses).  LOW for TypeScript types
 * (erased before bytecode) and local identifier names (mangled).
 *
 * DELTA vs the surviving v1.6.39 source: none in this file.  Every data field,
 * computed property and method below matches the bytecode function table
 * exactly.  The 32 certainly-lost symbols for this module are all compiler
 * output (26 css-key + 6 vue-render) and are regenerated in onlineMusic.less
 * and onlineMusic.vue.  The one real template delta (the optional song
 * `subtitle` interpolation) lives in onlineMusic.vue.
 */
import { defineComponent } from 'vue';
import { getNeteaseHomeData, getLoginStatus, NeteaseSession, PlaylistSummary, searchMusic, Song } from '../utils/musicApi';
import { musicDownloader, DownloadTask, storage } from '../utils/musicService';
import { musicPlayer } from '../utils/musicPlayer';
import { getGlobalModule } from '../utils/keyboard';

const SEARCH_HISTORY_KEY = 'music_search_history';

export default defineComponent({
    data() {
        return {
            $page: {} as FalconPage<{}>,
            sidebarVisible: false,
            activeFeed: 'daily' as 'mine' | 'daily' | 'playlists',
            searchVisible: false,
            searchKeyword: '',
            searchSongs: [] as Song[],
            searchLoading: false,
            searchInputUuid: '',
            searchEditFinished: null as ((uuid: string, jsonData: string) => void) | null,
            searchKeyword: '',
            recommendSongs: [] as Song[],
            recommendPlaylists: [] as PlaylistSummary[],
            session: null as NeteaseSession | null,
            isLoading: false,
            statusText: '',
            inputTaskUuid: '',
            editFinished: null as ((uuid: string, jsonData: string) => void) | null,
            downloadTasks: [] as DownloadTask[],
            removeDownloadListener: null as (() => void) | null
        };
    },
    async mounted() {
        this.downloadTasks = musicDownloader.getAllTasks();
        this.removeDownloadListener = musicDownloader.on('taskUpdated', () => {
            this.downloadTasks = musicDownloader.getAllTasks();
        });
        this.onEditFinished();
        this.onSearchEditFinished();
        await this.refreshOverview();
    },
    beforeDestroy() {
        const gm = getGlobalModule();
        if (gm.closeTextEdit && this.inputTaskUuid) {
            gm.closeTextEdit(this.inputTaskUuid);
        }
        if (gm.textEditFinished && this.editFinished) {
            gm.textEditFinished.off(this.editFinished);
        }
        if (gm.closeTextEdit && this.searchInputUuid) {
            gm.closeTextEdit(this.searchInputUuid);
        }
        if (gm.textEditFinished && this.searchEditFinished) {
            gm.textEditFinished.off(this.searchEditFinished);
        }
        if (this.removeDownloadListener) {
            this.removeDownloadListener();
            this.removeDownloadListener = null;
        }
        this.inputTaskUuid = '';
    },
    computed: {
        isLoggedIn() {
            return !!this.session && !this.session.isAnonymous && !!this.session.profile?.userId;
        },
        userDisplayName() {
            return this.session?.profile?.nickname || (this.session?.isAnonymous ? '游客模式' : '未登录');
        },
        visibleDownloadTasks() {
            return this.downloadTasks
                .slice()
                .sort((left, right) => {
                    const weight = (task: DownloadTask) => {
                        if (task.status === 'downloading') return 0;
                        if (task.status === 'error') return 1;
                        if (task.status === 'completed') return 2;
                        return 3;
                    };
                    return weight(left) - weight(right);
                })
                .slice(0, 4);
        },
        hasActiveDownloads() {
            return this.downloadTasks.some((task: DownloadTask) => task.status === 'downloading');
        },
        activeDownloadCount() {
            return this.downloadTasks.filter((task: DownloadTask) => task.status === 'downloading').length;
        }
    },
    methods: {
        /** [NetEaseMusic] top switch bar of the 推荐 page. */
        selectFeed(feed: 'mine' | 'daily' | 'playlists' | 'radio' | 'posts') {
            this.activeFeed = feed;
        },
        feedTabClass(feed: string) {
            return this.activeFeed === feed ? 'feed-tab feed-tab-active' : 'feed-tab';
        },
        /** [NetEaseMusic] in-page search. The library is a single screen on this
         *  device, so searching must not push a route: the overlay replaces the
         *  card rail until it is dismissed. */
        openSearchPanel() {
            this.searchVisible = true;
            this.openSearchKeyboard();
        },
        openSearchKeyboard() {
            const gm = getGlobalModule();
            if (!gm.startTextEdit) {
                return;
            }
            this.searchInputUuid = gm.startTextEdit(JSON.stringify({
                text: this.searchKeyword,
                placeholder: '搜索歌曲、歌手',
                placeholderColor: '#878A99',
                autofocus: true,
                maxlength: 50,
                showCursor: true,
                cursorColor: '#ec4141',
                cursorSize: 3,
                confirmButtonDisabledOnTextEmpty: true,
                inputType: 'ZhCNPreferred',
                multiLinesEditVisible: false,
                capsLockSwitchOn: false,
                enterButtonText: '搜索'
            }));
        },
        closeSearch() {
            this.searchVisible = false;
            const gm = getGlobalModule();
            if (gm.closeTextEdit && this.searchInputUuid) {
                gm.closeTextEdit(this.searchInputUuid);
            }
            this.searchInputUuid = '';
        },
        onSearchEditFinished() {
            const gm = getGlobalModule();
            this.searchEditFinished = async (uuid: string, jsonData: string) => {
                if (uuid !== this.searchInputUuid) {
                    return;
                }
                try {
                    const result = JSON.parse(jsonData);
                    if (result.editConfirmed) {
                        this.searchKeyword = String(result.text || '').replace(/\n/g, '').trim();
                        await this.runSearch();
                    }
                } catch (error) {
                    console.log('[onlineMusic] search parse error:', error);
                }
                this.searchInputUuid = '';
            };
            if (gm.textEditFinished) {
                gm.textEditFinished.on(this.searchEditFinished);
            }
        },
        async runSearch() {
            const keyword = this.searchKeyword.trim();
            if (!keyword) {
                return;
            }
            this.searchLoading = true;
            try {
                this.searchSongs = await searchMusic(keyword, 1, 20, 'netease');
            } catch (error) {
                console.log('[onlineMusic] search error:', error);
                this.searchSongs = [];
            } finally {
                this.searchLoading = false;
            }
        },
        refreshFeed() {
            this.refreshOverview();
        },
        /** [NetEaseMusic] the round button in the bottom-left corner. */
        openFullscreenPlayer() {
            $falcon.navTo('fullscreenPlayer', { sourcePage: 'onlineMusic' });
        },
        toggleSidebar() {
            this.sidebarVisible = !this.sidebarVisible;
        },
        closeSidebar() {
            this.sidebarVisible = false;
        },
        getTaskStatusText(task: DownloadTask) {
            if (task.status === 'error') {
                return task.error || '下载失败';
            }
            if (task.status === 'completed') {
                return task.coverPath ? '歌曲、歌词、封面已保存' : (task.lyricSaved ? '歌曲、歌词已保存' : '歌曲已保存');
            }
            return task.stageText || '处理中';
        },
        getTaskProgressWidth(task: DownloadTask) {
            const safeProgress = Math.max(0, Math.min(100, Number(task.progress || 0)));
            return `width:${safeProgress}%;`;
        },
        showStatus(msg: string, duration = 2200) {
            this.statusText = msg;
            setTimeout(() => {
                if (this.statusText === msg) {
                    this.statusText = '';
                }
            }, duration);
        },
        async refreshOverview() {
            this.isLoading = true;
            try {
                console.warn('[onlineMusic] overview begin');
                this.session = await getLoginStatus();
                console.warn('[onlineMusic] session =', this.session ? 'yes' : 'null');
                const homeData = await getNeteaseHomeData(30);
                console.warn(
                    '[onlineMusic] overview data:',
                    `songs=${homeData.recommendSongs.length}`,
                    `playlists=${homeData.recommendPlaylists.length}`
                );
                this.recommendSongs = homeData.recommendSongs;
                this.recommendPlaylists = homeData.recommendPlaylists;
                if (!homeData.recommendSongs.length && !homeData.recommendPlaylists.length) {
                    this.statusText = '暂无可用推荐内容';
                }
            } catch (error) {
                console.warn('[onlineMusic] refreshOverview error:', String(error));
                this.statusText = '加载失败';
            } finally {
                this.isLoading = false;
            }
        },
        async saveHistory(keyword: string) {
            if (!keyword) return;
            const currentHistory = await storage.get(SEARCH_HISTORY_KEY);
            const history = Array.isArray(currentHistory) ? currentHistory : [];
            const nextHistory = [keyword, ...history.filter((item: string) => item !== keyword)].slice(0, 10);
            await storage.set(SEARCH_HISTORY_KEY, nextHistory);
        },
        async openSearchKeyboard() {
            const gm = getGlobalModule();
            if (!gm.startTextEdit) {
                this.showStatus('系统键盘不可用');
                return;
            }
            this.inputTaskUuid = gm.startTextEdit(JSON.stringify({
                text: this.searchKeyword,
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
        async goSearch() {
            const keyword = this.searchKeyword.trim();
            if (keyword) {
                await this.saveHistory(keyword);
            }
            this.closeSidebar();
            $falcon.navTo('neteaseSearch', { keyword });
        },
        openSearchPage() {
            this.closeSidebar();
            $falcon.navTo('neteaseSearch', { keyword: this.searchKeyword.trim() });
        },
        openLoginPage() {
            this.closeSidebar();
            $falcon.navTo('neteaseLogin', {});
        },
        // [NetEaseMusic] The PulseBox launcher page used to own the only link to
        // settingsPage. This build opens straight into the music library, so the
        // nav drawer carries it instead.
        openSettingsPage() {
            this.closeSidebar();
            $falcon.navTo('settingsPage', {});
        },
        openPlaylistPage(playlist: PlaylistSummary) {
            this.closeSidebar();
            $falcon.navTo('neteasePlaylist', {
                id: playlist.id,
                name: playlist.name
            });
        },
        openMyPlaylistsPage() {
            this.closeSidebar();
            $falcon.navTo('neteasePlaylistList', {});
        },
        async openSongPage(song: Song) {
            this.closeSidebar();
            if (this.recommendSongs.length > 0) {
                const playlist = this.recommendSongs.map((s: Song) => ({
                    name: s.name,
                    path: `netease:${s.mid}`,
                    size: 0,
                    artist: s.singer,
                    cover: s.albumImg,
                    sourceType: 'stream' as const
                }));
                musicPlayer.setPlaylist(playlist, `netease:${song.mid}`);
            }
            $falcon.navTo('neteaseSongDetail', {
                id: song.mid,
                name: song.name,
                singer: song.singer,
                album: song.album,
                cover: song.albumImg,
                duration: song.duration,
                fee: song.fee || 0,
                contextType: 'homeRecommend',
                contextName: '推荐歌曲',
                contextSongs: this.recommendSongs
            });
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
                        this.searchKeyword = (result.text || '').replace(/\n/g, '').trim();
                        if (this.searchKeyword) {
                            await this.goSearch();
                        }
                    }
                } catch (error) {
                    console.log('[onlineMusic] parse error:', error);
                }
                this.inputTaskUuid = '';
            };
            if (gm.textEditFinished) {
                gm.textEditFinished.on(this.editFinished);
            }
        }
    }
});