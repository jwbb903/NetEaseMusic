<template>
    <div class="container">
        <div class="page-bar">
            <text class="page-back" @click="goBack">返回</text>
            <text class="page-title">最近播放</text>
            <text class="page-action" @click="reload">刷新</text>
        </div>

        <div class="status-box" v-if="isLoading && entries.length === 0">
            <text class="status-text">正在读取最近播放…</text>
        </div>

        <div class="status-box" v-else-if="errorText">
            <text class="status-text">{{ errorText }}</text>
        </div>

        <div class="status-box" v-else-if="!isLoading && entries.length === 0">
            <text class="status-text">还没有播放记录</text>
            <text class="status-sub">登录后播放的歌曲会同步到这里，和手机端网易云的「最近播放」是同一份</text>
        </div>

        <scroller class="row-scroller" scroll-direction="vertical" v-else>
            <div class="list-inner">
                <!-- PenMusic SongRow, as on the hub; the trailing slot is "when"
                     instead of the track number, because a history is about time. -->
                <div class="srow" v-for="(entry, index) in entries" :key="entry.song.mid + '-' + entry.playedAt"
                     :class="isCurrent(entry) ? 'srow-current' : ''" @click="playEntry(entry, index)">
                    <image v-if="entry.song.albumImg" class="song-cover" :src="entry.song.albumImg" resize="cover" />
                    <div v-else class="song-cover song-cover-empty">
                        <image class="song-cover-icon" :src="require('../images/icons/music.png')" resize="contain" />
                    </div>
                    <div class="song-copy">
                        <text class="song-title" :class="isCurrent(entry) ? 'song-title-current' : ''">{{ entry.song.name }}</text>
                        <text class="song-artist">{{ entry.song.singer }}</text>
                    </div>
                    <div class="song-lead">
                        <text class="song-when">{{ whenLabel(entry) }}</text>
                        <text class="song-count" v-if="playCountLabel(entry)">{{ playCountLabel(entry) }}</text>
                    </div>
                </div>
            </div>
            <div class="bottom-gap"></div>
            <text class="status-text" v-if="statusText">{{ statusText }}</text>
        </scroller>
    </div>
</template>

<style lang="less" scoped>
@import url('neteaseRecent.less');
</style>

<script>
import neteaseRecent from './neteaseRecent';
export default neteaseRecent;
</script>
