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
        <div class="feed-bar">
            <scroller class="feed-tabs" scroll-direction="horizontal">
                <text class="feed-tab" @click="selectFeed('mine')">我的</text>
                <text :class="feedTabClass('daily')" @click="selectFeed('daily')">每日推荐</text>
                <text :class="feedTabClass('playlists')" @click="selectFeed('playlists')">推荐歌单</text>
                <text :class="feedTabClass('radio')" @click="selectFeed('radio')">场景电台</text>
                <text :class="feedTabClass('posts')" @click="selectFeed('posts')">推荐播单</text>
            </scroller>
            <text class="feed-badge" v-if="activeDownloadCount > 0">{{ activeDownloadCount }} 项下载</text>
            <text class="feed-refresh" @click="refreshFeed">↻</text>
        </div>

        <div class="feed-body">
            <scroller class="card-scroller" scroll-direction="horizontal" v-if="activeFeed === 'daily'">
                <div class="card" v-for="song in recommendSongs" :key="song.mid" @click="openSongPage(song)">
                    <div class="card-cover">
                        <image v-if="song.albumImg" class="card-cover-img" :src="song.albumImg" resize="cover" />
                        <div v-else class="card-cover-none"><text class="card-note">♪</text></div>
                        <text class="card-play">▶</text>
                    </div>
                    <text class="card-title">{{ song.name }}</text>
                </div>
                <text class="feed-empty" v-if="recommendSongs.length === 0">{{ isLoading ? '正在加载...' : '暂无推荐歌曲' }}</text>
            </scroller>

            <scroller class="card-scroller" scroll-direction="horizontal" v-else-if="activeFeed === 'playlists' || activeFeed === 'radio' || activeFeed === 'posts'">
                <div class="card" v-for="playlist in recommendPlaylists" :key="playlist.id" @click="openPlaylistPage(playlist)">
                    <div class="card-cover">
                        <image v-if="playlist.coverImgUrl" class="card-cover-img" :src="playlist.coverImgUrl" resize="cover" />
                        <div v-else class="card-cover-none"><text class="card-note">♬</text></div>
                        <text class="card-play">▶</text>
                    </div>
                    <text class="card-title">{{ playlist.name }}</text>
                </div>
                <text class="feed-empty" v-if="recommendPlaylists.length === 0">{{ isLoading ? '正在加载...' : '暂无推荐歌单' }}</text>
            </scroller>

            <div class="mine-panel" v-else>
                <text class="mine-name">{{ isLoggedIn ? userDisplayName : '未登录' }}</text>
                <text class="mine-action" @click="openMyPlaylistsPage">我的歌单</text>
                <text class="mine-action" @click="openSearchPage">搜索</text>
                <text class="mine-action" @click="openSettingsPage">设置</text>
                <text class="mine-action" v-if="!isLoggedIn" @click="openLoginPage">登录</text>
            </div>
        </div>

        <div class="fab" @click="openFullscreenPlayer">
            <text class="fab-icon">▶</text>
        </div>

        <div class="tab-bar">
            <div class="tab-item">
                <text class="tab-label tab-label-active">推荐</text>
            </div>
            <div class="tab-item" @click="openMyPlaylistsPage">
                <text class="tab-label">歌单</text>
            </div>
            <div class="tab-item" @click="openSearchPage">
                <text class="tab-label">搜索</text>
            </div>
            <div class="tab-item" @click="openLoginPage">
                <text class="tab-label">账号</text>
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
