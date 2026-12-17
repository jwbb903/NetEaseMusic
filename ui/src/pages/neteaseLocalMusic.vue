<template>
    <div class="container">
        <div class="page-bar">
            <text class="page-back" @click="activeGroup ? leaveGroup() : goBack()">{{ activeGroup ? '分类' : '返回' }}</text>
            <text class="page-title">{{ activeGroup || '本地音乐' }}</text>
            <text class="page-count">{{ visibleTracks.length }} 首</text>
            <text class="page-refresh" @click="deleteMode ? cancelDeleteMode() : enterDeleteMode()">{{ deleteMode ? '完成' : '批量删除' }}</text>
            <text class="page-refresh" v-if="!deleteMode" @click="reload">刷新</text>
        </div>

        <scroller class="main-scroller" scroll-direction="vertical" @loadmore="onLoadMore">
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
                <!-- [2.1.33] Only offered once at least one track was saved as part
                     of a playlist; otherwise it would be an empty tab. -->
                <text v-if="hasPlaylists" class="group-tab" :class="groupMode === 'playlist' ? 'group-tab-on' : ''" @click="setGroupMode('playlist')">歌单</text>
            </div>

            <!-- [2.1.42] Sort order for the flat song list (PStore ticket:
                 下载的歌曲弄个按时间，作者，首字母排序). Only on the 歌曲 tab
                 — the grouped tabs already order themselves. -->
            <div class="group-tabs" v-if="!activeGroup && groupMode === 'song'">
                <text class="group-tab" :class="sortMode === 'default' ? 'group-tab-on' : ''" @click="setSortMode('default')">默认</text>
                <text class="group-tab" :class="sortMode === 'time' ? 'group-tab-on' : ''" @click="setSortMode('time')">按时间</text>
                <text class="group-tab" :class="sortMode === 'artist' ? 'group-tab-on' : ''" @click="setSortMode('artist')">按歌手</text>
                <text class="group-tab" :class="sortMode === 'title' ? 'group-tab-on' : ''" @click="setSortMode('title')">首字母</text>
            </div>

            <div class="status-box" v-if="isLoading && tracks.length === 0">
                <text class="status-text">正在扫描本地音乐...</text>
            </div>

            <!-- Grouped index: artist/album name plus how many tracks it holds.
                 [2.1.33] v-if/v-else instead of two always-mounted v-for lists whose
                 source expression toggled between [] and the data: Falcon does not
                 re-evaluate a `v-for` whose iterable is a nested ternary, so the
                 group rows stayed on screen after a tap and the song list never
                 appeared. -->
            <div class="group-list" v-if="showGroups">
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
            </div>

            <!-- Flat track list. Wide rows rather than a six-across grid: local
                 files often share one cover, and a 92px thumbnail made every
                 entry look identical. -->
            <div class="track-list" v-else>
                <div
                    class="local-row"
                    v-for="track in renderedTracks"
                    :key="track.path"
                    @click="deleteMode ? toggleChecked(track) : play(track)"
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
                    <!-- [FIX 2.0.1] ☑/☐ (U+2610/2611) are NOT in the pen's font —
                         the multi-select checkboxes rendered as blank. Draw the box
                         with CSS instead: an empty bordered square, filled when
                         checked (project ternary-class convention). -->
                    <div v-if="deleteMode" :class="isChecked(track) ? 'local-check-on' : 'local-check'"></div>
                </div>
            </div>

            <!-- Deletion is destructive and the files live outside the app
                 sandbox, so it is confirmed per track instead of on the first
                 tap of an edit-mode row. -->
            <div class="modal-mask" v-if="pendingDelete" @click="cancelDelete">
                <div class="modal-card" @click.stop="">
                    <text class="modal-title">删除歌曲</text>
                    <text class="modal-body">将从 /userdisk/Music 删除「{{ pendingDelete.title }}」及其歌词、封面，确定继续？</text>
                    <div class="modal-actions">
                        <div class="modal-btn modal-cancel" @click="cancelDelete">
                            <text class="modal-btn-text">取消</text>
                        </div>
                        <div class="modal-btn modal-ok" @click="confirmDelete">
                            <text class="modal-btn-text modal-ok-text">删除</text>
                        </div>
                    </div>
                </div>
            </div>

            <div class="empty-card" v-if="!isLoading && !tracks.length">
                <text class="empty-title">还没有下载的歌曲</text>
            </div>

            <div class="empty-card" v-if="tracks.length && !visibleTracks.length">
                <text class="empty-title">没有匹配的歌曲</text>
            </div>

            <div class="bottom-gap"></div>
        </scroller>

        <!-- [PENMUSIC-PORT 1.0.95] Multi-select toolbar (PenMusic 批量操作). -->
        <div class="local-toolbar" v-if="deleteMode">
            <div class="local-tool-btn" @click="selectAllVisible">
                <text class="local-tool-text">{{ checked.length === visibleTracks.length && visibleTracks.length ? '取消全选' : '全选' }}</text>
            </div>
            <div class="local-tool-btn local-tool-danger" @click="deleteChecked">
                <text class="local-tool-text">删除({{ checked.length }})</text>
            </div>
        </div>

        <text class="local-toast" v-if="toast">{{ toast }}</text>
    </div>
</template>

<style lang="less" scoped>
@import url('neteaseLocalMusic.less');
</style>

<script>
import neteaseLocalMusic from './neteaseLocalMusic';
export default neteaseLocalMusic;
</script>
