import { defineComponent } from 'vue';
import { musicDownloader } from '../utils/musicService';
import { musicPlayer } from '../utils/musicPlayer';

interface LocalTrack {
    path: string;
    size: number;
    title: string;
    artist: string;
    /** Sibling cover written by the downloader, when one exists. */
    cover: string;
    duration: number;
    /** Extension, shown as the fallback badge when there is no cover. */
    format: string;
}

const AUDIO_EXT = /\.(mp3|flac|m4a|aac|wav|ogg|opus|ape)$/i;
const IMAGE_EXT = /\.(jpg|jpeg|png|webp)$/i;

/** `a/b/c.mp3` → `a/b/c`, keeping directories intact. */
function stripExtension(path: string): string {
    const slash = path.lastIndexOf('/');
    const dot = path.lastIndexOf('.');
    return dot > slash ? path.substring(0, dot) : path;
}

function baseName(path: string): string {
    const slash = path.lastIndexOf('/');
    return slash >= 0 ? path.substring(slash + 1) : path;
}

/**
 * 本地音乐 — its own page.
 *
 * The list used to be an inline scroller inside the 我的 tab, squeezed between
 * the identity card and the 48px tab bar. That left it a few dozen pixels tall,
 * so a single row was clipped in half and the rest was unreachable.
 *
 * Local files carry no metadata, so the downloader's naming convention is the
 * only source of title/artist (`<title> - <artist>.<ext>`), and the cover is the
 * sibling image the downloader writes next to the audio.
 */
export default defineComponent({
    data() {
        return {
            $page: {} as FalconPage<{ sourcePage?: string }>,
            tracks: [] as LocalTrack[],
            keyword: '',
            isLoading: false
        };
    },
    async mounted() {
        await this.reload();
    },
    computed: {
        /** Case-insensitive match on title or artist. */
        visibleTracks(): LocalTrack[] {
            const needle = this.keyword.trim().toLowerCase();
            if (!needle) return this.tracks;
            return this.tracks.filter((track) =>
                track.title.toLowerCase().indexOf(needle) >= 0
                || track.artist.toLowerCase().indexOf(needle) >= 0);
        }
    },
    methods: {
        onKeywordChange(event: any) {
            this.keyword = String((event && event.detail && event.detail.value) || '').trim();
        },
        clearKeyword() {
            this.keyword = '';
        },
        formatDuration(seconds: number): string {
            const total = Math.max(0, Math.round(Number(seconds || 0)));
            if (!total) return '';
            const minutes = Math.floor(total / 60);
            const rest = total % 60;
            return minutes + ':' + (rest < 10 ? '0' + rest : String(rest));
        },
        async reload() {
            this.isLoading = true;
            try {
                const files = await musicDownloader.getDownloadedMusic();
                const list = Array.isArray(files) ? files : [];
                // Covers are separate files in the same directory; build the set
                // first so a track only claims a cover that really exists.
                const images: Record<string, string> = {};
                list.forEach((file: { name?: string; path?: string }) => {
                    const path = String(file.path || '');
                    if (IMAGE_EXT.test(path)) images[stripExtension(path).toLowerCase()] = path;
                });
                const tracks: LocalTrack[] = [];
                list.forEach((file: { name?: string; path?: string; size?: number }) => {
                    const path = String(file.path || '');
                    if (!path || !AUDIO_EXT.test(path)) return;
                    const base = String(file.name || baseName(path)).replace(/\.[^.]+$/, '');
                    // Downloads are named `<title> - <artist>`; anything else is
                    // still playable, just untitled.
                    const parts = base.split(' - ');
                    const size = Number(file.size || 0);
                    const ext = (path.match(/\.([^.]+)$/) || ['', ''])[1] || '';
                    tracks.push({
                        path,
                        size,
                        title: parts.length > 1 ? parts[0] : base,
                        artist: parts.length > 1 ? parts[1] : '本地文件',
                        cover: images[stripExtension(path).toLowerCase()] || '',
                        // Bytes per second of a 320 kbps MP3 is a rough but
                        // useful estimate; exact duration needs a decode.
                        duration: size > 0 ? Math.round(size / 40000) : 0,
                        format: ext.toUpperCase()
                    });
                });
                this.tracks = tracks;
            } catch (error) {
                console.warn('[neteaseLocalMusic] scan error:', String(error));
                this.tracks = [];
            } finally {
                this.isLoading = false;
            }
        },
        /** Play a track, with the whole local library as the queue so 下一首 and
         *  the play-queue panel work exactly as they do for streamed songs. */
        async play(track: LocalTrack) {
            const list = this.visibleTracks;
            const queue = list.map((item) => ({
                name: item.title,
                path: item.path,
                size: item.size,
                artist: item.artist,
                cover: item.cover,
                duration: item.duration,
                sourceType: 'local' as const
            }));
            const current = queue.find((item) => item.path === track.path);
            if (!current) return;
            musicPlayer.setPlaylist(queue as any[], current.path);
            const ok = await musicPlayer.play(current as any);
            if (ok) {
                $falcon.navTo('fullscreenPlayer', { sourcePage: 'neteaseLocalMusic' });
            }
        },
        goBack() {
            $falcon.back();
        }
    }
});
