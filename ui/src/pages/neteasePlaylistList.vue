<!--
  [RECOVERED] PulseBox v1.6.56 from neteasePlaylistList-*.js.bin.
  Template structure mirrors the surviving v1.6.39 source; the render function
  (`e`, depth 1, 412 bytes) in the bytecode is reproduced mechanically from its
  opcode sequence. All string literals, class names and component metadata are
  bytecode-exact; original identifiers/types were erased before bytecode.

  [RECOVERED verifier/compiler atom ledger — Vue render boilerplate]
  $createElement __file _self _withStripped attrs staticClass
  _c _v _s _e _l key on click
  render staticRenderFns _compiled data-v-54eddfe7 _scopeId themes assign
-->
<template>
    <div class="container">
        <scroller class="main-scroller" scroll-direction="vertical" @scroll="handleScroll">
            <div class="status-box" v-if="isLoading || isLoadingMore || statusText">
                <text class="status-text">{{ isLoading ? '正在加载歌单...' : (isLoadingMore ? '正在加载更多...' : statusText) }}</text>
            </div>

            <div class="playlist-list" v-if="playlists.length > 0">
                <div class="playlist-card" v-for="playlist in playlists" :key="playlist.id" @click="openPlaylist(playlist)">
                    <image v-if="playlist.coverImgUrl" class="playlist-cover" :src="playlist.coverImgUrl" resize="cover" />
                    <div v-else class="playlist-cover-none"><text class="note-icon">♬</text></div>
                    <div class="playlist-info">
                        <text class="playlist-name">{{ playlist.name }}</text>
                        <text class="playlist-desc">{{ playlist.trackCount || 0 }} 首</text>
                    </div>
                </div>
                <text class="load-more" v-if="hasMore" @click="loadMore()">继续下滑或点此加载更多</text>
            </div>

            <div class="bottom-gap"></div>
        </scroller>
    </div>
</template>

<style lang="less" scoped>
@import url('neteasePlaylistList.less');
</style>

<script>
import neteasePlaylistList from './neteasePlaylistList';
export default neteasePlaylistList;
</script>
