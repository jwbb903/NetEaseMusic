<template>
    <div class="container">
        <div class="page-bar">
            <text class="page-back" @click="goBack">返回</text>
            <text class="page-title">本地音乐</text>
            <text class="page-count">{{ tracks.length }} 首</text>
            <text class="page-refresh" @click="reload">刷新</text>
        </div>

        <scroller class="main-scroller" scroll-direction="vertical">
            <div class="status-box" v-if="isLoading && tracks.length === 0">
                <text class="status-text">正在扫描本地音乐...</text>
            </div>

            <!-- Card grid, same rhythm as every other catalog page. -->
            <div class="grid-row" v-for="(row, rowIndex) in rows()" :key="'lr-' + rowIndex">
                <div class="grid-cell" v-for="track in row" :key="track.path" @click="play(track)">
                    <div class="grid-cover-empty">
                        <image class="grid-cover-icon" :src="require('../images/icons/music.png')" resize="contain" />
                    </div>
                    <text class="grid-title">{{ track.title }}</text>
                    <text class="grid-sub">{{ track.artist }}</text>
                </div>
            </div>

            <div class="empty-card" v-if="!isLoading && tracks.length === 0">
                <text class="empty-title">还没有下载的歌曲</text>
                <text class="empty-sub">在歌曲页点「下载」，下载完成后会出现在这里</text>
            </div>

            <div class="bottom-gap"></div>
        </scroller>
    </div>
</template>

<style lang="less" scoped>
@import url('neteaseLocalMusic.less');
</style>

<script>
import neteaseLocalMusic from './neteaseLocalMusic';
export default neteaseLocalMusic;
</script>
