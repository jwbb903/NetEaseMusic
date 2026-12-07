<template>
    <div class="container">
        <scroller class="main-scroller" scroll-direction="vertical" @loadmore="onLoadMore">
            <!-- Bar and search live inside the scroller (see the note on the
                 album page): a fixed 68px of chrome is a third of this band. -->
            <div class="page-bar">
                <text class="page-back" @click="goBack">返回</text>
                <text class="page-title">下载管理</text>
                <text class="page-stat">{{ statsText() }}</text>
                <!-- [2.1.36] Global stop / resume. Only shown while there is
                     something downloading, queued or stopped. -->
                <text class="page-action" v-if="!selectMode && canToggleDownloads" @click="toggleDownloading">{{ stopped ? '继续' : '停止' }}</text>
                <text class="page-action" @click="toggleSelectMode">{{ selectMode ? '取消' : '选择' }}</text>
                <text class="page-action" v-if="!selectMode" @click="clearFinished">清除已完成</text>
            </div>
            <text class="page-status" v-if="statusText">{{ statusText }}</text>

            <div class="quality-row">
                <text class="quality-label">下载音质</text>
                <div class="quality-chips">
                    <text
                        v-for="option in qualityOptions"
                        :key="option.code"
                        :class="qualityClass(option)"
                        @click="setQuality(option)"
                    >{{ option.name }}</text>
                </div>
            </div>

            <!-- Tap target, not an <input>: on this device only startTextEdit
                 raises the system keyboard. -->
            <div class="search-bar" @click="openKeyboard">
                <image class="search-icon" :src="require('../images/icons/search.png')" resize="contain" />
                <text class="search-placeholder">{{ keyword || '搜索下载的歌曲' }}</text>
                <text class="search-clear" v-if="keyword" @click="clearKeyword">清空</text>
            </div>
            <div class="status-box" v-if="!sortedTasks.length && !keyword">
                <text class="status-text">还没有下载任务</text>
                <text class="status-hint">在歌曲页或歌单页发起下载</text>
            </div>

            <div class="status-box" v-else-if="!sortedTasks.length">
                <text class="status-text">没有匹配「{{ keyword }}」的下载</text>
            </div>

            <!-- [2.1.31] Windowed: a 600-song batch used to mount 600 rows and
                 re-diff all of them on every progress tick. Only the first
                 `renderLimit` are in the tree; @loadmore extends it. -->
            <div class="task-row" v-for="task in renderedTasks" :key="task.mid" @click="selectMode ? toggleSelect(task) : openTask(task)">
                <!-- [2.1.29] Same checkbox as 本地音乐 (34px green square, CSS
                     drawn — ✓ glyphs are not in the pen font). The old 18px
                     dot was too small to hit reliably. -->
                <div v-if="selectMode" :class="isSelected(task.mid) ? 'local-check-on' : 'local-check'"></div>
                <div class="task-main">
                    <text class="task-name">{{ task.name }}</text>
                    <text class="task-singer">{{ task.singer }}</text>
                    <div class="task-bar-track">
                        <div class="task-bar-fill" :class="barClass(task)" :style="{ width: barWidth(task) }"></div>
                    </div>
                </div>
                <div class="task-side">
                    <text class="task-stage" :class="stageClass(task)">{{ stageLabel(task) }}</text>
                    <text class="task-meta">{{ metaLabel(task) }}</text>
                </div>
                <!-- [2.1.36] Per-row stop / resume for anything not finished. -->
                <text class="task-stop" v-if="!selectMode && (task.status === 'downloading' || task.status === 'pending')" @click.stop="stopTask(task)">停止</text>
                <text class="task-stop" v-if="!selectMode && task.status === 'paused'" @click.stop="resumeTask(task)">继续</text>
                <text class="task-del" v-if="!selectMode" @click.stop="deleteOne(task)">删除</text>
            </div>

            <text class="list-more" v-if="renderedTasks.length < sortedTasks.length">上滑加载更多（{{ renderedTasks.length }}/{{ sortedTasks.length }}）</text>
            <div class="bottom-gap" :style="{ height: selectMode ? '100px' : '16px' }"></div>
        </scroller>

        <!-- [2.1.29] Bottom toolbar, ported from 本地音乐 (PENMUSIC-PORT 1.0.95):
             big 全选 / 删除(n) buttons instead of the 48px strip of small
             text that used to sit under the page bar. -->
        <div class="local-toolbar" v-if="selectMode">
            <div class="local-tool-btn" @click="selectAllVisible()">
                <text class="local-tool-text">{{ selected.length && selected.length === sortedTasks.length ? '取消全选' : '全选' }}</text>
            </div>
            <div class="local-tool-btn local-tool-danger" @click="deleteSelected()">
                <text class="local-tool-text">删除({{ selected.length }})</text>
            </div>
        </div>
    </div>
</template>

<style lang="less" scoped>
@import url('neteaseDownloads.less');
</style>

<script>
import neteaseDownloads from './neteaseDownloads';
export default neteaseDownloads;
</script>
