<template>
    <div class="container">
        <div class="page-bar">
            <text class="page-back" @click="goBack">返回</text>
            <text class="page-title">本地音乐</text>
            <text class="page-count">{{ visibleTracks.length }} 首</text>
            <text class="page-refresh" @click="reload">刷新</text>
        </div>

        <scroller class="main-scroller" scroll-direction="vertical">
            <div class="search-bar">
                <input
                    class="search-input"
                    type="text"
                    placeholder="搜索本地歌曲"
                    :value="keyword"
                    @change="onKeywordChange"
                    @confirm="onKeywordChange"
                />
                <text class="search-clear" v-if="keyword" @click="clearKeyword">清空</text>
            </div>

            <div class="status-box" v-if="isLoading && tracks.length === 0">
                <text class="status-text">正在扫描本地音乐...</text>
            </div>

            <!-- Wide rows rather than the six-across grid used for albums: local
                 files have no artwork, and a 92px thumbnail of a generic icon
                 made every entry look identical and cramped. -->
            <div
                class="local-row"
                v-for="track in visibleTracks"
                :key="track.path"
                @click="play(track)"
            >
                <image v-if="track.cover" class="local-cover" :src="track.cover" resize="cover" />
                <div v-else class="local-cover local-cover-fallback">
                    <text class="local-format">{{ track.format || 'AUDIO' }}</text>
                </div>
                <div class="local-main">
                    <text class="local-title">{{ track.title }}</text>
                    <text class="local-artist">{{ track.artist }}</text>
                </div>
                <text class="local-duration">{{ formatDuration(track.duration) }}</text>
            </div>

            <div class="empty-card" v-if="!isLoading && !tracks.length">
                <text class="empty-title">还没有下载的歌曲</text>
                <text class="empty-sub">下载完成的歌曲会显示在这里</text>
            </div>

            <div class="empty-card" v-if="tracks.length && !visibleTracks.length">
                <text class="empty-title">没有匹配的歌曲</text>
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
