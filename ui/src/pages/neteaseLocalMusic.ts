import { defineComponent } from 'vue';
import { musicDownloader } from '../utils/musicService';
import { musicPlayer } from '../utils/musicPlayer';
import { chunkRows } from '../utils/listLayout';

interface LocalTrack {
    path: string;
    size: number;
    title: string;
    artist: string;
}

/**
 * 本地音乐 — its own page.
 *
 * The list used to be an inline scroller inside the 我的 tab, squeezed between
 * the identity card and the 48px tab bar. That left it a few dozen pixels tall,
 * so a single row was clipped in half and the rest was unreachable. Downloads
 * land in the same `/userdisk/Music` tree the native library scans, so the page
 * only has to list that directory and hand a path to the player with
 * `sourceType: 'local'`.
 */
export default defineComponent({
    data() {
        return {
            $page: {} as FalconPage<{ sourcePage?: string }>,
            tracks: [] as LocalTrack[],
            isLoading: false
        };
    },
    async mounted() {
        await this.reload();
    },
    methods: {
        rows() {
            return chunkRows(this.tracks);
        },
        async reload() {
            this.isLoading = true;
            try {
                const files = await musicDownloader.getDownloadedMusic();
                this.tracks = (files || []).map((file: { name: string; path: string; size: number }) => {
                    const base = String(file.name || file.path || '').replace(/\.[^.]+$/, '');
                    // Downloads are named `<title> - <artist>.<ext>`; a file that
                    // does not follow that shape is still playable, just untitled.
                    const parts = base.split(' - ');
                    return {
                        path: file.path,
                        size: Number(file.size || 0),
                        title: parts.length > 1 ? parts[0] : base,
                        artist: parts.length > 1 ? parts[1] : '本地文件'
                    };
                });
            } catch (error) {
                console.warn('[neteaseLocalMusic] scan error:', String(error));
                this.tracks = [];
            } finally {
                this.isLoading = false;
            }
        },
        async play(track: LocalTrack) {
            const ok = await musicPlayer.play({
                name: track.title,
                path: track.path,
                size: track.size,
                artist: track.artist,
                sourceType: 'local'
            });
            if (ok) {
                $falcon.navTo('fullscreenPlayer', { sourcePage: 'neteaseLocalMusic' });
            }
        },
        goBack() {
            $falcon.back();
        }
    }
});
