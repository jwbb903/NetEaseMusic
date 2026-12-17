<template>
    <div class="container">
        <scroller class="main-scroller" scroll-direction="vertical" @scroll="handleScroll" @loadmore="onLoadMore">
            <div class="section-card">
                <div class="playlist-head">
                    <image v-if="coverImage" class="playlist-cover-large" :src="coverImage" resize="cover" />
                    <div class="playlist-meta">
                        <text class="section-title">{{ playlistName || '歌单歌曲' }}</text>
                        <text class="section-desc">只展示当前歌单中的歌曲</text>
                        <text class="section-desc">已加载 {{ songs.length }} / {{ totalTracks || songs.length }} 首</text>
                    </div>
                </div>
                <div class="playlist-actions" v-if="!selectMode">
                    <text class="playlist-action" @click="playAll">播放全部</text>
                    <text class="playlist-action playlist-action-gap" @click="downloadAll">批量下载</text>
                    <text class="playlist-action playlist-action-gap" @click="enterSelectMode">选择下载</text>
                </div>
                <!-- [1.0.97] selection toolbar replaces the actions row while picking -->
                <div class="playlist-actions" v-if="selectMode">
                    <text class="playlist-action" @click="selectAllSongs">{{ allSelected ? '全不选' : '全选' }}</text>
                    <text class="playlist-action playlist-action-gap" @click="downloadSelected">下载已选({{ selectedMids.length }})</text>
                    <text class="playlist-action playlist-action-gap" @click="removeSelected">移除已选({{ selectedMids.length }})</text>
                    <text class="playlist-action playlist-action-gap" @click="exitSelectMode">取消</text>
                </div>
            </div>

            <div class="status-box" v-if="isLoading || isLoadingMore || statusText">
                <text class="status-text">{{ isLoading ? '加载歌单…' : (isLoadingMore ? '加载中…' : statusText) }}</text>
            </div>

            <div class="song-list" v-if="songs.length > 0">
                <!-- Home-feed style grid: rows of six cards, page scrolls down. -->
                <div class="grid-row" v-for="(row, rowIndex) in songRows()" :key="'gr-' + rowIndex">
                    <!-- [1.0.97] in select mode a tap toggles the checkbox instead of opening the detail page -->
                    <div class="grid-cell" v-for="song in row" :key="song.mid"
                        @click="selectMode ? toggleSelected(song) : openSongDetail(song)">
                        <image v-if="song.albumImg" class="grid-cover" :src="song.albumImg" resize="cover" />
                        <div v-else class="grid-cover-empty">
                            <image class="grid-cover-icon" :src="require('../images/icons/music.png')" resize="contain" />
                        </div>
                        <text class="grid-title">{{ song.name }}</text>
                        <text class="grid-sub">{{ song.singer }}</text>
                        <!-- [FIX 2.0.1] ☑/☐ glyphs are not in the pen font; CSS box instead. -->
                        <div v-if="selectMode" :class="isSelected(song) ? 'grid-check-on' : 'grid-check'"></div>
                    </div>
                </div>
                <text class="load-more" v-if="hasMore" @click="loadMore()">加载更多</text>
            </div>

            <div class="bottom-gap"></div>
        </scroller>
    </div>
</template>

<style lang="less" scoped>
@import url('neteasePlaylist.less');
</style>

<script>
import neteasePlaylist from './neteasePlaylist';
export default neteasePlaylist;
</script>
