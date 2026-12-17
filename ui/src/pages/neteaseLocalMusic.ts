import { defineComponent } from 'vue';
import { musicDownloader, storage } from '../utils/musicService';
import { musicPlayer } from '../utils/musicPlayer';
import { getGlobalModule } from '../utils/keyboard';
import {
    ensureStartupScan, getTracks, isScanning, refresh as rescanIndex,
    subscribe as subscribeIndex, dropTracks, LocalTrack
} from '../utils/localMusicIndex';
import { imageSrc } from '../utils/localMusicShared';

interface GroupRow {
    name: string;
    count: number;
    cover: string;
}

/** The field a group mode buckets by. Playlists come from the download sidecar
 *  (`LocalTrack.playlist`); loose tracks have none and are skipped there. */
function searchKeyOf(track: LocalTrack): string {
    const cached = track as LocalTrack & { _searchKey?: string };
    if (!cached._searchKey) {
        cached._searchKey = (track.title + '\n' + track.artist + '\n' + track.album).toLowerCase();
    }
    return cached._searchKey;
}

function groupKey(track: LocalTrack, mode: string): string {
    if (mode === 'artist') return track.artist;
    if (mode === 'playlist') return track.playlist || '';
    return track.album;
}

/** Rows mounted at once; @loadmore extends by this (see neteaseDownloads). */
const PAGE = 60;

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
            /** [PENMUSIC-PORT 1.0.95] Multi-select: paths of checked tracks. */
            checked: [] as string[],
            pendingDelete: null as LocalTrack | null,
            /** Transient one-line feedback (deletion result). */
            toast: '',
            keyword: '',
            /** [2.1.34] Windowed rendering: only the first `renderLimit` rows
             *  are mounted; @loadmore extends it. */
            renderLimit: PAGE,
            /** Lowercased title/artist/album per path, built once per scan, so
             *  the search box does one `indexOf` per row instead of three
             *  `toLowerCase()` calls. */
            searchKeys: {} as Record<string, string>,
            isLoading: false,
            /** song = flat list, artist/album = grouped index. */
            groupMode: 'song' as 'song' | 'artist' | 'album' | 'playlist',
            /** [2.1.42] Flat-list sort order. `title` = 首字母 (A→Z by title),
             *  `artist` = 按歌手, `time` = 按下载时间 (newest first), `default`
             *  keeps the index's own title order. Persisted across restarts. */
            sortMode: 'default' as 'default' | 'time' | 'artist' | 'title',
            /** Set while drilling into one artist/album. */
            activeGroup: '',
            inputTaskUuid: '',
            editFinished: null as any,
            /** Unsubscribe from the startup index (localMusicIndex). */
            unsubIndex: null as (() => void) | null
        };
    },
    async mounted() {
        this.onEditFinished();
        // [PENMUSIC-PORT] render the startup index instantly instead of
        // re-walking the directory on every page entry; live-update while a
        // scan is still running.
        this.tracks = getTracks() as LocalTrack[];
        this.isLoading = isScanning();
        try {
            const savedSort = await storage.get('local_music_sort');
            if (savedSort === 'default' || savedSort === 'time' || savedSort === 'artist' || savedSort === 'title') {
                this.sortMode = savedSort;
            }
        } catch (error) {
            /* keep default order */
        }
        this.unsubIndex = subscribeIndex((list: LocalTrack[]) => {
            this.tracks = list;
            this.isLoading = false;
        });
        ensureStartupScan();
    },
    beforeDestroy() {
        if (this.unsubIndex) {
            this.unsubIndex();
            this.unsubIndex = null;
        }
        const gm = getGlobalModule();
        if (gm.closeTextEdit && this.inputTaskUuid) {
            gm.closeTextEdit(this.inputTaskUuid);
        }
        if (gm.textEditFinished && this.editFinished) {
            gm.textEditFinished.off(this.editFinished);
        }
    },
    computed: {
        /** [2.1.33] Groups show only on the artist/album tab with no drill-down.
         *  Kept as a flat boolean (not an inline ternary on the v-for) so the
         *  template compiler can track the dependency. */
        showGroups(): boolean {
            return this.groupMode !== 'song' && !this.activeGroup;
        },
        /** [2.1.33] Whether any indexed track came from a playlist download. */
        hasPlaylists(): boolean {
            return this.tracks.some((track) => !!track.playlist);
        },
        /** Tracks after the active drill-down, the search box and the sort. */
        visibleTracks(): LocalTrack[] {
            let list = this.tracks;
            if (this.activeGroup) {
                list = list.filter((track) => groupKey(track, this.groupMode) === this.activeGroup);
            }
            const needle = this.keyword.trim().toLowerCase();
            if (needle) {
                list = list.filter((track) => searchKeyOf(track).indexOf(needle) >= 0);
            }
            if (this.sortMode === 'time') {
                // Newest download first; tracks without a sidecar timestamp go last.
                return list.slice().sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0)
                    || a.title.localeCompare(b.title));
            }
            if (this.sortMode === 'artist') {
                return list.slice().sort((a, b) => a.artist.localeCompare(b.artist)
                    || a.title.localeCompare(b.title));
            }
            if (this.sortMode === 'title') {
                return list.slice().sort((a, b) => a.title.localeCompare(b.title));
            }
            return list;
        },
        /** [2.1.34] Only the first `renderLimit` rows are mounted; a 600-song
         *  library used to build every row (cover image + two texts) on each
         *  keyword change. */
        renderedTracks(): LocalTrack[] {
            return this.visibleTracks.slice(0, this.renderLimit);
        },
        /** Artist/album index built from the same list the flat view uses. */
        groupRows(): GroupRow[] {
            if (this.groupMode === 'song') return [];
            const buckets: Record<string, GroupRow> = {};
            const source = this.activeGroup ? this.tracks : this.tracks;
            source.forEach((track) => {
                const name = groupKey(track, this.groupMode);
                if (!name) return;
                if (!buckets[name]) {
                    buckets[name] = { name, count: 0, cover: '' };
                }
                buckets[name].count += 1;
                // A playlist row shows the playlist's own cover when it was saved;
                // artist/album rows borrow the first track cover they see.
                const rowCover = (this.groupMode === 'playlist' && track.playlistCover) || track.cover;
                if (!buckets[name].cover && rowCover) {
                    buckets[name].cover = rowCover;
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
                        this.renderLimit = PAGE;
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
            this.renderLimit = PAGE;
            this.renderLimit = PAGE;
        },
        /** Called by @loadmore when the scroller nears the end. */
        onLoadMore() {
            if (this.renderLimit < this.visibleTracks.length) {
                this.renderLimit += PAGE;
            }
        },
        async setSortMode(mode: string) {
            if (mode !== 'time' && mode !== 'artist' && mode !== 'title' && mode !== 'default') return;
            this.sortMode = mode;
            this.renderLimit = PAGE;
            await storage.set('local_music_sort', mode);
        },
        setGroupMode(mode: 'song' | 'artist' | 'album' | 'playlist') {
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
            this.checked = [];
        },
        cancelDeleteMode() {
            this.deleteMode = false;
            this.pendingDelete = null;
            this.checked = [];
        },
        /** [PENMUSIC-PORT 1.0.95] Multi-select: tap a row in delete mode to
         *  toggle it, then 批量删除 / 全选 from the toolbar. */
        isChecked(track: LocalTrack) {
            return this.checked.indexOf(track.path) >= 0;
        },
        toggleChecked(track: LocalTrack) {
            const at = this.checked.indexOf(track.path);
            if (at >= 0) this.checked = this.checked.filter((p) => p !== track.path);
            else this.checked = this.checked.concat([track.path]);
        },
        selectAllVisible() {
            const all = this.visibleTracks.map((item) => item.path);
            this.checked = this.checked.length === all.length ? [] : all;
        },
        async deleteChecked() {
            if (!this.checked.length) {
                this.flash('先勾选要删除的歌曲');
                return;
            }
            const paths = this.checked.slice();
            this.checked = [];
            // [2.1.30] Drop the rows first so the list reacts on the first
            // frame, then unlink the files. `deleteMusic` used to be followed
            // by a full library rescan per batch (and a directory listing per
            // song), which froze the page for seconds on a large library.
            dropTracks(paths);
            const results = await Promise.all(paths.map((path) => musicDownloader.deleteMusic(path)));
            const removed = results.filter(Boolean).length;
            this.flash(removed === paths.length ? `已删除 ${removed} 首`
                                               : `已删除 ${removed}/${paths.length} 首`);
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
            dropTracks([track.path]);
            const ok = await musicDownloader.deleteMusic(track.path);
            this.flash(ok ? `已删除「${track.title}」` : '删除失败，文件可能被占用');
        },

        flash(message: string) {
            this.toast = message;
            setTimeout(() => {
                if (this.toast === message) this.toast = '';
            }, 2200);
        },

        /** Pull-to-refresh / post-delete rescan: run the background scanner
         *  once and adopt its result (page re-render comes from the same
         *  listener as the startup path). */
        async reload() {
            this.isLoading = true;
            const list = await rescanIndex();
            this.tracks = list;
            this.isLoading = false;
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
