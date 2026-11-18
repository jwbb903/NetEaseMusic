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

            <!-- Same card language as the home feed and the playlist page: one
                 metadata card, then rows of six song cards. The previous version
                 used a bespoke hero plus a list, which is why it read as a
                 different app. -->
            <div class="section-card" v-if="!isLoading && !errorText">
                <div class="album-head">
                    <image v-if="album.picUrl" class="album-cover" :src="album.picUrl" resize="cover" />
                    <div v-else class="album-cover-empty">
                        <image class="album-cover-icon" :src="require('../images/icons/music.png')" resize="contain" />
                    </div>
                    <div class="album-meta-box">
                        <text class="section-title">{{ album.name || '专辑' }}</text>
                        <text class="album-artist" @click="openArtist">{{ album.artistName || '未知歌手' }}</text>
                        <text class="section-desc">{{ albumMeta() }}</text>
                    </div>
                </div>
            </div>

            <div class="grid-row" v-for="(row, rowIndex) in songRows()" :key="'ar-' + rowIndex">
                <div class="grid-cell" v-for="song in row" :key="song.mid" @click="openSongDetail(song)">
                    <image v-if="song.albumImg" class="grid-cover" :src="song.albumImg" resize="cover" />
                    <div v-else class="grid-cover-empty">
                        <image class="grid-cover-icon" :src="require('../images/icons/music.png')" resize="contain" />
                    </div>
                    <text class="grid-title">{{ song.name }}</text>
                    <text class="grid-sub">{{ song.singer }}</text>
                </div>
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
