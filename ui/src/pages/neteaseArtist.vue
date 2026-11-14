<template>
    <div class="container">
        <scroller class="main-scroller" scroll-direction="vertical" @scroll="handleScroll">
            <div class="status-box" v-if="isLoading || statusText">
                <text class="status-text">{{ isLoading ? '正在加载歌手...' : statusText }}</text>
            </div>

            <div class="section-card" v-if="artist">
                <div class="artist-head">
                    <image v-if="artist.picUrl" class="artist-avatar" :src="artist.picUrl" resize="cover" />
                    <div class="artist-lines">
                        <text class="artist-name">{{ artist.name }}</text>
                        <text class="detail-line">歌曲：{{ artist.musicSize || totalSongs || songs.length }} 首</text>
                        <text class="detail-line">专辑：{{ artist.albumSize || 0 }} 张</text>
                        <text class="detail-line" v-if="artist.alias && artist.alias.length">别名：{{ artist.alias.join(' / ') }}</text>
                    </div>
                </div>
            </div>

            <div class="section-card" v-if="hotSongs.length">
                <text class="section-title">热门 50 首</text>
                <div class="song-row" v-for="song in hotSongs" :key="'hot-' + song.mid" @click="openSong(song, 'hot')">
                    <div class="song-info">
                        <text class="song-name">{{ song.name }}{{ song.subtitle ? '（' + song.subtitle + '）' : '' }}</text>
                        <text class="song-desc">{{ song.album || '未知专辑' }} · {{ formatDuration(song.duration) || '未知时长' }}</text>
                    </div>
                    <text class="song-open">打开</text>
                </div>
            </div>

            <div class="section-card" v-if="songs.length">
                <div class="section-head">
                    <text class="section-title">全部歌曲</text>
                    <text class="section-count">已加载 {{ songs.length }} / {{ totalSongs || songs.length }}</text>
                </div>
                <div class="song-row" v-for="song in songs" :key="'all-' + song.mid" @click="openSong(song, 'all')">
                    <div class="song-info">
                        <text class="song-name">{{ song.name }}{{ song.subtitle ? '（' + song.subtitle + '）' : '' }}</text>
                        <text class="song-desc">{{ song.album || '未知专辑' }} · {{ formatDuration(song.duration) || '未知时长' }}</text>
                    </div>
                    <text class="song-open">打开</text>
                </div>
                <text class="load-more" v-if="hasMore && !isLoadingMore" @click="loadMoreSongs()">继续下滑或点此加载更多</text>
                <text class="load-more" v-if="isLoadingMore">正在加载更多...</text>
            </div>

            <div class="bottom-gap"></div>
        </scroller>
    </div>
</template>

<style lang="less" scoped>
@import url('neteaseArtist.less');
</style>

<script>
import neteaseArtist from './neteaseArtist';
export default neteaseArtist;
</script>
