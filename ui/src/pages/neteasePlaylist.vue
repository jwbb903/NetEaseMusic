<template>
    <div class="container">
        <scroller class="main-scroller" scroll-direction="vertical" @scroll="handleScroll">
            <div class="section-card">
                <div class="playlist-head">
                    <image v-if="coverImage" class="playlist-cover-large" :src="coverImage" resize="cover" />
                    <div class="playlist-meta">
                        <text class="section-title">{{ playlistName || '歌单歌曲' }}</text>
                        <text class="section-desc">只展示当前歌单中的歌曲</text>
                        <text class="section-desc">已加载 {{ songs.length }} / {{ totalTracks || songs.length }} 首</text>
                    </div>
                </div>
            </div>

            <div class="status-box" v-if="isLoading || isLoadingMore || statusText">
                <text class="status-text">{{ isLoading ? '正在加载歌单...' : (isLoadingMore ? '正在加载更多...' : statusText) }}</text>
            </div>

            <div class="song-list" v-if="songs.length > 0">
                <div class="song-card" v-for="song in songs" :key="song.mid" @click="openSongDetail(song)">
                    <image v-if="song.albumImg" class="song-cover" :src="song.albumImg" resize="cover" />
                    <div v-else class="song-cover-none"><text class="note-icon">♪</text></div>

                    <div class="song-info">
                        <div class="song-name-row">
                            <text class="song-name">{{ song.name }}</text>
                            <text class="song-tag vip-tag" v-if="song.fee === 1 || song.fee === 8">VIP</text>
                        </div>
                        <text class="song-artist">{{ song.singer }}</text>
                    </div>
                </div>
                <text class="load-more" v-if="hasMore" @click="loadMore()">继续下滑或点此加载更多</text>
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
