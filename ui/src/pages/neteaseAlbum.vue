<template>
    <div class="container">
        <scroller class="main-scroller" scroll-direction="vertical">
            <!-- Title and actions live inside the scroller: on a 234px band a
                 fixed 34px bar costs 15% of the height, and the platform's
                 guidance is to keep only the scroller between the screen edges. -->
            <div class="page-bar">
                <text class="page-back" @click="goBack">返回</text>
                <text class="page-title">{{ album.name || '专辑' }}</text>
                <text class="page-action" @click="playAll">播放全部</text>
                <text class="page-action page-action-gap" @click="downloadAll">全部下载</text>
            </div>
            <text class="page-status" v-if="statusText">{{ statusText }}</text>
            <div class="status-box" v-if="isLoading">
                <text class="status-text">加载专辑…</text>
            </div>

            <div class="status-box" v-else-if="errorText">
                <text class="status-text">{{ errorText }}</text>
            </div>

            <div class="album-hero" v-if="!isLoading && !errorText">
                <image class="album-cover" :src="album.picUrl" resize="cover" v-if="album.picUrl" />
                <div class="album-cover-empty" v-else></div>
                <div class="album-info">
                    <text class="album-name">{{ album.name }}</text>
                    <text class="album-artist" @click="openArtist">{{ album.artistName || '未知歌手' }}</text>
                    <text class="album-meta">{{ albumMeta() }}</text>
                </div>
            </div>

            <div class="song-row" v-for="(song, index) in songs" :key="song.mid" @click="playSong(song, index)">
                <text class="song-index">{{ index + 1 }}</text>
                <div class="song-main">
                    <text class="song-name">{{ song.name }}</text>
                    <text class="song-singer">{{ song.singer }}</text>
                </div>
                <text class="song-duration">{{ formatDuration(song.duration) }}</text>
                <text class="song-download" @click.stop="downloadSong(song)">下载</text>
            </div>

            <div class="bottom-gap"></div>
        </scroller>
    </div>
</template>

<style lang="less" scoped>
@import url('neteaseAlbum.less');
</style>

<script>
import neteaseAlbum from './neteaseAlbum';
export default neteaseAlbum;
</script>
