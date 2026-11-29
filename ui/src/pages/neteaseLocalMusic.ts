import { defineComponent } from 'vue';
import { musicDownloader, getLocalTrackDurations } from '../utils/musicService';
import { musicPlayer } from '../utils/musicPlayer';
import { getGlobalModule } from '../utils/keyboard';

interface LocalTrack {
    path: string;
    size: number;
    title: string;
    artist: string;
    album: string;
    /** Cover path written by the downloader, when it exists. */
    cover: string;
    duration: number;
    /** Extension, shown as the fallback badge when there is no cover. */
    format: string;
}

interface GroupRow {
    name: string;
    count: number;
    cover: string;
}

const AUDIO_EXT = /\.(mp3|flac|wav|m4a|aac|ogg|opus|ape)$/i;
const IMAGE_EXT = /\.(jpg|jpeg|png|webp)$/i;
const META_EXT = /\.json$/i;

function stripExtension(path: string): string {
    const slash = path.lastIndexOf('/');
    const dot = path.lastIndexOf('.');
    return dot > slash ? path.substring(0, dot) : path;
}

/** `<image src>` needs a URL, not a bare path.
 *
 *  Falcon resolves `http(s)://`, `file://` and `data:`; a plain `/userdisk/...`
 *  string renders as an empty box with no error (LoliAPP's `qqbot.js` prefixes
 *  `file://` for exactly this reason). Sidecars may store a remote cover URL
 *  instead of a local file, so only bare paths get the prefix. */
function imageSrc(raw: string): string {
    const value = String(raw || '').trim();
    if (!value) return '';
    if (/^(https?:\/\/|file:\/\/|data:|res:\/\/)/i.test(value)) return value;
    return 'file://' + value;
}

/**
 * 本地音乐.
 *
 * The native library (`getMusicLibrary`) reports only name/path/size for
 * `*.mp3|*.flac|*.wav`, so covers and album tags are invisible to it. This page
 * therefore reads the directory listing instead and pairs each track with the
 * sibling `<name>.jpg` and `<name>.json` that the downloader writes.
 *
 * Files downloaded before the sidecar existed still play; they fall back to
 * `"<title> - <artist>"` filename parsing and are grouped under 未知歌手 / 未知专辑.
 */
