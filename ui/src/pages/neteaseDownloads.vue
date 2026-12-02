<template>
    <div class="container">
        <scroller class="main-scroller" scroll-direction="vertical">
            <!-- Bar and search live inside the scroller (see the note on the
                 album page): a fixed 68px of chrome is a third of this band. -->
            <div class="page-bar">
                <text class="page-back" @click="goBack">返回</text>
                <text class="page-title">下载管理</text>
                <text class="page-stat">{{ statsText() }}</text>
                <text class="page-action" @click="toggleSelectMode">{{ selectMode ? '取消' : '选择' }}</text>
                <text class="page-action" v-if="!selectMode" @click="clearFinished">清除已完成</text>
            </div>
            <!-- Selection bar. Ticks are manual: the previous behaviour
                 auto-ticked the newest 50 tasks, which is the opposite of what
                 "delete the ones I don't want" means. -->
            <div class="select-bar" v-if="selectMode">
                <text class="select-all" @click="selectAllVisible()">{{ selected.length ? '取消全选' : '全选' }}</text>
                <text class="select-count">已选 {{ selected.length }} 首</text>
                <text class="select-delete" :class="selected.length ? 'select-delete-on' : ''" @click="deleteSelected()">删除</text>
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
            <div class="status-box" v-if="!visibleTasks().length && !keyword">
                <text class="status-text">还没有下载任务</text>
                <text class="status-hint">在歌曲页或歌单页发起下载</text>
            </div>

            <div class="status-box" v-else-if="!visibleTasks().length">
                <text class="status-text">没有匹配「{{ keyword }}」的下载</text>
            </div>

            <div class="task-row" v-for="task in visibleTasks()" :key="task.mid" @click="selectMode ? toggleSelect(task) : openTask(task)">
                <!-- [FIX 2.0.1] drop the ✓ glyph (not in the pen font); the
                     filled accent square IS the checked state. -->
                <div class="task-check" v-if="selectMode" :class="isSelected(task.mid) ? 'task-check-on' : ''"></div>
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
                <text class="task-del" v-if="!selectMode" @click.stop="deleteOne(task)">删除</text>
            </div>

            <div class="bottom-gap"></div>
        </scroller>
    </div>
</template>

<style lang="less" scoped>
@import url('neteaseDownloads.less');
</style>

<script>
import neteaseDownloads from './neteaseDownloads';
export default neteaseDownloads;
</script>
