import { defineComponent } from 'vue';
import { musicDownloader, DownloadTask, storage } from '../utils/musicService';
import { musicPlayer } from '../utils/musicPlayer';
import { NETEASE_QUALITY_OPTIONS } from '../utils/musicApi';
import { getGlobalModule } from '../utils/keyboard';

const NETEASE_QUALITY_KEY = 'netease_download_quality';

/**
 * 下载管理 — every task the downloader knows about, with live progress.
 *
 * The queue is serial (see `MusicDownloader.drain`), so this page is also the
 * place to watch a batch download a playlist without blocking the UI: tasks are
 * registered as `pending` the moment they are enqueued, long before any bytes
 * move, so the whole list is visible immediately.
 *
 * Speed is the AVERAGE over the task's lifetime, not instantaneous: the native
 * `httpDownload` is a blocking call with no byte callback, so there is nothing
 * to sample while it runs. That is why the label reads e.g. "9.4 MB · 1.2 MB/s"
 * only once a task completes.
 */
/** Rows mounted at once; @loadmore extends by this. */
const PAGE = 60;
/** Lower sorts first. */
const RANK: { [status: string]: number } = { downloading: 0, paused: 1, pending: 2, error: 3, completed: 4 };

export default defineComponent({
    data() {
        return {
            $page: {} as FalconPage<{ sourcePage?: string }>,
            tasks: [] as DownloadTask[],
            keyword: '',
            inputTaskUuid: '',
            editFinished: null as any,
            /** Quality used by every batch download; persisted on tap. */
            quality: 5,
            qualityOptions: NETEASE_QUALITY_OPTIONS,
            statusText: '',
            statusTimer: 0 as any,
            /** Selection mode: tap a row to tick it instead of playing it. */
            selectMode: false,
            selected: [] as string[],
            unsubscribe: null as null | (() => void),
            /** [2.1.31] Rows actually mounted (windowed rendering). */
            renderLimit: PAGE,
            /** Search/filter epoch: bump to reset the window. */
            listEpoch: 0,
            /** [2.1.36] Mirrors `musicDownloader.isStopped()` for the header button. */
            stopped: false
        };
    },
    computed: {
        /** [2.1.36] Show 停止/继续 only when there is something to act on. */
        canToggleDownloads(): boolean {
            void this.listEpoch;
            return this.tasks.some((task: DownloadTask) =>
                task.status === 'downloading' || task.status === 'pending' || task.status === 'paused');
        },
        /** Filtered by keyword. Memoised so a progress tick on one task does
         * not re-filter 600 rows through a method call in the template. */
        sortedTasks(): DownloadTask[] {
            // Touch listEpoch so resetWindow() recomputes.
            void this.listEpoch;
            const keyword = String(this.keyword || '').trim().toLowerCase();
            const list = keyword
                ? this.tasks.filter((task) => {
                    const haystack = (String(task.name || '') + ' ' + String(task.singer || '')).toLowerCase();
                    return haystack.indexOf(keyword) >= 0;
                })
                : this.tasks;
            // Active first, then queued, failed, done — newest within each.
            // The old "newest first" put the song transferring RIGHT NOW at
            // the bottom of a big batch, under hundreds of waiting rows.
            return list.slice().sort((a, b) => {
                const ra = RANK[a.status] || 9;
                const rb = RANK[b.status] || 9;
                if (ra !== rb) return ra - rb;
                return (Number(b.enqueuedAt) || 0) - (Number(a.enqueuedAt) || 0);
            });
        },
        renderedTasks(): DownloadTask[] {
            return this.sortedTasks.slice(0, this.renderLimit);
        }
    },
    async mounted() {
        this.onEditFinished();
        this.quality = Number(await storage.get(NETEASE_QUALITY_KEY) || 5);
        this.refresh();
        this.unsubscribe = musicDownloader.on('taskUpdated', () => {
            this.refresh();
        });
    },
    beforeDestroy() {
        const gm = getGlobalModule();
        if (gm.closeTextEdit && this.inputTaskUuid) {
            gm.closeTextEdit(this.inputTaskUuid);
        }
        if (gm.textEditFinished && this.editFinished) {
            gm.textEditFinished.off(this.editFinished);
        }
        if (this.unsubscribe) {
            this.unsubscribe();
            this.unsubscribe = null;
        }
    },
    methods: {
        /** Batch-download quality. Applies to everything enqueued afterwards;
         *  already-queued tasks keep the quality they were created with. */
        async setQuality(option: { code: number; name: string }) {
            this.quality = option.code;
            await storage.set(NETEASE_QUALITY_KEY, option.code);
            this.showStatus(`下载音质：${option.name}`);
        },
        qualityClass(option: { code: number }) {
            return option.code === this.quality ? 'quality-chip quality-chip-on' : 'quality-chip';
        },
        /** Transient one-line message in the page bar (no toast API on Falcon). */
        showStatus(message: string) {
            this.statusText = message;
            if (this.statusTimer) clearTimeout(this.statusTimer);
            this.statusTimer = setTimeout(() => {
                if (this.statusText === message) this.statusText = '';
            }, 2200);
        },
        refresh() {
            this.tasks = musicDownloader.getAllTasks();
            this.stopped = musicDownloader.isStopped();
        },
        /** [2.1.36] Global 停止 / 继续. Stopping keeps every row in place, so the
         *  list is still there after a restart — that is the point of it. */
        async toggleDownloading() {
            if (this.stopped) {
                const resumed = musicDownloader.resumeAll();
                this.refresh();
                this.showStatus(resumed ? `继续下载 ${resumed} 首` : '没有可继续的任务');
                return;
            }
            const running = await musicDownloader.stopAll();
            this.refresh();
            this.showStatus(running ? `已停止 ${running} 首，可随时继续` : '已停止排队');
        },
        /** Stop one row (aborts it if the transfer is already running). */
        async stopTask(task: DownloadTask) {
            await musicDownloader.cancelTask(task.mid);
            this.refresh();
            this.showStatus(`已停止「${task.name}」`);
        },
        resumeTask(task: DownloadTask) {
            const ok = musicDownloader.resumeTask(task.mid);
            this.refresh();
            this.showStatus(ok ? `继续「${task.name}」` : '无法继续该任务');
        },
        /** Called by @loadmore when the scroller nears the end. */
        onLoadMore() {
            if (this.renderLimit < this.sortedTasks.length) {
                this.renderLimit += PAGE;
            }
        },
        resetWindow() {
            this.renderLimit = PAGE;
            this.listEpoch += 1;
        },
        statsText() {
            const stats = musicDownloader.getStats();
            return `${stats.done}/${stats.total} 完成`;
        },
        barWidth(task: DownloadTask) {
            const value = task.status === 'completed' ? 100 : Math.max(0, Math.min(100, Number(task.progress || 0)));
            return value + '%';
        },
        barClass(task: DownloadTask) {
            if (task.status === 'completed') return 'task-bar-done';
            if (task.status === 'error') return 'task-bar-error';
            if (task.status === 'pending' || task.status === 'paused') return 'task-bar-idle';
            return 'task-bar-active';
        },
        stageClass(task: DownloadTask) {
            if (task.status === 'completed') return 'task-stage-done';
            if (task.status === 'error') return 'task-stage-error';
            if (task.status === 'paused') return 'task-stage-paused';
            return '';
        },
        stageLabel(task: DownloadTask) {
            if (task.status === 'completed') return '已完成';
            if (task.status === 'error') return '失败';
            if (task.status === 'paused') return '已停止';
            if (task.status === 'pending') {
                return task.queuePosition ? `排队 ${task.queuePosition}` : '等待中';
            }
            return task.stageText || '下载中';
        },
        metaLabel(task: DownloadTask) {
            if (task.status === 'error') return String(task.error || '').substring(0, 14);
            const parts: string[] = [];
            if (task.sizeText) parts.push(task.sizeText);
            if (task.speedText) parts.push(task.speedText);
            if (task.status === 'paused') parts.push('已停止');
            if (task.status === 'completed' && task.lyricSaved) parts.push('含歌词');
            if (!parts.length && task.qualityName) parts.push(task.qualityName);
            return parts.join(' · ');
        },
        /** System keyboard; a bare `<input>` does not raise it on this device. */
        async openKeyboard() {
            const gm = getGlobalModule();
            if (!gm.startTextEdit) return;
            this.inputTaskUuid = gm.startTextEdit(JSON.stringify({
                text: this.keyword,
                placeholder: '搜索下载的歌曲',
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
                        this.resetWindow();
                    }
                } catch (error) {
                    console.log('[neteaseDownloads] parse error:', error);
                }
                this.inputTaskUuid = '';
            };
            if (gm.textEditFinished) {
                gm.textEditFinished.on(this.editFinished);
            }
        },
        clearKeyword() {
            this.keyword = '';
            this.resetWindow();
        },
        openTask(task: DownloadTask) {
            if (task.status !== 'completed' || !task.savedPath) return;
            // Queue = every completed download, so 下一首 walks the whole
            // download shelf instead of stopping after one track (same model
            // as the local-music page). Playing the tapped track by index.
            const queue = this.tasks
                .filter((item: DownloadTask) => item.status === 'completed' && item.savedPath)
                .map((item: DownloadTask) => ({
                    name: item.name,
                    path: item.savedPath,
                    singer: item.singer,
                    album: '',
                    cover: item.coverPath || '',
                    sourceType: 'local'
                }));
            const current = queue.find((item: any) => item.path === task.savedPath);
            if (!current) return;
            musicPlayer.setPlaylist(queue as any[], current.path);
            void musicPlayer.play(current as any);
        },
        clearFinished() {
            const removed = musicDownloader.clearFinished();
            this.refresh();
            this.showStatus(removed ? `已清除 ${removed} 条记录` : '没有可清除的记录');
        },
        goBack() {
            if (this.selectMode) {
                this.exitSelect();
                return;
            }
            $falcon.back();
        },

        /** Manual selection only — no auto-select, the user picks what goes. */
        toggleSelectMode() {
            if (this.selectMode) {
                this.exitSelect();
                return;
            }
            this.selectMode = true;
            this.selected = [];
        },
        exitSelect() {
            this.selectMode = false;
            this.selected = [];
        },
        isSelected(mid: string) {
            return this.selected.indexOf(mid) >= 0;
        },
        toggleSelect(task: DownloadTask) {
            if (!this.selectMode) return;
            const at = this.selected.indexOf(task.mid);
            if (at >= 0) this.selected = this.selected.filter((mid: string) => mid !== task.mid);
            else this.selected = this.selected.concat([task.mid]);
        },
        selectAllVisible() {
            const all = this.sortedTasks.map((task: DownloadTask) => task.mid);
            this.selected = this.selected.length === all.length ? [] : all;
        },
        selectionLabel() {
            return this.selected.length ? `删除 ${this.selected.length} 首` : '请选择';
        },
        async deleteSelected() {
            if (!this.selected.length) {
                this.showStatus('先勾选要删除的歌曲');
                return;
            }
            const count = this.selected.length;
            const removed = await musicDownloader.deleteTasks(this.selected.slice());
            this.selected = [];
            this.refresh();
            // Files live outside the app sandbox, so deletion can fail on a
            // read-only mount; report that instead of pretending it worked.
            this.showStatus(removed === count ? `已删除 ${count} 首` : `已删除 ${removed}/${count} 首`);
        },
        async deleteOne(task: DownloadTask) {
            const ok = await musicDownloader.deleteTask(task.mid);
            this.refresh();
            this.showStatus(ok ? `已删除「${task.name}」` : `删除「${task.name}」失败`);
        },
    }
});
