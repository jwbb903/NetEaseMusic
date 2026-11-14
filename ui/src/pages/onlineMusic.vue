<template>
    <div class="container">
        <!-- Top switch bar: the 840x234 strip has no room for a drawer, so the
             section switch lives here as a horizontally scrolling rail. -->
        <div class="feed-bar">
            <scroller class="feed-tabs" scroll-direction="horizontal">
                <text class="feed-tab" @click="selectFeed('mine')">我的</text>
                <text :class="feedTabClass('daily')" @click="selectFeed('daily')">每日推荐</text>
                <text :class="feedTabClass('playlists')" @click="selectFeed('playlists')">推荐歌单</text>
            </scroller>
            <text class="feed-badge" v-if="activeDownloadCount > 0">{{ activeDownloadCount }} 项下载</text>
            <image class="feed-icon" :src="require('../images/icons/search.png')" resize="contain" @click="openSearchPanel" />
            <image class="feed-icon" :src="require('../images/icons/refresh.png')" resize="contain" @click="refreshFeed" />
        </div>

        <div class="feed-body">
            <scroller class="card-scroller" scroll-direction="horizontal" v-if="activeFeed === 'daily'">
                <div class="card" v-for="song in recommendSongs" :key="song.mid" @click="openSongPage(song)">
                    <image v-if="song.albumImg" class="card-cover" :src="song.albumImg" resize="cover" />
                    <div v-else class="card-cover-empty">
                        <image class="card-cover-icon" :src="require('../images/icons/music.png')" resize="contain" />
                    </div>
                    <text class="card-title">{{ song.name }}</text>
                </div>
                <text class="feed-empty" v-if="recommendSongs.length === 0">{{ isLoading ? '正在加载...' : '暂无推荐歌曲' }}</text>
            </scroller>

            <scroller class="card-scroller" scroll-direction="horizontal" v-else-if="activeFeed === 'playlists'">
                <div class="card" v-for="playlist in recommendPlaylists" :key="playlist.id" @click="openPlaylistPage(playlist)">
                    <image v-if="playlist.coverImgUrl" class="card-cover" :src="playlist.coverImgUrl" resize="cover" />
                    <div v-else class="card-cover-empty">
                        <image class="card-cover-icon" :src="require('../images/icons/queue_music.png')" resize="contain" />
                    </div>
                    <text class="card-title">{{ playlist.name }}</text>
                </div>
                <text class="feed-empty" v-if="recommendPlaylists.length === 0">{{ isLoading ? '正在加载...' : '暂无推荐歌单' }}</text>
            </scroller>

            <div class="mine-panel" v-else>
                <text class="mine-name">{{ isLoggedIn ? userDisplayName : '未登录' }}</text>
                <text class="mine-action" @click="openMyPlaylistsPage">我的歌单</text>
                <text class="mine-action" @click="openSettingsPage">设置</text>
                <text class="mine-action" v-if="!isLoggedIn" @click="openLoginPage">登录</text>
            </div>
        </div>

        <!-- Round summon button: opens the full-screen player, like the
             official client's bottom-left player bubble. -->
        <div class="fab" @click="openFullscreenPlayer">
            <image class="fab-icon" :src="require('../images/icons/play.png')" resize="contain" />
        </div>

        <div class="tab-bar">
            <div class="tab-item">
                <text class="tab-label tab-label-active">推荐</text>
            </div>
            <div class="tab-item" @click="openMyPlaylistsPage">
                <text class="tab-label">歌单</text>
            </div>
            <div class="tab-item" @click="openSearchPanel">
                <text class="tab-label">搜索</text>
            </div>
            <div class="tab-item" @click="openLoginPage">
                <text class="tab-label">账号</text>
            </div>
        </div>

        <!-- In-page search: replaces the rail instead of pushing a route. -->
        <div class="search-overlay" v-if="searchVisible">
            <div class="search-head">
                <text class="search-input" @click="openSearchKeyboard">{{ searchKeyword || '搜索歌曲、歌手' }}</text>
                <image class="search-close" :src="require('../images/icons/close.png')" resize="contain" @click="closeSearch" />
            </div>
            <scroller class="search-list" scroll-direction="vertical">
                <div class="search-row" v-for="song in searchSongs" :key="song.mid" @click="openSongPage(song)">
                    <text class="search-row-title">{{ song.name }}</text>
                    <text class="search-row-desc">{{ song.singer }}</text>
                </div>
                <text class="search-empty" v-if="searchSongs.length === 0">{{ searchLoading ? '搜索中...' : '输入关键词开始搜索' }}</text>
            </scroller>
        </div>
    </div>
</template>

<style lang="less" scoped>
@import url('onlineMusic.less');
</style>

<script>
import onlineMusic from './onlineMusic';
export default onlineMusic;
</script>
