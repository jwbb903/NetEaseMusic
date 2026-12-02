<template>
    <div class="container">
        <scroller class="main-scroller" scroll-direction="vertical" @scroll="handleScroll">
            <div class="page-bar">
                <text class="page-back" @click="goBack">返回</text>
                <text class="page-title">音乐云盘</text>
                <text class="page-action" @click="deleteMode ? cancelDeleteMode() : enterDeleteMode()">{{ deleteMode ? '完成' : '删除' }}</text>
                <text class="page-action page-action-gap" @click="reload">刷新</text>
            </div>
            <text class="page-status" v-if="statusText">{{ statusText }}</text>

            <div class="status-box" v-if="isLoading && songs.length === 0">
                <text class="status-text">正在读取云盘…</text>
            </div>

            <div class="status-box" v-else-if="errorText">
                <text class="status-text">{{ errorText }}</text>
            </div>

            <div class="status-box" v-else-if="!isLoading && songs.length === 0">
                <text class="status-text">云盘里还没有歌曲</text>
                <text class="status-sub">在手机或电脑端网易云的「音乐云盘」上传后，这里就能看到</text>
            </div>

            <!-- Usage line: compact, only when the listing reported a quota. -->
            <div class="usage-bar" v-if="songs.length && usageText()">
                <text class="usage-text">{{ songs.length }} 首 · {{ usageText() }}</text>
            </div>

            <!-- Wide rows: uploads are often unnamed or share a cover, so a
                 grid of thumbnails made every entry look identical. -->
            <div
                class="cloud-row"
                v-for="(item, index) in songs"
                :key="item.songId"
                @click="playSong(item, index)"
            >
                <!-- [FIX 2.0.1] drop the ✓ glyph (not in the pen font); the
                     filled accent square IS the checked state. -->
                <div class="cloud-check" v-if="deleteMode" :class="pendingDelete && pendingDelete.songId === item.songId ? 'cloud-check-on' : ''"></div>
                <image v-if="item.albumImg" class="cloud-cover" :src="item.albumImg" resize="cover" />
                <div v-else class="cloud-cover cloud-cover-fallback">
                    <text class="cloud-cover-badge">{{ item.unmatched ? '文件' : '云' }}</text>
                </div>
                <div class="cloud-main">
                    <text class="cloud-title" :class="item.unmatched ? 'cloud-title-dim' : ''">{{ item.name }}</text>
                    <text class="cloud-sub">{{ item.artist || '未知歌手' }}{{ item.album ? ' · ' + item.album : '' }}</text>
                    <text class="cloud-note" v-if="item.unmatched">未匹配到曲库 · 无歌词</text>
                </div>
                <div class="cloud-side">
                    <text class="cloud-duration">{{ item.duration ? formatDuration(item.duration) : '--:--' }}</text>
                    <text class="cloud-size" v-if="item.size">{{ formatFileSize(item.size) }}</text>
                </div>
                <text class="cloud-down" v-if="!deleteMode && !item.unmatched" @click.stop="downloadSong(item)">下载</text>
            </div>

            <div class="status-box" v-if="isLoadingMore">
                <text class="status-text">加载更多…</text>
            </div>

            <div class="bottom-gap"></div>
        </scroller>

        <!-- Delete confirmation. Deleting from the cloud disk is irreversible
             and removes the file from the user's account, so it always asks. -->
        <div class="modal-mask" v-if="pendingDelete" @click="cancelDelete">
            <div class="modal-card" @click.stop="">
                <text class="modal-title">删除云盘文件</text>
                <text class="modal-body">「{{ pendingDelete.name }}」会从你的网易云云盘中删除，无法恢复。</text>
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
    </div>
</template>

<style lang="less" scoped>
@import url('neteaseCloud.less');
</style>

<script>
import neteaseCloud from './neteaseCloud';
export default neteaseCloud;
</script>
