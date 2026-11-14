<template>
    <div class="container">
        <div class="feed-bar">
            <text class="feed-title">{{ tabTitle }}</text>
            <text class="feed-badge" v-if="activeDownloadCount > 0">{{ activeDownloadCount }} 项下载</text>
            <image class="feed-icon" :src="require('../images/icons/search.png')" resize="contain" @click="selectTab('search')" />
            <image class="feed-icon" :src="require('../images/icons/refresh.png')" resize="contain" @click="refreshFeed" />
        </div>

        <div class="feed-body">
            <!-- 推荐 -->
            <scroller class="card-scroller" scroll-direction="horizontal" v-if="activeTab === 'daily'">
                <div class="card" v-for="song in recommendSongs" :key="song.mid" @click="openSongPage(song)">
                    <image v-if="song.albumImg" class="card-cover" :src="song.albumImg" resize="cover" />
                    <div v-else class="card-cover-empty">
                        <image class="card-cover-icon" :src="require('../images/icons/music.png')" resize="contain" />
                    </div>
                    <text class="card-title">{{ song.name }}</text>
                </div>
                <text class="feed-empty" v-if="recommendSongs.length === 0">{{ isLoading ? '正在加载...' : '暂无推荐歌曲' }}</text>
            </scroller>

            <!-- 歌单：我的歌单 + 推荐歌单，都在本页 -->
            <scroller class="feed-scroller" scroll-direction="vertical" v-else-if="activeTab === 'playlists'">
                <text class="section-label" v-if="userPlaylists.length > 0">我的歌单</text>
                <div class="row-item" v-for="playlist in userPlaylists" :key="playlist.id" @click="openPlaylistPage(playlist)">
                    <image v-if="playlist.coverImgUrl" class="row-cover" :src="playlist.coverImgUrl" resize="cover" />
                    <div v-else class="row-cover-empty">
                        <image class="row-cover-icon" :src="require('../images/icons/queue_music.png')" resize="contain" />
                    </div>
                    <div class="row-meta">
                        <text class="row-title">{{ playlist.name }}</text>
                        <text class="row-desc">{{ playlist.trackCount }} 首</text>
                    </div>
                </div>
                <text class="section-label">推荐歌单</text>
                <div class="row-item" v-for="playlist in recommendPlaylists" :key="'r' + playlist.id" @click="openPlaylistPage(playlist)">
                    <image v-if="playlist.coverImgUrl" class="row-cover" :src="playlist.coverImgUrl" resize="cover" />
                    <div v-else class="row-cover-empty">
                        <image class="row-cover-icon" :src="require('../images/icons/queue_music.png')" resize="contain" />
                    </div>
                    <div class="row-meta">
                        <text class="row-title">{{ playlist.name }}</text>
                        <text class="row-desc">{{ playlist.trackCount }} 首</text>
                    </div>
                </div>
                <div class="bottom-gap"></div>
            </scroller>

            <!-- 搜索：本页内联，不再跳页 -->
            <div class="search-panel" v-else-if="activeTab === 'search'">
                <div class="search-head">
                    <text class="search-input" @click="openSearchKeyboard">{{ searchKeyword || '搜索歌曲、歌手' }}</text>
                    <image class="search-icon" :src="require('../images/icons/close.png')" resize="contain" @click="clearSearch" />
                </div>
                <scroller class="search-list" scroll-direction="vertical">
                    <div class="row-item" v-for="song in searchSongs" :key="'s' + song.mid" @click="openSongPage(song)">
                        <div class="row-meta">
                            <text class="row-title">{{ song.name }}</text>
                            <text class="row-desc">{{ song.singer }}</text>
                        </div>
                    </div>
                    <text class="feed-empty" v-if="searchSongs.length === 0">{{ searchLoading ? '搜索中...' : '输入关键词开始搜索' }}</text>
                </scroller>
            </div>

            <!-- 我的 -->
            <div class="mine-panel" v-else>
                <image class="mine-avatar" :src="require('../images/icons/music.png')" resize="contain" />
                <div class="mine-meta">
                    <text class="mine-name">{{ userDisplayName }}</text>
                    <text class="mine-desc">{{ isLoggedIn ? '已登录 · 歌单可同步' : '登录后可同步歌单与收藏' }}</text>
                </div>
                <text class="mine-action" v-if="!isLoggedIn" @click="loginGuest">游客登录</text>
                <text class="mine-action" v-if="!isLoggedIn" @click="openLoginPage">扫码登录</text>
                <text class="mine-action" v-if="isLoggedIn" @click="logoutCurrent">退出登录</text>
                <text class="mine-action" @click="openSettingsPage">设置</text>
            </div>
        </div>

        <div class="fab" @click="openFullscreenPlayer">
            <image class="fab-icon" :src="require('../images/icons/play.png')" resize="contain" />
        </div>

        <div class="tab-bar">
            <div class="tab-item" v-for="tab in hubTabs" :key="tab.tab" @click="selectTab(tab.tab)">
                <text class="tab-label" :class="activeTab === tab.tab ? 'tab-label-active' : ''">{{ tab.label }}</text>
            </div>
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
