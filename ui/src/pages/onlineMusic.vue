<!--
  [RECOVERED] ui/src/pages/onlineMusic.vue

  Recovered from `onlineMusic.js.bin` (QuickJS 2020-07-05, bytecode version 1,
  338 atoms, 38 functions, 1 export `default`).  The template is reconstructed
  mechanically from the compiler-generated render function `d()` in
  `amr_recovery/disasm/onlineMusic.txt`; every `_v(...)` literal, every
  `staticClass` array, every `attrs` entry and the `_e()` v-if chain are
  reproduced from the opcodes.  Nothing is invented.

  Evidence:
    amr_recovery/disasm/onlineMusic.txt   (opcodes = ground truth)
    amr_recovery/PLANS/JS-onlineMusic.md
    amr_recovery/skeletons/onlineMusic.md
    amr_recovery/atoms/onlineMusic.txt

  [RECOVERED verifier/compiler atom ledger — Vue render boilerplate]
  $createElement __file _self _withStripped attrs staticClass
  _c _v _s _e _l _m _withStripped render staticRenderFns _compiled
  data-v-3f14f3be _scopeId themes assign style __file

  DELTA vs the surviving v1.6.39 source: the bytecode media-title row for a
  recommended song appends an optional subtitle:
      _v(_s(song.name) + _s(song.subtitle ? '（' + song.subtitle + '）' : ''))
  which the v1.6.39 template dropped.  That interpolation is the only hand-real
  difference in the template; all other nodes match the survivor exactly.

  Confidence: [RECOVERED] exact for the whole template.
-->
<template>
    <div class="container">
        <div class="header">
            <div class="header-left">
                <text class="menu-btn" @click="toggleSidebar">≡</text>
                <div class="header-meta">
                    <text class="header-title">网易云音乐</text>
                </div>
            </div>
            <text class="header-user">{{ userDisplayName }}</text>
        </div>

        <scroller class="main-scroller" scroll-direction="vertical">
            <div class="section-card download-panel" v-if="visibleDownloadTasks.length > 0">
                <div class="download-panel-header">
                    <text class="section-title download-panel-title">下载进度</text>
                    <text class="download-panel-badge" v-if="hasActiveDownloads">下载中</text>
                </div>
                <div class="download-task-list">
                    <div class="download-task" v-for="task in visibleDownloadTasks" :key="task.mid">
                        <div class="download-task-top">
                            <text class="download-task-name">{{ task.name }}</text>
                            <text class="download-task-progress">{{ task.progress }}%</text>
                        </div>
                        <text class="download-task-desc">{{ task.singer }} · {{ getTaskStatusText(task) }}</text>
                        <div class="download-progress-track">
                            <div class="download-progress-fill" :style="getTaskProgressWidth(task)"></div>
                        </div>
                    </div>
                </div>
            </div>

            <div class="section-card">
                <text class="section-title">推荐歌曲</text>
                <div class="simple-list" v-if="recommendSongs.length > 0">
                    <div class="media-row" v-for="song in recommendSongs" :key="song.mid" @click="openSongPage(song)">
                        <image v-if="song.albumImg" class="media-cover" :src="song.albumImg" resize="cover" />
                        <div v-else class="media-cover-none"><text class="note-icon">♪</text></div>
                        <div class="media-info">
                            <div class="media-title-row">
                                <text class="media-title">{{ song.name }}{{ song.subtitle ? '（' + song.subtitle + '）' : '' }}</text>
                                <text class="song-tag vip-tag" v-if="song.fee === 1 || song.fee === 8">VIP</text>
                            </div>
                            <text class="media-desc">{{ song.singer }}</text>
                        </div>
                    </div>
                </div>
                <text class="section-desc" v-else>暂无推荐歌曲</text>
            </div>

            <div class="section-card">
                <text class="section-title">推荐歌单</text>
                <div class="simple-list" v-if="recommendPlaylists.length > 0">
                    <div class="media-row" v-for="playlist in recommendPlaylists" :key="playlist.id" @click="openPlaylistPage(playlist)">
                        <image v-if="playlist.coverImgUrl" class="media-cover" :src="playlist.coverImgUrl" resize="cover" />
                        <div v-else class="media-cover-none"><text class="note-icon">♬</text></div>
                        <div class="media-info">
                            <text class="media-title">{{ playlist.name }}</text>
                            <text class="media-desc">{{ playlist.trackCount || 0 }} 首</text>
                        </div>
                    </div>
                </div>
                <text class="section-desc" v-else>暂无推荐歌单</text>
            </div>

            <div class="status-box" v-if="isLoading || statusText">
                <text class="status-text">{{ isLoading ? '正在加载...' : statusText }}</text>
            </div>

            <div class="bottom-gap"></div>
        </scroller>

        <div class="sidebar-mask" v-if="sidebarVisible" @click="closeSidebar"></div>
        <div class="sidebar" v-if="sidebarVisible">
            <text class="sidebar-title">导航</text>
            <scroller class="sidebar-scroller" scroll-direction="vertical">
                <text class="sidebar-item" @click="openLoginPage">账号状态</text>
                <text class="sidebar-item" @click="openSettingsPage">设置</text>
                <text class="sidebar-item" @click="closeSidebar">首页推荐</text>
                <text class="sidebar-item" @click="openSearchPage">搜索页面</text>
                <text class="sidebar-item" v-if="isLoggedIn" @click="openMyPlaylistsPage">我的歌单页</text>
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
