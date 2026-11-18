<template>
    <div class="container">
        <scroller class="main-scroller" scroll-direction="vertical" @scroll="handleScroll" @loadmore="onLoadMore">
            <div class="status-box" v-if="isLoading || statusText">
                <text class="status-text">{{ isLoading ? '加载歌手…' : statusText }}</text>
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

            <div class="section-card" v-if="albums.length">
                <div class="section-head">
                    <text class="section-title">专辑</text>
                    <text class="section-count">{{ albums.length }} 张</text>
                </div>
                <div class="grid-row" v-for="(row, rowIndex) in albumRows()" :key="'albr-' + rowIndex">
                    <div class="grid-cell" v-for="album in row" :key="'alb-' + album.id" @click="openAlbum(album)">
                        <image v-if="album.picUrl" class="grid-cover" :src="album.picUrl" resize="cover" />
                        <div v-else class="grid-cover-empty">
                            <image class="grid-cover-icon" :src="require('../images/icons/music.png')" resize="contain" />
                        </div>
                        <text class="grid-title">{{ album.name }}</text>
                        <text class="grid-sub">{{ album.songCount ? album.songCount + ' 首' : '专辑' }}</text>
                    </div>
                </div>
            </div>

            <div class="section-card" v-if="hotSongs.length">
                <text class="section-title">热门 50 首</text>
                <!-- Home-feed style grid: rows of six cards, page scrolls down. -->
                <div class="grid-row" v-for="(row, rowIndex) in hotRows()" :key="'hotr-' + rowIndex">
                    <div class="grid-cell" v-for="song in row" :key="'hot-' + song.mid" @click="openSong(song, 'hot')">
                        <image v-if="song.albumImg" class="grid-cover" :src="song.albumImg" resize="cover" />
                        <div v-else class="grid-cover-empty">
                            <image class="grid-cover-icon" :src="require('../images/icons/music.png')" resize="contain" />
                        </div>
                        <text class="grid-title">{{ song.name }}</text>
                        <text class="grid-sub">{{ song.singer || '未知歌手' }}</text>
                    </div>
                </div>
            </div>

            <div class="section-card" v-if="songs.length">
                <div class="section-head">
                    <text class="section-title">全部歌曲</text>
                    <text class="section-count">已加载 {{ songs.length }} / {{ totalSongs || songs.length }}</text>
                </div>
                <div class="grid-row" v-for="(row, rowIndex) in songRows()" :key="'allr-' + rowIndex">
                    <div class="grid-cell" v-for="song in row" :key="'all-' + song.mid" @click="openSong(song, 'all')">
                        <image v-if="song.albumImg" class="grid-cover" :src="song.albumImg" resize="cover" />
                        <div v-else class="grid-cover-empty">
                            <image class="grid-cover-icon" :src="require('../images/icons/music.png')" resize="contain" />
                        </div>
                        <text class="grid-title">{{ song.name }}</text>
                        <text class="grid-sub">{{ song.singer || '未知歌手' }}</text>
                    </div>
                </div>
                <text class="load-more" v-if="hasMore && !isLoadingMore" @click="loadMoreSongs()">加载更多</text>
                <text class="load-more" v-if="isLoadingMore">加载中…</text>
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
