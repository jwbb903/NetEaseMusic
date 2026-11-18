<template>
    <div class="container">
        <scroller class="main-scroller" scroll-direction="vertical">
            <!-- Bar and search live inside the scroller (see the note on the
                 album page): a fixed 68px of chrome is a third of this band. -->
            <div class="page-bar">
                <text class="page-back" @click="goBack">返回</text>
                <text class="page-title">下载管理</text>
                <text class="page-stat">{{ statsText() }}</text>
                <text class="page-action" @click="clearFinished">清除已完成</text>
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

            <div class="task-row" v-for="task in visibleTasks()" :key="task.mid" @click="openTask(task)">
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
