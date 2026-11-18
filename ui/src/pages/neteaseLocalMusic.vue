<template>
    <div class="container">
        <div class="page-bar">
            <text class="page-back" @click="activeGroup ? leaveGroup() : goBack()">{{ activeGroup ? '分类' : '返回' }}</text>
            <text class="page-title">{{ activeGroup || '本地音乐' }}</text>
            <text class="page-count">{{ visibleTracks.length }} 首</text>
            <text class="page-refresh" @click="reload">刷新</text>
        </div>

        <scroller class="main-scroller" scroll-direction="vertical">
            <!-- Tap target that raises the system keyboard. A bare <input> does not
                 summon it on this device, so every searchable page uses
                 startTextEdit instead. -->
            <div class="search-bar" @click="openKeyboard">
                <image class="search-icon" :src="require('../images/icons/search.png')" resize="contain" />
                <text class="search-placeholder">{{ keyword || '搜索本地歌曲' }}</text>
                <text class="search-clear" v-if="keyword" @click="clearKeyword">清空</text>
            </div>

            <div class="group-tabs" v-if="!activeGroup">
                <text class="group-tab" :class="groupMode === 'song' ? 'group-tab-on' : ''" @click="setGroupMode('song')">歌曲</text>
                <text class="group-tab" :class="groupMode === 'artist' ? 'group-tab-on' : ''" @click="setGroupMode('artist')">歌手</text>
                <text class="group-tab" :class="groupMode === 'album' ? 'group-tab-on' : ''" @click="setGroupMode('album')">专辑</text>
            </div>

            <div class="status-box" v-if="isLoading && tracks.length === 0">
                <text class="status-text">正在扫描本地音乐...</text>
            </div>

            <!-- Grouped index: artist/album name plus how many tracks it holds. -->
            <div
                class="group-row"
                v-for="row in groupRows"
                :key="'g-' + row.name"
                @click="openGroup(row)"
            >
                <image v-if="row.cover" class="group-cover" :src="row.cover" resize="cover" />
                <div v-else class="group-cover group-cover-fallback">
                    <image class="group-cover-icon" :src="require('../images/icons/music.png')" resize="contain" />
                </div>
                <div class="group-main">
                    <text class="group-name">{{ row.name }}</text>
                    <text class="group-sub">{{ row.count }} 首</text>
                </div>
                <text class="group-go">›</text>
            </div>

            <!-- Flat track list. Wide rows rather than a six-across grid: local
                 files often share one cover, and a 92px thumbnail made every
                 entry look identical. -->
            <div
                class="local-row"
                v-for="track in (groupMode === 'song' || activeGroup ? visibleTracks : [])"
                :key="track.path"
                @click="play(track)"
            >
                <image v-if="track.cover" class="local-cover" :src="track.cover" resize="cover" />
                <div v-else class="local-cover local-cover-fallback">
                    <text class="local-format">{{ track.format || 'AUDIO' }}</text>
                </div>
                <div class="local-main">
                    <text class="local-title">{{ track.title }}</text>
                    <text class="local-artist">{{ track.artist }} · {{ track.album }}</text>
                </div>
                <text class="local-duration">{{ formatDuration(track.duration) }}</text>
            </div>

            <div class="empty-card" v-if="!isLoading && !tracks.length">
                <text class="empty-title">还没有下载的歌曲</text>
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
