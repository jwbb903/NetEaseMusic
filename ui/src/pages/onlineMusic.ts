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
 * [NetEaseMusic] The recovered hub was a route-per-section page (drawer → search
 * page → playlist page …). This build turns it into the official client's
 * single hub: four in-page tabs (推荐 / 歌单 / 搜索 / 我的) plus a bottom bar that
 * every page renders, so no section is a dead end on a 840x234 strip.
 */
import { defineComponent } from 'vue';
import {
    getNeteaseHomeData,
    getLoginStatus,
    loginAnonymously,
    logoutNetease,
    getUserPlaylists,
    getPlaylistSquarePage,
    getHotSearchKeywords,
    getRecommendSongs,
    getFallbackSongs,
    getPersonalFmSongs,
    NeteaseSession,
    PlaylistSummary,
    searchMusic,
    searchArtists,
    searchAlbums,
    createPlaylist,
    renamePlaylist,
    deletePlaylist,
    subscribePlaylist,
    ArtistSummary,
    AlbumSummary,
    Song
} from '../utils/musicApi';
import { musicDownloader, DownloadTask, storage, getSongTapAction } from '../utils/musicService';
import { getWordClass, getWordStyle, currentWordIndex, pillKaraokeTime, LATIN_CHAR, WORD_LIFT_STEPS, WORD_LIFT_STEPS_FINE } from '../utils/lyricAnim';
import { LYRIC_TIME_OFFSET } from '../utils/musicPlayer';
import { getLyricMotion, getLyricMode, getAlignLeft, getShowTranslation } from '../utils/lyricConfig';
import { tween, pulse } from '../utils/animate';
import { musicPlayer } from '../utils/musicPlayer';
import { getGlobalModule } from '../utils/keyboard';
import { HUB_TABS, HubTab, takePendingTab } from '../utils/uiState';
import { chunkRows, chunkRowsFor, reachedListEnd } from '../utils/listLayout';
import { viewport } from '../utils/viewport';
import { setPendingSongDetail } from '../utils/songDetailNav';
import { ensureStartupScan, getTracks as getIndexTracks, subscribe as subscribeIndex } from '../utils/localMusicIndex';

/** Viewport sizes for the end-of-list checks. Falcon's scroll event has no
 *  viewport field, so these come from the page layout. Over-estimating only
 *  makes the next page load slightly earlier, so they are rounded UP from the
 *  derived design height rather than hard-coded for the 233px strip. */
const SEARCH_VIEWPORT_HEIGHT = viewport().height + 10;
/** The feed band is the design width minus the 46px side rail and its border. */
/** Height of the FM list viewport: the canvas minus the 12vh head. */
const FM_VIEWPORT_HEIGHT = viewport().height - Math.round(viewport().height * 0.2);
/** 推荐歌单 is a card grid inside `.feed-scroller`, which owns the whole band
 *  under the 38px feed bar. */
const PLAYLIST_VIEWPORT_HEIGHT = viewport().height;
const PLAYLIST_PAGE_SIZE = 20;

const SEARCH_HISTORY_KEY = 'music_search_history';

/** A file from /userdisk/Music, as returned by the native `getMusicLibrary`. */
interface LocalTrack {
    path: string;
    size: number;
    title: string;
    artist: string;
}

const TAB_TITLES: Record<HubTab, string> = {
    daily: '推荐',
    playlists: '歌单',
    search: '搜索',
    mine: '我的'
};

/** Feeds offered by the switcher in the home top bar. All three are backed by
 *  endpoints that are already routed, so switching never needs a new request
 *  path: 每日推荐 = `/recommend/songs`, 推荐歌单 = `/personalized`,
 *  私人FM = `/personal_fm`. */
type FeedMode = 'songs' | 'playlists' | 'fm';

const FEED_MODES: Array<{ mode: FeedMode; label: string }> = [
    { mode: 'songs', label: '每日推荐' },
    { mode: 'playlists', label: '推荐歌单' },
    { mode: 'fm', label: '私人FM' }
];