export default defineComponent({
    data() {
        return {
            $page: {} as FalconPage<{ sourcePage?: string }>,
            tracks: [] as LocalTrack[],
            /** Edit mode: rows delete instead of play. */
            deleteMode: false,
            pendingDelete: null as LocalTrack | null,
            /** Transient one-line feedback (deletion result). */
            toast: '',
            keyword: '',
            isLoading: false,
            /** song = flat list, artist/album = grouped index. */
            groupMode: 'song' as 'song' | 'artist' | 'album',
            /** Set while drilling into one artist/album. */
            activeGroup: '',
            inputTaskUuid: '',
            editFinished: null as any
        };
    },
    async mounted() {
        this.onEditFinished();
        await this.reload();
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
    computed: {
        /** Tracks after the active drill-down and the search box. */
        visibleTracks(): LocalTrack[] {
            let list = this.tracks;
            if (this.activeGroup) {
                list = list.filter((track) => this.groupMode === 'artist'
                    ? track.artist === this.activeGroup
                    : track.album === this.activeGroup);
            }
            const needle = this.keyword.trim().toLowerCase();
            if (!needle) return list;
            return list.filter((track) =>
                track.title.toLowerCase().indexOf(needle) >= 0
                || track.artist.toLowerCase().indexOf(needle) >= 0
                || track.album.toLowerCase().indexOf(needle) >= 0);
        },
        /** Artist/album index built from the same list the flat view uses. */
        groupRows(): GroupRow[] {
            if (this.groupMode === 'song') return [];
            const buckets: Record<string, GroupRow> = {};
            const source = this.activeGroup ? this.tracks : this.tracks;
            source.forEach((track) => {
                const name = this.groupMode === 'artist' ? track.artist : track.album;
                if (!name) return;
                if (!buckets[name]) {
                    buckets[name] = { name, count: 0, cover: '' };
                }
                buckets[name].count += 1;
                if (!buckets[name].cover && track.cover) {
                    buckets[name].cover = track.cover;
                }
            });
            const rows = Object.keys(buckets).map((key) => buckets[key]);
            rows.sort((a, b) => (b.count - a.count) || a.name.localeCompare(b.name));
            return rows;
        }
    },
    methods: {
        formatDuration(seconds: number): string {
            const total = Math.max(0, Math.round(Number(seconds || 0)));
            // Unknown length: an empty cell reads as a rendering bug, and the old
            // size-based guess was off by 4x on 64 kbps files. The real value gets
            // written to the sidecar the first time the track plays.
            if (!total) return '--:--';
            const minutes = Math.floor(total / 60);
            const rest = total % 60;
            return minutes + ':' + (rest < 10 ? '0' + rest : String(rest));
        },
        /** System keyboard — a plain `<input>` does not raise it on this device. */
        async openKeyboard() {
            const gm = getGlobalModule();
            if (!gm.startTextEdit) return;
            this.inputTaskUuid = gm.startTextEdit(JSON.stringify({
                text: this.keyword,
                placeholder: '搜索本地歌曲',
                placeholderColor: '#878A99',
                autofocus: true,
                maxlength: 60,
                showCursor: true,
                cursorColor: '#38C6E4',
                cursorSize: 3,
                confirmButtonDisabledOnTextEmpty: true,
                inputType: 'ZhCNPreferred',
                multiLinesEditVisible: false,
                capsLockSwitchOn: false,
                enterButtonText: '搜索'
            }));
        },
        onEditFinished() {
            const gm = getGlobalModule();
            this.editFinished = (uuid: string, jsonData: string) => {
                if (uuid !== this.inputTaskUuid) return;
                try {
                    const result = JSON.parse(jsonData);
                    if (result.editConfirmed) {
                        this.keyword = String(result.text || '').replace(/\n/g, '').trim();
                    }
                } catch (error) {
                    console.log('[neteaseLocalMusic] parse error:', error);
                }
                this.inputTaskUuid = '';
            };
            if (gm.textEditFinished) {
                gm.textEditFinished.on(this.editFinished);
            }
        },
        clearKeyword() {
            this.keyword = '';
        },
        setGroupMode(mode: 'song' | 'artist' | 'album') {
            this.groupMode = mode;
            this.activeGroup = '';
        },
        openGroup(row: GroupRow) {
            this.activeGroup = row.name;
        },
        leaveGroup() {
            this.activeGroup = '';
        },
        enterDeleteMode() {
            this.deleteMode = true;
        },
        cancelDeleteMode() {
            this.deleteMode = false;
            this.pendingDelete = null;
        },
        askDelete(track: LocalTrack) {
            this.pendingDelete = track;
        },
        cancelDelete() {
            this.pendingDelete = null;
        },
        async confirmDelete() {
            const track = this.pendingDelete;
            this.pendingDelete = null;
            if (!track) return;
            const ok = await musicDownloader.deleteMusic(track.path);
            await this.reload();
            this.flash(ok ? `已删除「${track.title}」` : '删除失败，文件可能被占用');
        },

        flash(message: string) {
            this.toast = message;
            setTimeout(() => {
                if (this.toast === message) this.toast = '';
            }, 2200);
        },

        async reload() {
            this.isLoading = true;
            try {
                const files = await musicDownloader.getAllLocalFiles();
                // Covers and sidecars are separate files; collect them first.
                const covers: Record<string, string> = {};
                const metas: Record<string, string> = {};
                files.forEach((file) => {
                    if (file.isDirectory) return;
                    if (IMAGE_EXT.test(file.path)) covers[stripExtension(file.path).toLowerCase()] = file.path;
                    else if (META_EXT.test(file.path)) metas[stripExtension(file.path).toLowerCase()] = file.path;
                });

                const audio = files.filter((file) => !file.isDirectory && AUDIO_EXT.test(file.path));
                const tracks: LocalTrack[] = [];
                // Sidecars are small; read them in parallel rather than serially.
                const parsed = await Promise.all(audio.map((file) => {
                    const metaPath = metas[stripExtension(file.path).toLowerCase()];
                    return metaPath ? musicDownloader.readTrackMeta(metaPath) : Promise.resolve(null);
                }));

                audio.forEach((file, index) => {
                    const base = stripExtension(file.path);
                    const meta = parsed[index];
                    const fallback = String(file.name || base).replace(/\.[^.]+$/, '');
                    const parts = fallback.split(' - ');
                    const ext = (file.path.match(/\.([^.]+)$/) || ['', ''])[1] || '';
                    tracks.push({
                        path: file.path,
                        size: file.size,
                        title: String((meta && meta.title) || (parts.length > 1 ? parts[0] : fallback)),
                        artist: String((meta && meta.artist) || (parts.length > 1 ? parts[1] : '未知歌手')),
                        album: String((meta && meta.album) || '未知专辑'),
                        cover: imageSrc(String((meta && meta.cover) || covers[base.toLowerCase()] || '')),
                        // No sidecar duration means unknown. It used to guess
                        // from the file size assuming 320 kbps, but pen downloads
                        // are often 64 kbps, so a 4-minute track was listed as
                        // 1 minute. A wrong number is worse than none: the real
                        // value is written back the first time the track plays
                        // (see `persistLocalDuration`).
                        duration: Number((meta && meta.duration) || 0),
                        format: ext.toUpperCase()
                    });
                });
                tracks.sort((a, b) => a.title.localeCompare(b.title));
                // Durations are measured the first time a track actually plays
                // (`saveLocalTrackDuration`), which retroactively fixes files that
                // were downloaded before any sidecar existed.
                const measured = await getLocalTrackDurations();
                tracks.forEach((track) => {
                    if (!track.duration && measured[track.path]) {
                        track.duration = Number(measured[track.path]);
                    }
                });
                this.tracks = tracks;
            } catch (error) {
                console.warn('[neteaseLocalMusic] scan error:', String(error));
                this.tracks = [];
            } finally {
                this.isLoading = false;
            }
        },
        /**
         * Play a track with the whole visible list as the queue, so 下一首 and the
         * queue panel behave exactly as they do for streamed songs.
         */
        async play(track: LocalTrack) {
            const queue = this.visibleTracks.map((item) => ({
                name: item.title,
                path: item.path,
                size: item.size,
                artist: item.artist,
                album: item.album,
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
            if (this.deleteMode) {
                this.cancelDeleteMode();
                return;
            }
            $falcon.back();
        }
    }
});
