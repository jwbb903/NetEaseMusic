/**
 * [RECOVERED] ui/src/pages/neteasePlaylistList.ts
 *
 * Recovered from `neteasePlaylistList.js.bin` (QuickJS 2020-07-05, bytecode
 * version 1, 151 atoms, 13 functions, 1 export `default`).
 *
 * Evidence:
 *   amr_recovery/disasm/neteasePlaylistList.txt   (opcodes = ground truth)
 *   amr_recovery/PLANS/JS-neteasePlaylistList.md
 *   amr_recovery/skeletons/neteasePlaylistList.md
 *   amr_recovery/atoms/neteasePlaylistList.txt
 *
 * Confidence: HIGH for structure, control flow, and every string / property /
 * method name — those are byte-exact in the atom table (RECONSTRUCTION_RULES.md
 * §1; minifiers do not rename property accesses). LOW for TypeScript types
 * (erased before bytecode) and local identifier names (mangled).
 *
 * DELTA vs the surviving v1.6.39 source (see PLANS/JS-neteasePlaylistList.md):
 *   - 22 certainly-lost symbols, all compiler output, no hand-written code:
 *       css-key (16)    alignItems backgroundColor borderColor borderRadius
 *                       borderWidth flexDirection fontSize justifyContent
 *                       marginBottom marginTop minHeight paddingBottom
 *                       paddingRight paddingTop scrollDirection textAlign
 *                       — resolved into neteasePlaylistList.less literals + ledger
 *       vue-render (6)  $createElement __file _self _withStripped attrs
 *                       staticClass — reproduced by the template + ledger in
 *                       neteasePlaylistList.vue
 *   - Every data field and method below matches the bytecode function table:
 *     data / mounted / loadPlaylists / loadMore / shouldLoadMore / handleScroll /
 *     openPlaylist. No hand-written behaviour was lost.
 *   - The shipped bundle also lists `sixi`, `./db-3026c2f4.js` and
 *     `./paths-1027f638.js` in its import graph for side effects; they contribute
 *     no recovered hand-written code and are intentionally omitted here.
 */

import { defineComponent } from 'vue';
import { getLoginStatus, getUserPlaylistPage, NeteaseSession, PlaylistSummary } from '../utils/musicApi';

const PLAYLIST_PAGE_SIZE = 20;

export default defineComponent({
    data() {
        return {
            $page: {} as FalconPage<{}>,
            session: null as NeteaseSession | null,
            playlists: [] as PlaylistSummary[],
            nextOffset: 0,
            hasMore: false,
            isLoading: false,
            isLoadingMore: false,
            statusText: '',
            autoLoadTimer: 0 as any,
            lastLoadMoreAt: 0
        };
    },
    async mounted() {
        await this.loadPlaylists();
    },
    methods: {
        async loadPlaylists() {
            this.isLoading = true;
            this.statusText = '';
            try {
                this.session = await getLoginStatus();
                const userId = this.session?.profile?.userId;
                if (!userId || this.session?.isAnonymous) {
                    this.statusText = '请先登录网易云账号';
                    return;
                }
                const page = await getUserPlaylistPage(userId, PLAYLIST_PAGE_SIZE, 0);
                this.playlists = page.playlists;
                this.nextOffset = page.nextOffset;
                this.hasMore = page.hasMore;
                if (!this.playlists.length) {
                    this.statusText = '暂无我的歌单';
                }
            } catch (error) {
                console.log('[neteasePlaylistList] loadPlaylists error:', error);
                this.statusText = '歌单加载失败';
            } finally {
                this.isLoading = false;
            }
        },
        async loadMore() {
            const userId = this.session?.profile?.userId;
            if (!this.hasMore || this.isLoadingMore || !userId) return;
            this.isLoadingMore = true;
            try {
                const page = await getUserPlaylistPage(userId, PLAYLIST_PAGE_SIZE, this.nextOffset);
                this.playlists = this.playlists.concat(page.playlists);
                this.nextOffset = page.nextOffset;
                this.hasMore = page.hasMore;
            } catch (error) {
                console.log('[neteasePlaylistList] loadMore error:', error);
                this.statusText = '加载更多失败';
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
        openPlaylist(playlist: PlaylistSummary) {
            $falcon.navTo('neteasePlaylist', {
                id: playlist.id,
                name: playlist.name
            });
        }
    }
});