/** Song -> player queue entry. Shared by every feed so the queue panel shows
 *  the same fields regardless of where playback started. */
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
            $page: {} as FalconPage<{ tab?: HubTab }>,
            activeTab: 'daily' as HubTab,
            hubTabs: HUB_TABS,
            feedMode: 'songs' as FeedMode,
            feedModes: FEED_MODES,
            fmSongs: [] as Song[],
            fmLoadingMore: false,
            searchKeyword: '',
            searchHistory: [] as string[],
            searchSongs: [] as Song[],
            searchArtists: [] as ArtistSummary[],
            /** Album results. Named `searchAlbumList` because `searchAlbums` is
             *  the API function this page imports. */
            searchAlbumList: [] as AlbumSummary[],
            searchMode: 'song' as 'song' | 'artist' | 'album',
            searchPage: 1,
            searchHasMore: false,
            searchLoadingMore: false,
            searchLoadTimer: 0 as any,
            lastLoadMoreAt: 0,
            searchLoading: false,
            searchInputUuid: '',
            searchEditFinished: null as ((uuid: string, jsonData: string) => void) | null,
            recommendSongs: [] as Song[],
            recommendPlaylists: [] as PlaylistSummary[],
            /** Offset into the public 推荐歌单 feed. `/recommend/resource` is a
             *  fixed block, so paging goes through `/personalized` instead. */
            playlistOffset: 0,
            playlistHasMore: true,
            playlistLoadingMore: false,
            playlistLoadTimer: 0 as any,
            lastPlaylistLoadAt: 0,
            /** Tappable 热门搜索 chips on the empty search page. */
            hotKeywords: [] as string[],
            userPlaylists: [] as PlaylistSummary[],
            // [1.0.98] OOBE：first-launch guided tour (4 steps). `oobeStep < 0`
            // means done/hidden; the flag lives in storage so it shows only once.
            oobeStep: -1,
            // [1.0.101] OOBE now carries real onboarding value: gesture tips
            // (short-press vs long-press) AND two settings the new user almost
            // always wants changed anyway (download quality pick; download
            // dir shown read-only — editing lives in 设置).
            oobeSteps: [
                { kind: 'info', title: '欢迎使用网易云音乐', body: '左侧栏四个图标：推荐、歌单、搜索、我的。点击图标切换页面。' },
                { kind: 'info', title: '使用技巧：短按与长按', body: '短按歌曲立即播放。长按歌曲进入详情页，可下载、看歌词、存入歌单。点底部迷你条展开全屏播放器。' },
                { kind: 'quality', title: '下载音质', body: '点选一项作为默认下载音质；之后可在「我的 → 设置」更改。' },
                { kind: 'info', title: '蓝牙与声音输出', body: '蓝牙耳机/音箱可在「我的 → 设置」切换输出；连接后耳机线控按键可控制播放暂停。' },
                { kind: 'dir', title: '下载目录', body: '下载的歌保存在下面目录；可在「我的 → 设置」更改。' },
                { kind: 'info', title: '准备就绪', body: '先登录网易云账号（搜索页扫码）。祝你听歌愉快！' }
            ] as Array<{ kind: string; title: string; body: string }>,
            oobeQuality: 4 as number,
            oobeQualityOptions: [
                { code: 2, name: '标准', size: '~5MB' },
                { code: 4, name: '极高', size: '~10MB' },
                { code: 5, name: '无损', size: '~30MB' },
                { code: 6, name: 'Hi-Res', size: '~50MB' }
            ] as Array<{ code: number; name: string; size: string }>,
            oobeDir: '' as string,
            // [1.0.92] 歌单管理弹层：null = 收藏推荐歌单的确认态，非 null = 管理自己的歌单
            managePlaylist: null as PlaylistSummary | null,
            manageModalVisible: false,
            manageBusy: false,
            manageConfirmDelete: false,
            manageInputUuid: '',
            manageEditFinished: null as ((uuid: string, jsonData: string) => void) | null,
            manageInputMode: '' as '' | 'create' | 'rename',
            session: null as NeteaseSession | null,
            isLoading: false,
            statusText: '',
            downloadTasks: [] as DownloadTask[],
            localSongs: [] as LocalTrack[],
            /** Opacity of the content band, animated on tab switch. */
            /* Content band opacity, faded in on tab switch. */
            panelFade: 1,
            /** Timestamp of the last long-press; see `cardTap`. */
            holdAt: 0,
            /* [UI] Logging out wipes the stored session and the account's
             * playlists, and the only way back in is the QR flow — so ask
             * first. Opening the sheet is a plain flag flip; nothing is
             * cleared until `doLogout()` runs. */
            confirmLogout: false,
            confirmGuest: false,
            /** [UI] Bumped on every tab switch and used as the scroller's `key`.
             *  Same node + patched children leaves the previous tab's large
             *  colour fields on screen (the cyan "TODAY" card used to bleed
             *  through the whole 我的 page); a new key remounts the subtree so
             *  the band is fully repainted. */
            tabEpoch: 0,
            /** "Hypnotic · Zella Day" while a track is loaded; '' otherwise. Drives
             *  the top-bar now-playing pill (the rail play tile is gone). */
            nowPlayingLabel: '',
        // [2.0.1] now-pill karaoke: active lyric line (word groups / plain text)
        // + quantised karaoke clock, updated from the musicPlayer stateChanged
        // handler. Animation maths is shared with the fullscreen page.
        pillWords: [] as any[],
        pillText: '',
        pillTime: 0,
        pillLineKey: -1,
        pillWordIndex: -1,
        /** [2.1.6] 'words' (word-timed line), 'text' (plain line) or 'label'
         *  (no lyric / intro). The template picks the branch from this ONE flag
         *  so it never flickers between the song name and the lyric: the label
         *  branch is only entered when the track has no usable lyric at all. */
        pillMode: 'label' as 'words' | 'text' | 'label',
        /** Word-lift steps from the lyric-motion setting, same as the fullscreen
         *  page (3 = lite, 12 = fine/smooth). The line box carries 6px of
         *  headroom (`.lyric-word` line-height) so the lift never clips. */
        pillLiftSteps: 12,
        pillSettingMode: 'line' as string,
        pillAlignLeft: false,
        pillMotion: 'smooth' as string,
        pillShowTranslation: true,
        pillTranslation: '',
        pillTick: 0,
        /** Wall-clock anchor for the pill clock — identical to the fullscreen
         *  page's lyricSyncPosition/lyricSyncStamp, so both pages show the same
         *  word at the same instant. `musicPlayer.getPosition()` on its own
         *  could jump backwards/forwards by up to one engine tick and read as
         *  "the lyrics got faster". */
        pillSyncPosition: -1,
        pillSyncStamp: 0,
        /** [2.1.41] Observed interval between position reports (s), used to size
         *  the extrapolation cap in `pillClock()`. 0 = not measured yet. */
        pillReportGap: 0,
        /** [2.1.9] Horizontal shift (px) of the pill word row: keeps the sung
         *  word centred. Applied as `margin-left` so nothing clips it. */
        pillShift: 0,
        /** Measured `.pill-words` width (design px); 0 until laid out. */
        pillFrameW: 0,
            panelFadeCancel: null as null | (() => void),
            /** Opacity of the play button, pulsed while audio runs. */
            fabPulse: 1,
            fabPulseCancel: null as null | (() => void),
            playerPulseHandler: null as any,
            /** Length of the live play queue, shown on the 我的 page. */
            queueLength: 0,
            /** mid of the track that is playing now; drives the PenMusic-style
             *  "current row" fill and the ♪ marker on the hub list. */
            currentMid: '', 
            removeDownloadListener: null as (() => void) | null,
            indexUnsub: null as (() => void) | null
        };
    },
    async mounted() {
        // [PENMUSIC-PORT] kick off the local-music index once per launch, in
        // the background — entering 本地音乐 then renders from memory instead
        // of walking the directory on the spot (the "搜本地音乐太慢" report).
        ensureStartupScan();
        this.localSongs = getIndexTracks().slice();
        this.indexUnsub = subscribeIndex((list) => { this.localSongs = list.slice(); });
        const params = (this.$page && (this.$page as any).params) || {};
        const wanted = params.tab || takePendingTab();
        if (wanted) {
            this.activeTab = wanted as HubTab;
        }
        this.downloadTasks = musicDownloader.getAllTasks();
        this.removeDownloadListener = musicDownloader.on('taskUpdated', () => {
            this.downloadTasks = musicDownloader.getAllTasks();
        });
        this.onSearchEditFinished();
        void this.maybeStartOobe();
        await this.refreshOverview();
        if (this.activeTab === 'search') {
            // Deliberately no openSearchKeyboard() here — see selectTab().
            void this.loadSearchHistory();
            // [FIX 2.1.2] mounted() used to skip the hot keywords, so a launch
            // that restored straight onto the search tab (params.tab / pending
            // tab) rendered the empty page with the 热门搜索 title and no chips
            // — the "search page has no content" report. Same two loaders as
            // selectTab('search').
            void this.loadHotKeywords();
        }
        this.bindPlayerPulse();
    },
    beforeDestroy() {
        if (this.fabPulseCancel) {
            this.fabPulseCancel();
            this.fabPulseCancel = null;
        }
        if (this.panelFadeCancel) {
            this.panelFadeCancel();
            this.panelFadeCancel = null;
        }
        if (this.playerPulseHandler) {
            musicPlayer.off('stateChanged', this.playerPulseHandler);
            this.playerPulseHandler = null;
        }
        if (this.indexUnsub) {
            this.indexUnsub();
            this.indexUnsub = null;
        }
        const gm = getGlobalModule();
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
        this.searchInputUuid = '';
    },
    computed: {
        /* Fitted to the band so the row fills it on a 960x266 strip AND on an
         * 800x254 X3S panel (whose design height is ~267, not 233). See
         * utils/viewport.ts. Widths are px: the runtime ignores vh-derived sizes
         * over 100vh and silently truncates them. */
        /** "12/30 完成" style summary for the 下载管理 row. */
        downloadSummary() {
            const stats = musicDownloader.getStats();
            if (!stats.total) return '无任务';
            const running = stats.active + stats.queued;
            return running ? `${stats.done}/${stats.total} · ${running} 进行中` : `${stats.done}/${stats.total} 完成`;
        },
        isLoggedIn() {
            return !!this.session && !this.session.isAnonymous && !!this.session.profile?.userId;
        },
        userDisplayName() {
            return this.session?.profile?.nickname || (this.session?.isAnonymous ? '游客模式' : '未登录');
        },
        profile() {
            return this.session?.profile || null;
        },
        avatarUrl() {
            return this.session?.profile?.avatarUrl || '';
        },
        accountMeta() {
            if (!this.isLoggedIn) {
                return '登录后可同步歌单与收藏';
            }
            const profile = this.session?.profile;
            const vip = profile && Number(profile.vipType || 0) > 0 ? '黑胶VIP' : '普通账号';
            return vip + ' · 用户ID ' + (profile ? profile.userId : '');
        },
        libraryStats() {
            return '我的歌单 ' + this.userPlaylists.length
                + ' · 推荐歌单 ' + this.recommendPlaylists.length
                + ' · 每日推荐 ' + this.recommendSongs.length + ' 首';
        },
        tabTitle() {
            return TAB_TITLES[this.activeTab] || '推荐';
        },
        /** Playlists shown by the 推荐歌单 feed (personalised when logged in). */
        feedPlaylists(): PlaylistSummary[] {
            return this.recommendPlaylists;
        },
        activeDownloadCount() {
            return this.downloadTasks.filter((task: DownloadTask) => task.status === 'downloading').length;
        }
    },
    methods: {
        /** Pulse the play button while audio runs.
         *
         *  Only `opacity` changes, so the renderer patches a single node instead
         *  of laying anything out — the earlier lyric work showed how expensive
         *  per-frame layout is on this device. */
        bindPlayerPulse() {
            const apply = (playing: boolean) => {
                if (playing && !this.fabPulseCancel) {
                    this.startPillTick();
                    this.fabPulseCancel = pulse((value: number) => {
                        // The button is not rendered on the search tab; writing a
                        // value there would rebuild the tree 60 times a second for
                        // nothing.
                        if (this.activeTab !== 'search') {
                            this.fabPulse = value;
                        }
                    });
                } else if (!playing && this.fabPulseCancel) {
                    this.fabPulseCancel();
                    this.fabPulseCancel = null;
                    this.fabPulse = 1;
                    this.stopPillTick();
                }
            };
            const handler = (state: any) => {
                apply(!!(state && state.isPlaying));
                // Keep the 我的 page's queue counter in step with the player; it
                // also updates when background playback advances a track.
                const length = Array.isArray(state && state.playlist) ? state.playlist.length : 0;
                if (length !== this.queueLength) {
                    this.queueLength = length;
                }
                const mid = String((state && state.currentTrack && state.currentTrack.sourceId) || '');
                if (mid !== this.currentMid) {
                    this.currentMid = mid;
                }
                const track = (state && state.currentTrack) || null;
                const label = track ? String(track.name || '') + ' · ' + String(track.artist || '') : '';
                if (label !== this.nowPlayingLabel) {
                    this.nowPlayingLabel = label;
                }
                    // [FIX 2.0.7] The pill karaoke NO LONGER lives here: this
                    // handler fires ~1 Hz (one emit per second of audio), which
                    // made the word colours a slideshow ("刷新率好低"). The
                    // fullscreen page is smooth because it runs its OWN 120 ms
                    // lyric tick; the pill now runs the same kind of tick (see
                    // startPillTick/tickPill, started/stopped by apply()).
                    // Only the cheap things stay here: label, mid, queue length.
                    // [2.1.6] Re-anchor the pill clock on every real event. It
                    // used to blank `pillText` here, which dropped the pill to
                    // the song-label branch for a frame at 1 Hz (flicker).
                    this.pillResync();
            };
            this.playerPulseHandler = handler;
            this.currentMid = String((musicPlayer.getState().currentTrack || {}).sourceId || '');
            musicPlayer.on('stateChanged', handler);
            apply(!!musicPlayer.getState().isPlaying);
            this.queueLength = musicPlayer.getState().playlist.length;
        },
        /** [2.0.1] now-pill karaoke helpers — delegate to the shared animation
            (identical maths to the fullscreen page). */
        pillWordClass(w: any) {
            return getWordClass(w, this.pillTime);
        },
        /** [2.1.6] Per-word opacity/lift — the fullscreen page's grey→white
         *  sweep (0.45 → 0.92 over the word's span), quantised to the setting. */
        pillWordStyle(w: any) {
            return getWordStyle(w, this.pillTime, this.pillLiftSteps);
        },
        /** [2.1.40] `true` when this word starts a Latin run, i.e. it is a
         *  Latin letter/digit and the PREVIOUS word is not part of the same
         *  run. Used to put the inter-word gap on the first letter only, so
         *  `hello` renders tight but `foo bar` keeps its space. */
        pillLatinTight(w: any, i: number): boolean {
            const words = this.pillWords || [];
            const text = String((w && w.text) || '');
            if (!LATIN_CHAR.test(text)) return false;
            const prev = i > 0 ? String((words[i - 1] && words[i - 1].text) || '') : '';
            return !LATIN_CHAR.test(prev);
        },
        /** The pill's clock. While playing it extrapolates from the last real
         *  position by wall time (so it advances smoothly between engine
         *  reports); when paused or seeking it snaps to the engine's position. */
        pillClock(): number {
            const state = musicPlayer.getState();
            const pos = musicPlayer.getPosition();
 if (!(state && state.isPlaying)) {
                this.pillSyncPosition = pos;
                this.pillSyncStamp = Date.now();
                return pos;
            }
            // The engine pushes ~1 Hz stateChanged events; re-anchor on them via
            // the `stateChanged` handler (pillSyncPosition = -1 marks "stale").
            // [2.1.41] Re-anchor on EVERY new reported position, not only on a
            // backwards jump. The old anchor was written once and never
            // refreshed, so the clock was literally "wall time since that
            // anchor": any stall (buffering) or any position report slower than
            // the wall clock left a PERMANENT offset — lyrics ran ahead of the
            // vocal for the rest of the track ("歌曲都没播放那个词，词就直接飘走
            // 了"). Anchoring to each fresh sample means the extrapolation only
            // bridges the gap between reports (~0.1–0.25 s) instead of spanning
            // minutes.
            if (this.pillSyncPosition < 0 || pos !== this.pillSyncPosition) {
                // Track how often the engine actually reports, so the `cap`
                // below matches reality on both firmwares (1 Hz platform push vs
                // a faster store-manager).
                if (this.pillSyncPosition >= 0) {
                    const gap = (Date.now() - this.pillSyncStamp) / 1000;
                    if (gap > 0 && gap < 5) this.pillReportGap = gap;
                }
                this.pillSyncPosition = pos;
                this.pillSyncStamp = Date.now();
                return pos;
            }
            // Same reported position as last tick: the engine is between
            // updates, so advance smoothly. The cap must be at least one report
            // interval or the clock would freeze for the remainder of every
            // second (visible karaoke stutter), so it is derived from the
            // interval actually observed instead of a hard-coded value.
            const ahead = (Date.now() - this.pillSyncStamp) / 1000;
            const seen = this.pillReportGap > 0 ? this.pillReportGap : 1.0;
            let cap = seen * 1.5;
            if (cap < 0.3) cap = 0.3;
            else if (cap > 2.0) cap = 2.0;
            return pos + (ahead < cap ? ahead : cap);
        },
        /** Re-anchor on every real player event (called from the stateChanged
         *  handler). A seek backwards or a new track resets the clock. */
        pillResync() {
            this.pillSyncPosition = -1;
        },
        /** [FIX 2.0.7] Pill karaoke clock — 120 ms, reads the player state
            directly instead of waiting for the ~1 Hz stateChanged. Same design
            as the fullscreen page's startLyricTick. Only touches what the pill
            renders (pillTime / pillWords / follow-scroll); a whole-line swap
            resets the scroll to the line start. */
        startPillTick() {
            if (this.pillTick) return;
            this.pillSyncPosition = -1;
            this.pillLineKey = -1;
            this.tickPill();
            // [2.1.16] Period follows the motion setting exactly like the
            // fullscreen page's lyricTickPeriod(): lite 120 / smooth 50 / fine 33.
            // The period is re-evaluated on every tick (see tickPill), so a
            // settings change applies without restarting playback.
            // [2.1.16] Self-scheduling (setTimeout, not setInterval) so a
            // motion change on the settings page applies on the NEXT tick.
            this.pillTick = setTimeout(() => this.pillTickLoop(), this.pillTickPeriod()) as unknown as number;
        },
        pillTickLoop() {
            if (!this.pillTick) return;
            this.tickPill();
            if (!this.pillTick) return; // tickPill may have stopped it
            this.pillTick = setTimeout(() => this.pillTickLoop(), this.pillTickPeriod()) as unknown as number;
        },
        /** [2.1.16] Lyric settings for the pill, re-read from the shared
         *  `lyricConfig` module every tick (four getter calls — the settings
         *  page writes through `saveXxx`, which updates the module variables,
         *  so no event is needed). Mirrors fullscreenPlayer.refreshLyricSettings. */
        syncPillSettings(): { mode: string; alignLeft: boolean; motion: string; showTranslation: boolean } {
            const mode = getLyricMode();
            const alignLeft = getAlignLeft();
            const motion = getLyricMotion();
            const showTranslation = getShowTranslation();
            // 逐行高亮 (line) = colour-only sweep, no lift; 逐字升高 (word)
            // = lift, step count from the motion setting like the fullscreen page.
            const liftSteps = mode === 'line' ? 0 : (motion === 'lite' ? WORD_LIFT_STEPS : WORD_LIFT_STEPS_FINE);
            if (liftSteps !== this.pillLiftSteps) this.pillLiftSteps = liftSteps;
            if (mode !== this.pillSettingMode || alignLeft !== this.pillAlignLeft || motion !== this.pillMotion || showTranslation !== this.pillShowTranslation) {
                // Mode or alignment change needs the row re-laid out: force a
                // rebuild of the current line.
                this.pillSettingMode = mode;
                this.pillAlignLeft = alignLeft;
                this.pillMotion = motion;
                this.pillShowTranslation = showTranslation;
                this.pillLineKey = -1;
                this.pillWordIndex = -1;
            }
            return { mode, alignLeft, motion, showTranslation };
        },
        pillTickPeriod(): number {
            const motion = getLyricMotion();
            if (motion === 'lite') return 120;
            if (motion === 'fine') return 33;
            return 50;
        },
        stopPillTick() {
            if (!this.pillTick) return;
            clearTimeout(this.pillTick);
            this.pillTick = 0;
            this.pillWords = [];
            this.pillText = '';
            this.pillLineKey = -1;
            this.pillWordIndex = -1;
            this.pillShift = 0;
            this.pillMode = 'label';
        },
        tickPill() {
            const state = musicPlayer.getState();
            if (!state || !state.isPlaying) {
                this.stopPillTick();
                return;
            }
            const lines = Array.isArray(state.lyricLines) ? state.lyricLines : [];
            // [2.1.39] Derive the index from the pill's OWN clock instead of
            // reading `state.currentLyricIndex`. The engine only republishes
            // that index on the ~1 Hz `stateChanged` event (`musicPlayer.ts`
            // `updateState`), so the pill kept the previous line for up to a
            // full second after the line change — the "跟得不及时" report. The
            // fullscreen page never had this because it recomputes from its own
            // tick. The offset is added exactly once, here.
            const pos = this.pillClock();
            const idx = this.pillLineIndex(lines, pos);
            const line = idx >= 0 ? lines[idx] : undefined;
            // [2.1.6] Switch branch only on a REAL change. The old code cleared
            // pillText on every ~1 Hz stateChanged and re-set it on the next
            // tick, which dropped the template to the `nowPlayingLabel` branch
            // for one frame — the "flickers between lyric and song name"
            // report.
            if (!line) {
                // No line for the current index: if the track HAS lyrics this is
                // the intro gap — keep showing the label (like the fullscreen
                // page keeps the first line greyed).
                if (lines.length === 0) {
                    if (this.pillMode !== 'label') {
                        this.pillMode = 'label';
                        this.pillWords = [];
                        this.pillText = '';
                    }
                } else if (this.pillMode !== 'label') {
                    this.pillMode = 'label';
                    this.pillWords = [];
                    this.pillText = '';
                    this.pillLineKey = -1;
                }
                return;
            }
            // Settings first: a mode/align change resets pillLineKey so the
            // branch below re-lays the line under the new rules.
            const settings = this.syncPillSettings();
            // [2.1.19] Diagnostic (one line per second, state cadence): index
            // vs the line the pill is showing, to tell "wrong line" from
            // "wrong scroll".
            // `pillKaraokeTime` returns the raw position quantised; the offset
            // is applied once inside `getWordClass` / `currentWordIndex`.
            const t = pillKaraokeTime(pos);
            if (t !== this.pillTime) {
                this.pillTime = t;
            }
            // [2.1.16] 逐行 mode: the pill shows the whole line as text, exactly
            // like the fullscreen page's 'line' branch — no word split, no
            // follow-scroll.
            // [2.1.17] BOTH lyric modes render word-by-word (the settings page:
            // 逐行高亮 = whole line lights up at once, 逐字升高 = the sung
            // word lifts). The only difference for the pill is the lift, which
            // syncPillSettings maps onto pillLiftSteps (0 in line mode).
            if (Array.isArray(line.wordTimings) && line.wordTimings.length) {
                if (this.pillMode !== 'words' || line.time !== this.pillLineKey) {
                    this.pillMode = 'words';
                    this.pillLineKey = line.time;
                    // [2.1.40] REVERTED the 2.1.39 grouping for the pill.
                    // `groupWordTimings` merges a Latin run into ONE group, so
                    // `hello` lit up as a whole word instead of letter by
                    // letter — the user's "首页的歌词倒都没有逐字了". The per-
                    // character timeline is what the pill must keep. The
                    // spacing problem that motivated the grouping (`h e l l o`)
                    // is solved in CSS instead: `pillLatinTight()` adds a class
                    // that drops the inter-character margin inside a Latin run
                    // while leaving the inter-word gap intact. CJK was never
                    // affected either way.
                    this.pillWords = line.wordTimings;
                    this.pillText = '';
                    // [2.1.17] Translation under the words, like the fullscreen
                    // page (settings → 歌词翻译). Follows the same line key.
                    this.pillTranslation = settings.showTranslation ? String(line.translation || '') : '';
                    this.pillWordIndex = -1;
                    this.pillShift = 0;
                }
                // [2.1.39] Index into `pillWords` — the same array the template
                // renders and followPillWord() walks. (Since 2.1.40 that is the
                // raw per-character timeline again; the index still has to be
                // taken from the rendered array, not from `line.wordTimings`,
                // because the symbol merge in the fullscreen page can reorder
                // entries.)
                const idx = currentWordIndex(this.pillWords, pos);
                if (idx !== this.pillWordIndex) {
                    this.pillWordIndex = idx;
                    // [2.1.17] Centre-follow in BOTH modes when 歌词左对齐 is
                    // off (the default = centred). The 2.1.16 build gated it on
                    // `mode === 'word'` by mistake, so 逐行高亮 lost centring.
                    if (!settings.alignLeft) this.followPillWord(idx);
                    else if (this.pillShift !== 0) this.pillShift = 0;
                }
            } else {
                // Line-level lyric (no word timings): show the line text.
                if (this.pillMode !== 'text' || line.time !== this.pillLineKey) {
                    this.pillMode = 'text';
                    this.pillWords = [];
                    this.pillLineKey = line.time;
                    // [2.1.39] This branch never set pillTranslation, so the
                    // translation of the previous word-timed line stayed on
                    // screen for the rest of the track.
                    this.pillTranslation = settings.showTranslation ? String(line.translation || '') : '';
                    this.pillShift = 0;
                }
                const txt = String(line.text || '');
                if (txt !== this.pillText) {
                    this.pillText = txt;
                }
                // [2.1.21] No word timings: advance the row by play progress
                // (linear across the line's span) so a long line scrolls
                // instead of ending in an ellipsis.
                // [2.1.39] `ParsedLyricLine` has no `duration` field (only
                // `time`, `text`, `translation`, `wordTimings`), so this always
                // fell through to the flat 4 s span: a 12 s line finished its
                // scroll at 4 s and a 2 s line never reached the end. Derive the
                // span from the NEXT line's timestamp, which is what the line's
                // real duration is; 4 s stays as the fallback for the last line.
                const nextLine = lines[idx + 1] as any;
                const nextTime = nextLine ? Number(nextLine.time) : 0;
                const dur = Number((line as any).duration) || 0;
                const derived = nextTime > Number(line.time) ? nextTime - Number(line.time) : 0;
                const span = dur > 0 ? dur : (derived > 0 ? derived : 4);
                const frac = Math.max(0, Math.min(1, (pos - (line.time || 0)) / span));
                this.followPillTextEstimated(txt, frac);
            }
        },
        /** Design px per CSS unit: the runtime lays out at the 840px viewport
         *  but the panel height varies (233 on a 960x266 strip, ~267 on an
         *  800x254 X3S-class panel), and every pill metric is written in vh.
         *  The old estimates hard-coded the 233-derived numbers, so on a
         *  taller panel each glyph was ~1.9px too narrow and a 20-char line
         *  drifted ~42px — 18% of the ~237px frame, which is why the sung
         *  word sat right of centre and the tail was clipped there but looked
         *  fine on the 960x266 device. */
        pillVh(): number {
            return viewport().height / 100;
        },
        /** Inner width of `.pill-words` in design px: `.now-pill` is 32vw with
         *  3vh padding either side, the 4.5vh icon and its 1.5vh gap sit to
         *  the left, and `.pill-words` has no padding of its own. */
        pillInnerW(): number {
            const vh = this.pillVh();
            if (this.pillFrameW > 0) return this.pillFrameW;
            return 0.32 * 840 - 3 * vh - 4.5 * vh - 1.5 * vh - 3 * vh;
        },
        /** [2.1.39] Line index for the pill's own clock. Same rule as
         *  `musicPlayer.findCurrentLyricIndex` (offset added once), but run on
         *  every pill tick instead of only on the ~1 Hz state event. Returns
         *  -1 during the intro, before the first line's timestamp. */
        pillLineIndex(lines: any[], pos: number): number {
            if (!lines.length) return -1;
            const target = Math.max(0, pos + LYRIC_TIME_OFFSET);
            let index = -1;
            for (let i = 0; i < lines.length; i += 1) {
                if (target >= Number(lines[i] && lines[i].time)) index = i;
                else break;
            }
            return index;
        },
        /** [2.1.21] Shift for a line-level lyric: the fraction of the line
         *  that has been sung, mapped through the same width model as the
         *  word path (CJK = 1 em, Latin ≈ 0.62 em). */
        followPillTextEstimated(text: string, frac: number) {
            // @font-sm is 5.2vh, not 12px: see pillVh().
            const em = 5.2 * this.pillVh();
            const chars = Array.from(text || '');
            const widths = chars.map((ch) => (ch.charCodeAt(0) > 0x2e7f ? em : em * 0.62));
            const total = widths.reduce((a, b) => a + b, 0);
            const frameW = this.pillInnerW();
            const target = total * frac;
            const shift = Math.max(0, Math.round(Math.min(target - frameW * 0.4, total - frameW + 8)));
            if (shift === this.pillShift) return;
            this.pillShift = shift;
        },
        /** [2.1.11] Keep the sung word centred using REAL node geometry.
         *  The 2.1.9 estimate (CJK = 1 em, Latin ≈ 0.55 em, frame = 520px)
         *  drifted by a character or two PER WORD — cumulative, so by word
         *  15 the sung word sat ~40px right of centre and by the end of a long
         *  line it was clipped at the pill's right edge (device shots
         *  p1/p2: `on the flashbacks won't leav|`). The real pill is ~300px,
         *  not 520, so the estimate was wrong from the first word. Now every
         *  word `<text>` is ref'd and the shift comes from its actual
         *  offsetLeft/offsetWidth, measured after the render lands; the
         *  frame width is measured from the pill itself. Falls back to the
         *  estimate only if a node has not been laid out yet. */
        followPillWord(idx: number) {
            // [2.1.18] Device logs (2.1.13–2.1.17) showed every DOM read as NaN:
            // `<text>` nodes on this runtime expose no offsetLeft/offsetWidth,
            // and `.pill-words` reports no width either, so the measurement
            // path NEVER succeeded and each word change paid a $nextTick +
            // two failed probes. The char-width estimate below is the only
            // model that has ever run; it is now the whole implementation.
            this.followPillWordEstimated(Math.max(0, Math.min(idx, (this.pillWords || []).length - 1)));
        },
        /** Estimation fallback (no node geometry available): CJK = 1 em,
         *  Latin ≈ 0.62 em, frame = the last measured width or the computed
         *  inner width. All three were hard-coded to 233-panel values; see
         *  pillVh() for why that breaks on taller panels. */
        followPillWordEstimated(i: number) {
            const words = this.pillWords;
            const vh = this.pillVh();
            const em = 5.2 * vh;
            // `.lyric-word` margin-right: 0.6vh, BUT [2.1.40] letters inside a
            // Latin run carry `.lyric-word-tight` (margin-right: 0). Measuring
            // every word with the full gap over-counted by 0.6vh per letter, so
            // a 20-letter word drifted ~30px. Mirror the CSS: a word only
            // contributes a trailing gap when the NEXT word does not continue
            // the same Latin run.
            const gap = 0.6 * vh;
            const isLatin = (t: string) => LATIN_CHAR.test(t);
            let x = 0;
            let centre = 0;
            for (let k = 0; k <= i; k++) {
                const txt = String((words[k] as any).text || '');
                let w = 0;
                for (const ch of txt) {
                    w += ch.charCodeAt(0) > 0x2e7f ? em : em * 0.62;
                }
                if (k === i) { centre = x + w / 2; break; }
                const nextTxt = String(((words[k + 1] as any) || {}).text || '');
                const tight = isLatin(txt) && isLatin(nextTxt);
                x += w + (tight ? 0 : gap);
            }
            // Frame width in LAYOUT px, derived from the live panel height
            // instead of the 960x266 measurement (see pillVh()).
            // Target the 45% line: a little left of centre, so there is more
            // lookahead on the right than context on the left (what a karaoke
            // bar does) and the first words of a line still scroll early.
            const frameW = this.pillInnerW();
            const shift = Math.max(0, Math.round(centre - frameW * 0.45));
            if (shift === this.pillShift) return;
            this.pillShift = shift;
        },
        tabClass(tab: HubTab) {
            return this.activeTab === tab ? 'tab-label tab-label-active' : 'tab-label';
        },
        /** [1.0.98] OOBE：run once. Any error here must never block the page.
         *  [1.0.101] Also loads the current quality/dir so the settings steps
         *  show live values instead of guesses. */
        async maybeStartOobe() {
            try {
                const done = await storage.get('oobe_done_v1');
                if (!done) {
                    const q = await storage.get('netease_download_quality');
                    this.oobeQuality = (typeof q === 'number' && q > 0) ? q : 4;
                    const dir = await storage.get('music_download_dir');
                    this.oobeDir = String(dir || '') || '/userdisk/Music';
                    this.oobeStep = 0;
                }
            } catch (error) {
                this.oobeStep = -1;
            }
        },

        /** [1.0.101] OOBE quality chip tap: persist immediately so walking
         *  through the wizard IS the setting; nothing else to confirm. */
        async pickOobeQuality(q: { code: number; name: string; size: string }) {
            this.oobeQuality = q.code;
            try {
                await storage.set('netease_download_quality', q.code);
            } catch (error) {
                console.warn('[OOBE] quality persist failed:', error);
            }
        },
        oobeNext() {
            if (this.oobeStep < this.oobeSteps.length - 1) {
                this.oobeStep += 1;
                return;
            }
            this.finishOobe();
        },
        finishOobe() {
            this.oobeStep = -1;
            void storage.set('oobe_done_v1', true);
        },
        selectTab(tab: HubTab) {
            const changed = this.activeTab !== tab;
            this.activeTab = tab;
            if (changed) {
                this.tabEpoch += 1;
                // The FAB is hidden on search; leaving it mid-pulse would show a
                // dimmed button on return.
                this.fabPulse = 1;
                // Content fade-in. One node, opacity only: the renderer patches it
                // in place, so this costs nothing on the pen's weak GPU path.
                this.panelFade = 0.3;
                if (this.panelFadeCancel) {
                    this.panelFadeCancel();
                }
                this.panelFadeCancel = tween({
                    from: 0.3,
                    to: 1,
                    ms: 190,
                    onFrame: (value: number) => {
                        this.panelFade = value;
                    }
                });
            }
            // [NetEaseMusic] Switching to the search tab must NOT raise the
            // keyboard: the mode switch (歌曲 / 歌手) and the history chips live on
            // this page, and the keyboard covered them the instant the tab was
            // tapped. The editor only opens when the input row is tapped.
            if (tab === 'search') {
                void this.loadSearchHistory();
                void this.loadHotKeywords();
            } else {
                this.closeSearchKeyboard();
            }
            if (tab === 'mine') {
                void this.refreshSession();
            }
        },
        /** The 我的 tab shows account state, so re-read it on entry instead of
         *  trusting whatever mounted() cached (login may have happened in a
         *  pushed page and the hub is re-entered, not re-created). */
        async refreshSession() {
            try {
                this.session = await getLoginStatus();
            } catch (error) {
                console.warn('[onlineMusic] refreshSession error:', String(error));
            }
            await this.loadLocalMusic();
        },
        /** The 我的 tab doubles as the local library: downloads land in the same
         *  `/userdisk/Music` tree the native `getMusicLibrary` scans, and
         *  `PlayableTrack.sourceType: 'local'` plays a path without a stream URL. */
        /** [2.1.34] The 我的 tab only shows a song count, so read it from the
         *  in-memory index that `ensureStartupScan` fills. This used to run
         *  `getMusicLibrary` (another `find` over the whole tree) on every hub
         *  re-entry, duplicating the scan the index had just done. */
        async loadLocalMusic() {
            this.localSongs = getIndexTracks().slice();
        },
        formatSize(bytes: number) {
            const kb = Number(bytes || 0) / 1024;
            if (kb >= 1024) {
                return (kb / 1024).toFixed(1) + 'MB';
            }
            return Math.max(1, Math.round(kb)) + 'KB';
        },
        openRecentPage() {
            $falcon.navTo('neteaseRecent', { sourcePage: 'onlineMusic' });
        },
        openCloudPage() {
            $falcon.navTo('neteaseCloud', { sourcePage: 'onlineMusic' });
        },
        openLocalMusicPage() {
            $falcon.navTo('neteaseLocalMusic', { sourcePage: 'onlineMusic' });
        },
        openDownloadsPage() {
            $falcon.navTo('neteaseDownloads', { sourcePage: 'onlineMusic' });
        },
        async playLocal(track: LocalTrack) {
            const ok = await musicPlayer.play({
                name: track.title,
                path: track.path,
                size: track.size,
                artist: track.artist,
                sourceType: 'local'
            });
            if (ok) {
                $falcon.navTo('fullscreenPlayer', { sourcePage: 'onlineMusic' });
            }
        },
        openSearchKeyboard() {
            const gm = getGlobalModule();
            if (!gm.startTextEdit || this.searchInputUuid) {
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
        closeSearchKeyboard() {
            const gm = getGlobalModule();
            if (gm.closeTextEdit && this.searchInputUuid) {
                gm.closeTextEdit(this.searchInputUuid);
            }
            this.searchInputUuid = '';
        },
        clearSearch() {
            this.searchKeyword = '';
            this.searchSongs = [];
            this.searchArtists = [];
            this.searchAlbumList = [];
            this.searchPage = 1;
            this.searchHasMore = false;
        },
        /** The search tab now shares the hub chrome (rail + head), so the
         *  body band is the same class on every tab. */
        feedBodyClass() {
            return 'feed-body';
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
            this.searchPage = 1;
            try {
                if (this.searchMode === 'artist') {
                    const artists = await searchArtists(keyword, 20, 0);
                    this.searchArtists = artists;
                    this.searchHasMore = artists.length >= 20;
                } else if (this.searchMode === 'album') {
                    const page = await searchAlbums(keyword, 0, 20);
                    this.searchAlbumList = page.items;
                    this.searchHasMore = page.total > page.items.length;
                } else {
                    const songs = await searchMusic(keyword, 1, 20, 'netease');
                    this.searchSongs = songs;
                    this.searchHasMore = songs.length >= 20;
                }
                await this.saveHistory(keyword);
            } catch (error) {
                console.log('[onlineMusic] search error:', error);
                if (this.searchMode === 'artist') {
                    this.searchArtists = [];
                } else if (this.searchMode === 'album') {
                    this.searchAlbumList = [];
                } else {
                    this.searchSongs = [];
                }
                this.searchHasMore = false;
            } finally {
                this.searchLoading = false;
            }
        },
        /** Next page of whichever result kind is active. */
        async loadMoreSearch() {
            const keyword = this.searchKeyword.trim();
            if (!keyword || this.searchLoadingMore || !this.searchHasMore) {
                return;
            }
            this.searchLoadingMore = true;
            const nextPage = this.searchPage + 1;
            try {
                if (this.searchMode === 'artist') {
                    const artists = await searchArtists(keyword, 20, this.searchPage * 20);
                    if (artists.length) {
                        this.searchArtists = this.searchArtists.concat(artists);
                        this.searchPage = nextPage;
                    }
                    this.searchHasMore = artists.length >= 20;
                } else if (this.searchMode === 'album') {
                    /* Albums page by offset: `/cloudsearch` caps `limit` at 100,
                     *  so walk 20 at a time from the current length. */
                    const page = await searchAlbums(keyword, this.searchAlbumList.length, 20);
                    if (page.items.length) {
                        this.searchAlbumList = this.searchAlbumList.concat(page.items);
                        this.searchPage = nextPage;
                    }
                    this.searchHasMore = page.total > this.searchAlbumList.length && page.items.length > 0;
                } else {
                    const songs = await searchMusic(keyword, nextPage, 20, 'netease');
                    if (songs.length) {
                        this.searchSongs = this.searchSongs.concat(songs);
                        this.searchPage = nextPage;
                    }
                    this.searchHasMore = songs.length >= 20;
                }
            } catch (error) {
                console.log('[onlineMusic] loadMoreSearch error:', error);
            } finally {
                this.searchLoadingMore = false;
            }
        },
        shouldLoadMoreSearch(event?: any): boolean {
            // The event carries no viewport size on this platform (official
            // scroller docs: contentSize + contentOffset only), so the band
            // height comes from the layout — see utils/listLayout.ts.
            return reachedListEnd(event, SEARCH_VIEWPORT_HEIGHT);
        },
        /** Native "reached the end" event — fires without offset math, so it is
         *  the reliable trigger when the event payload is incomplete. */
        onSearchLoadMore() {
            if (!this.searchHasMore || this.searchLoadingMore) {
                return;
            }
            void this.loadMoreSearch();
        },
        /** Songs grouped into home-feed style rows (6 cards per row). */
        searchSongRows(): Song[][] {
            return chunkRows(this.searchSongs);
        },
        searchAlbumRows(): AlbumSummary[][] {
            return chunkRowsFor(this.searchAlbumList);
        },
        /** True when the playlist belongs to the logged-in account (it is in
         *  `userPlaylists`); recommended playlists only get 收藏 in the sheet. */
        isOwnPlaylist(playlist: PlaylistSummary): boolean {
            return this.userPlaylists.some((p: PlaylistSummary) => p.id === playlist.id);
        },
        userPlaylistRows(): PlaylistSummary[][] {
            return chunkRows(this.userPlaylists);
        },
        recommendPlaylistRows(): PlaylistSummary[][] {
            return chunkRows(this.recommendPlaylists);
        },
        /** Append the next page of 推荐歌单.
         *
         *  `/personalized` shuffles, so consecutive offsets overlap; duplicates
         *  are dropped by id. Paging stops once a page brings nothing new (the
         *  server is repeating itself) or comes back short. */
        async loadMorePlaylists() {
            if (this.playlistLoadingMore || !this.playlistHasMore) {
                return;
            }
            this.playlistLoadingMore = true;
            try {
                const page = await getPlaylistSquarePage(this.playlistOffset, PLAYLIST_PAGE_SIZE);
                const seen: Record<string, boolean> = {};
                this.recommendPlaylists.forEach((item) => {
                    seen[String(item.id)] = true;
                });
                const fresh = page.items.filter((item) => !seen[String(item.id)]);
                if (fresh.length) {
                    this.recommendPlaylists = this.recommendPlaylists.concat(fresh);
                }
                this.playlistOffset += page.items.length;
                // Stop on a short page, or when the server's total is reached.
                this.playlistHasMore = page.items.length >= PLAYLIST_PAGE_SIZE
                    && (!page.total || this.playlistOffset < page.total);
            } catch (error) {
                console.warn('[onlineMusic] loadMorePlaylists error:', String(error));
            } finally {
                this.playlistLoadingMore = false;
            }
        },
        onPlaylistLoadMore() {
            if (!this.playlistHasMore || this.playlistLoadingMore) {
                return;
            }
            void this.loadMorePlaylists();
        },
        handlePlaylistScroll(event?: any) {
            if (!this.playlistHasMore || this.playlistLoadingMore || this.playlistLoadTimer) {
                return;
            }
            const now = Date.now();
            if (now - this.lastPlaylistLoadAt < 700 || !reachedListEnd(event, PLAYLIST_VIEWPORT_HEIGHT)) {
                return;
            }
            this.playlistLoadTimer = setTimeout(() => {
                this.playlistLoadTimer = 0;
                this.lastPlaylistLoadAt = Date.now();
                void this.loadMorePlaylists();
            }, 120);
        },
        handleSearchScroll(event?: any) {
            if (!this.searchHasMore || this.searchLoadingMore || this.searchLoadTimer) {
                return;
            }
            const now = Date.now();
            if (now - this.lastLoadMoreAt < 700 || !this.shouldLoadMoreSearch(event)) {
                return;
            }
            this.searchLoadTimer = setTimeout(() => {
                this.searchLoadTimer = 0;
                this.lastLoadMoreAt = Date.now();
                void this.loadMoreSearch();
            }, 120);
        },
        /** [NetEaseMusic] Falcon only supports conditional classes, so the active
         *  mode is expressed as two whole class names rather than a modifier. */
        searchModeClass(mode: 'song' | 'artist' | 'album') {
            return this.searchMode === mode ? 'search-mode search-mode-active' : 'search-mode';
        },
        setSearchMode(mode: 'song' | 'artist' | 'album') {
            if (this.searchMode === mode) {
                return;
            }
            this.searchMode = mode;
            if (this.searchKeyword.trim()) {
                void this.runSearch();
            }
        },
        openArtistPage(artist: ArtistSummary) {
            $falcon.navTo('neteaseArtist', {
                id: artist.id,
                name: artist.name
            });
        },
        openAlbumPage(album: AlbumSummary) {
            $falcon.navTo('neteaseAlbum', {
                id: album.id,
                name: album.name
            });
        },
        refreshFeed() {
            // Reload the feed that is actually on screen; the other two keep
            // their cache until the user switches back to them.
            if (this.feedMode === 'fm') {
                this.fmSongs = [];
                void this.ensureFeedMode('fm');
                return;
            }
            if (this.feedMode === 'playlists') {
                this.recommendPlaylists = [];
                void this.refreshOverview().then(() => this.ensureFeedMode('playlists'));
                return;
            }
            this.refreshOverview();
        },
        feedModeClass(mode: FeedMode) {
            return this.feedMode === mode ? 'feed-seg feed-seg-active' : 'feed-seg';
        },
        setFeedMode(mode: FeedMode) {
            if (this.feedMode === mode) {
                return;
            }
            this.feedMode = mode;
            void this.ensureFeedMode(mode);
        },
        /** Fetch the feed the user just switched to, once. */
        async ensureFeedMode(mode: FeedMode) {
            try {
                if (mode === 'songs' && this.recommendSongs.length === 0) {
                    const session = this.session;
                    const loggedIn = !!session?.profile?.userId && !session.isAnonymous;
                    this.recommendSongs = loggedIn
                        ? await getRecommendSongs(30)
                        : await getFallbackSongs(30);
                } else if (mode === 'playlists') {
                    // One source for every page so the offset stays meaningful.
                    // `mounted()` already filled the list from the personalised
                    // home block, so adopt that as page 0 instead of fetching a
                    // second, unrelated first page (which made the offset and the
                    // rendered length disagree).
                    if (this.recommendPlaylists.length === 0) {
                        const first = await getPlaylistSquarePage(0, PLAYLIST_PAGE_SIZE);
                        this.recommendPlaylists = first.items;
                        this.playlistOffset = first.items.length;
                        this.playlistHasMore = first.items.length >= PLAYLIST_PAGE_SIZE;
                    } else if (this.playlistOffset === 0) {
                        this.playlistOffset = this.recommendPlaylists.length;
                        this.playlistHasMore = true;
                    }
                } else if (mode === 'fm' && this.fmSongs.length === 0) {
                    this.fmSongs = await getPersonalFmSongs(12);
                }
            } catch (error) {
                console.warn('[onlineMusic] ensureFeedMode error:', String(error));
                this.statusText = '加载失败';
            }
        },
        /** Hero card: start the daily mix from the top with the whole list queued,
         *  so "每日推荐" behaves like a station instead of a single song. */
        playAllRecommended() {
            const first = this.recommendSongs[0];
            if (!first) {
                this.showStatus('暂无推荐歌曲');
                return;
            }
            void this.openSongPage(first, this.recommendSongs);
        },
        /** FM rows are songs, so they open the song page like any other row —
         *  but with the FM list as the queue plus an endless-queue hook, which is
         *  what makes the radio keep playing past the 12 fetched tracks. */
        openFmSong(song: Song) {
            const extender = async () => {
                const more = await getPersonalFmSongs(6);
                if (more.length) {
                    this.fmSongs = this.fmSongs.concat(more);
                }
                return more.map(toPlayableTrack);
            };
            // [FIX 2.1.6] Honour the 「点击歌曲」 setting like every other row
            // (cardTap / album / artist / search / recent): 'detail' opens the
            // page WITHOUT playing, 'play' starts the radio. The old code
            // always opened the page and played — "FM ignores the setting".
            const play = getSongTapAction() === 'play';
            // [2.1.16] 'play' means PLAY, not "open the page and start it": the
            // page must stay where it is, exactly like cardTap → playFromCard.
            // The 2.1.6 change still routed through openSongPage (which navigates
            // to the detail page) — the "still doesn't follow the setting"
            // report. Only 'detail' opens the page (without playing).
            if (play) {
                const tracks = this.fmSongs.map(toPlayableTrack);
                const index = this.fmSongs.findIndex((s) => s.mid === song.mid);
                musicPlayer.setPlaylist(tracks, `netease:${song.mid}`);
                // setPlaylist() clears the extender, so install it after.
                musicPlayer.setQueueExtender(extender);
                void musicPlayer.play(tracks[index], { playlistIndex: index });
                return;
            }
            void this.openSongPage(song, false);
        },
        /** Horizontal rail: fetch another FM batch when the tail is reached. */
        async loadMoreFm() {
            if (this.fmLoadingMore) {
                return;
            }
            this.fmLoadingMore = true;
            try {
                const more = await getPersonalFmSongs(6);
                if (more.length) {
                    this.fmSongs = this.fmSongs.concat(more);
                }
            } catch (error) {
                console.log('[onlineMusic] loadMoreFm error:', error);
            } finally {
                this.fmLoadingMore = false;
            }
        },
        handleFmScroll(event?: any) {
            if (this.fmLoadingMore) {
                return;
            }
            // FM is a vertical PenMusic song list now, so the axis is Y and the
            // viewport is the content height (canvas height minus the head).
            if (reachedListEnd(event, FM_VIEWPORT_HEIGHT, 160, 'y')) {
                void this.loadMoreFm();
            }
        },
        /** [NetEaseMusic] the round button in the bottom-left corner. */
        openFullscreenPlayer() {
            $falcon.navTo('fullscreenPlayer', { sourcePage: 'onlineMusic' });
        },
        /** Guest mode replaces whatever session is stored, and losing a
         *  QR-login account means scanning again — so it asks first. */
        askGuestMode() {
            this.confirmGuest = true;
        },
        cancelGuestMode() {
            this.confirmGuest = false;
        },
        async loginGuest() {
            this.confirmGuest = false;
            const session = await loginAnonymously();
            if (session) {
                this.session = session;
                await this.loadUserPlaylists();
            }
        },
        logoutCurrent() {
            this.confirmLogout = true;
        },
        cancelLogout() {
            this.confirmLogout = false;
        },
        async doLogout() {
            this.confirmLogout = false;
            await logoutNetease();
            this.session = null;
            this.userPlaylists = [];
            this.showStatus('已退出登录');
        },
        async loadUserPlaylists() {
            const uid = this.session?.profile?.userId;
            if (!uid) {
                this.userPlaylists = [];
                return;
            }
            try {
                this.userPlaylists = await getUserPlaylists(uid);
            } catch (error) {
                console.log('[onlineMusic] user playlists error:', error);
                this.userPlaylists = [];
            }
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
                this.session = await getLoginStatus();
                const homeData = await getNeteaseHomeData(30);
                this.recommendSongs = homeData.recommendSongs;
                this.recommendPlaylists = homeData.recommendPlaylists;
                this.userPlaylists = homeData.userPlaylists || [];
                if (!this.recommendSongs.length && !this.recommendPlaylists.length) {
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
            this.searchHistory = nextHistory.slice(0, 8);
        },
        /** Recent keywords, shown while the result list is still empty so the
         *  search tab is useful without opening the keyboard first. */
        /** Fetched once; the list barely changes during a session. */
        async loadHotKeywords() {
            if (this.hotKeywords.length) {
                return;
            }
            try {
                this.hotKeywords = await getHotSearchKeywords(8);
            } catch (error) {
                console.warn('[onlineMusic] hot keywords error:', String(error));
            }
        },
        async loadSearchHistory() {
            try {
                const stored = await storage.get(SEARCH_HISTORY_KEY);
                this.searchHistory = Array.isArray(stored) ? stored.slice(0, 8) : [];
            } catch (error) {
                console.log('[onlineMusic] loadSearchHistory error:', error);
                this.searchHistory = [];
            }
        },
        /** Wipes the stored keyword list. The chips are the only place the
         *  history shows up, so the same button lives at the end of each of the
         *  three scrollers (songs / artists / albums). */
        async clearSearchHistory() {
            this.searchHistory = [];
            try {
                await storage.set(SEARCH_HISTORY_KEY, []);
                this.showStatus('搜索记录已清除');
            } catch (error) {
                console.log('[onlineMusic] clearSearchHistory error:', error);
            }
        },
        /** Re-run a stored keyword without the keyboard. */
        pickHistory(keyword: string) {
            const next = String(keyword || '').trim();
            if (!next) return;
            this.searchKeyword = next;
            void this.runSearch();
        },
        openLoginPage() {
            $falcon.navTo('neteaseLogin', {});
        },
        openSettingsPage() {
            $falcon.navTo('settingsPage', {});
        },
        // --------------------------------------------- 歌单管理（1.0.92）
        /** Tap-guard twin of `cardTap`: the native layer emits a click right
         *  after a long-press, which would otherwise open the playlist page on
         *  the way to the manage sheet. */
        playlistTap(playlist: PlaylistSummary) {
            if (Date.now() - (this.holdAt || 0) < 3000) return;
            this.openPlaylistPage(playlist);
        },
        /** Long-press on MY playlist → manage sheet (rename/delete); on a
         *  recommended playlist → collect confirm. */
        playlistHold(playlist: PlaylistSummary) {
            this.holdAt = Date.now();
            this.manageConfirmDelete = false;
            this.managePlaylist = playlist;
            this.manageModalVisible = true;
        },
        openCreatePlaylist() {
            this.managePlaylist = null;
            this.manageInputMode = 'create';
            this.startPlaylistNameKeyboard('');
        },
        closeManageModal() {
            this.manageModalVisible = false;
            this.managePlaylist = null;
            this.manageConfirmDelete = false;
        },
        async confirmManageAction() {
            if (this.manageBusy || !this.managePlaylist) return;
            const playlist = this.managePlaylist;
            this.manageBusy = true;
            try {
                if (!this.manageConfirmDelete) {
                    this.manageConfirmDelete = true;
                    this.showStatus('再点一次确认删除');
                    return;
                }
                const ok = await deletePlaylist(playlist.id);
                this.showStatus(ok ? '歌单已删除' : '删除失败');
                if (ok) {
                    this.closeManageModal();
                    await this.loadUserPlaylists();
                }
            } finally {
                this.manageBusy = false;
            }
        },
        renameFromManageModal() {
            if (!this.managePlaylist || this.manageBusy) return;
            this.manageInputMode = 'rename';
            this.startPlaylistNameKeyboard(this.managePlaylist.name);
        },
        /** [1.0.92] Collect a recommended playlist into the account. */
        async subscribeFromManageModal() {
            if (!this.managePlaylist || this.manageBusy) return;
            this.manageBusy = true;
            try {
                const ok = await subscribePlaylist(this.managePlaylist.id, true);
                this.showStatus(ok ? '已收藏到我的歌单' : '收藏失败');
                if (ok) {
                    this.closeManageModal();
                    await this.loadUserPlaylists();
                }
            } finally {
                this.manageBusy = false;
            }
        },
        startPlaylistNameKeyboard(initial: string) {
            const gm = getGlobalModule();
            if (!gm || !gm.startTextEdit || this.manageInputUuid) return;
            this.manageInputUuid = gm.startTextEdit(JSON.stringify({
                text: initial,
                placeholder: this.manageInputMode === 'create' ? '新歌单名称' : '歌单名称',
                placeholderColor: '#878A99',
                autofocus: true,
                maxlength: 40,
                showCursor: true,
                cursorColor: '#ec4141',
                cursorSize: 3,
                confirmButtonDisabledOnTextEmpty: true,
                inputType: 'ZhCNPreferred',
                multiLinesEditVisible: false,
                capsLockSwitchOn: false,
                enterButtonText: '确定'
            }));
            if (this.manageEditFinished) return;
            this.manageEditFinished = async (uuid: string, jsonData: string) => {
                if (uuid !== this.manageInputUuid) return;
                this.manageInputUuid = '';
                let name = '';
                try {
                    const result = JSON.parse(jsonData);
                    if (!result.editConfirmed) return;
                    name = String(result.text || '').replace(/\n/g, ' ').trim();
                } catch (error) {
                    console.log('[onlineMusic] playlist name parse error:', error);
                    return;
                }
                if (!name) return;
                this.manageBusy = true;
                try {
                    if (this.manageInputMode === 'create') {
                        const created = await createPlaylist(name);
                        this.showStatus(created ? '歌单已创建' : '创建失败');
                    } else if (this.manageInputMode === 'rename' && this.managePlaylist) {
                        const ok = await renamePlaylist(this.managePlaylist.id, name);
                        this.showStatus(ok ? '已重命名' : '重命名失败');
                    }
                    await this.loadUserPlaylists();
                } finally {
                    this.manageBusy = false;
                    this.manageInputMode = '';
                }
            };
            if (gm.textEditFinished) {
                gm.textEditFinished.on(this.manageEditFinished);
            }
        },
        openPlaylistPage(playlist: PlaylistSummary) {
            $falcon.navTo('neteasePlaylist', {
                id: playlist.id,
                name: playlist.name
            });
        },
        /** `autoPlay` makes the detail page start playback on arrival, so a
         *  tap on a home card is one action instead of 首页 → 详情 → 播放. */
        /** Tap a card to start playing immediately.
         *
         *  Playing a song used to be 首页 → 歌曲详情页 → 点播放: three taps for the
         *  single most common action on the page. The queue and the first track
         *  are the same objects either way, so the intermediate page is
         *  skipped; it stays reachable from the fullscreen player's title. */
        /**
         * Long-press opens the song page; tap plays.
         *
         * `@longpress` is supported by the runtime (500 ms hold), with two
         * traps taken from the reference pen app: the handler must not be bound
         * under a reserved gesture name (`tap`/`longpress`/`swipe`) on a custom
         * component, and the native layer still emits a click after the hold —
         * which used to start playback on the way to the detail page. The click
         * right after a hold is therefore swallowed for 3 s.
         */
        isCurrent(song: Song): boolean {
            return !!this.currentMid && song.mid === this.currentMid;
        },
        cardTap(song: Song) {
            if (Date.now() - (this.holdAt || 0) < 3000) return;
            // [2.0.0] 「点击歌曲」设置：detail 模式下点击打开详情页（不自动
            // 播放），play 模式（默认）直接播。长按始终开详情页。
            if (getSongTapAction() === 'detail') {
                this.openSongPage(song, false);
                return;
            }
            this.playFromCard(song);
        },
        cardHold(song: Song) {
            this.holdAt = Date.now();
            this.openSongPage(song, false);
        },
        playFromCard(song: Song, queue?: Song[]) {
            const source = queue && queue.length ? queue : this.queueForCurrentFeed();
            const index = source.findIndex((item) => item.mid === song.mid);
            if (!source.length || index < 0) {
                void this.openSongPage(song, true);
                return;
            }
            const tracks = source.map(toPlayableTrack);
            musicPlayer.setPlaylist(tracks, `netease:${song.mid}`);
            void musicPlayer.play(tracks[index], { playlistIndex: index });
        },
        async openSongPage(song: Song, queue?: Song[] | boolean, extender?: (() => Promise<any[]>) | null) {
            // `queue` doubles as the intent flag: a boolean says play-or-look,
            // an explicit Song[] (playAllRecommended / openFmSong) means play.
            const startPlaying = typeof queue === 'boolean' ? queue : !!queue;
            if (typeof queue === 'boolean') queue = undefined;
            // [FIX 2.1.6] A long-press (startPlaying === false) is a LOOK, not
            // a play: it must not touch the live queue. Replacing the queue on
            // the way to the detail page made the queue panel / next-track
            // logic silently switch to the held song's feed. Only a
            // tap-to-play entry installs the queue (and its extender).
            const source = queue || this.queueForCurrentFeed();
            if (startPlaying && source.length > 0) {
            // [FIXED] The queue used to be hard-wired to `recommendSongs`, so a
            // private-FM row queued the daily-recommend list instead of the FM
            // list — playback stopped after one track and the queue panel showed
            // the wrong songs. The feed the row came from now supplies the queue.
                musicPlayer.setPlaylist(source.map(toPlayableTrack), `netease:${song.mid}`);
                // Must come after setPlaylist(): that call deliberately clears any
                // previous extender, so installing it earlier would be a no-op.
                musicPlayer.setQueueExtender(extender || null);
            }
            const detailPayload = {
                id: song.mid,
                name: song.name,
                singer: song.singer,
                album: song.album,
                cover: song.albumImg,
                duration: song.duration,
                fee: song.fee || 0,
                contextType: this.feedMode === 'fm' ? 'personalFm' : 'homeRecommend',
                contextName: this.feedMode === 'fm' ? '私人FM' : '推荐歌曲',
                contextSongs: source,
                autoPlay: startPlaying
            };
            // [PENMUSIC-PORT] pending store first: navTo re-entry keeps stale
            // $page.options (the stale-song bug), this bypasses it.
            setPendingSongDetail(detailPayload);
            $falcon.navTo('neteaseSongDetail', detailPayload);
        },
        /** Songs that make up the queue for the feed currently on screen. */
        queueForCurrentFeed(): Song[] {
            if (this.activeTab === 'search') {
                return this.searchSongs;
            }
            if (this.activeTab === 'daily' && this.feedMode === 'fm') {
                return this.fmSongs;
            }
            return this.recommendSongs;
        },
    }
});
