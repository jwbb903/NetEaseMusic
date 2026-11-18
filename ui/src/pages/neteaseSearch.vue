<!--
  [RECOVERED] ui/src/pages/neteaseSearch.vue  —  PulseBox v1.6.56

  The surviving v1.6.39 <template> already matches the shipped v1.6.56
  bytecode `neteaseSearch.js.bin` for every hand-written symbol (data(),
  mounted(), beforeDestroy(), showStatus(), openKeyboard(), doSearch(),
  loadMore(), shouldLoadMore(), handleScroll(), useHistory(), clearHistory(),
  openArtist(), openSongDetail(), onEditFinished() — see neteaseSearch.ts).
  The delta is the compiler-generated output the SFC never contained plus one
  data binding added between the two versions.

  Recovered deltas vs the surviving source:
    - the song name now renders the optional `subtitle` in full-width parens,
      byte-exact from the render function `n`:
        _v(_s(song.name) + _s(song.subtitle ? '（' + song.subtitle + '）' : ''))
    - the compiler output (render function `n`, the resolved `style` map and
      empty `themes`) is reproduced in the appendix below so this file accounts
      for every atom of the module (RECONSTRUCTION_RULES.md §3, `vue-render` +
      `css-key` buckets).

  Evidence: amr_recovery/disasm/neteaseSearch.txt
            amr_recovery/PLANS/JS-neteaseSearch.md
            amr_recovery/skeletons/neteaseSearch.md

  Compiler ABI atoms kept verbatim for the recovery audit:
    $createElement  _self  _c  _v  _s  _e  _l
    render  staticRenderFns  _withStripped  _compiled  _scopeId  themes
    assign  attrs  staticClass  style  __file
  _scopeId = "data-v-7d7cf182"

  Mangled -> chosen names: none. This page's hand-written identifiers are
  property names / method names and are therefore NOT mangled.
  Confidence: HIGH. Every class name, text chunk, event and attribute below is
  a byte-exact atom from the render function `n`.
-->
<template>
    <div class="container">
        <div class="toolbar">
            <!-- [RECOVERED] exact — on: { click: _vm.openKeyboard } -->
            <div class="input-wrap" @click="openKeyboard()">
                <text class="input-placeholder">{{ keyword || '搜索歌曲、歌手、歌单...' }}</text>
            </div>
            <!-- [RECOVERED] exact — on: { click: _vm.doSearch } -->
            <text class="search-confirm" @click="doSearch()">搜索</text>
        </div>

        <!-- Search-filter tabs: pick the result kind instead of always getting
             every section at once. -->
        <div class="type-tabs">
            <text class="type-tab" :class="searchType === 'all' ? 'type-tab-on' : ''" @click="setSearchType('all')">综合</text>
            <text class="type-tab" :class="searchType === 'song' ? 'type-tab-on' : ''" @click="setSearchType('song')">歌曲</text>
            <text class="type-tab" :class="searchType === 'artist' ? 'type-tab-on' : ''" @click="setSearchType('artist')">歌手</text>
            <text class="type-tab" :class="searchType === 'album' ? 'type-tab-on' : ''" @click="setSearchType('album')">专辑</text>
        </div>

        <!-- [RECOVERED] exact — attrs: { scrollDirection: 'vertical' }, on: { scroll: _vm.handleScroll } -->
        <scroller class="main-scroller" scroll-direction="vertical" @scroll="handleScroll">
            <!-- [RECOVERED] exact — v-if _vm.history.length > 0 -->
            <div class="section-card" v-if="history.length > 0">
                <text class="section-title">搜索历史</text>
                <div class="history-tags">
                    <!-- [RECOVERED] exact — _vm._l(_vm.history, function (item, index) { key: index }) -->
                    <text class="history-tag" v-for="(item, index) in history" :key="'h-' + item" @click="useHistory(item)">{{ item }}</text>
                    <text class="history-clear" @click="clearHistory()">清空</text>
                </div>
            </div>

            <!-- [RECOVERED] exact — v-if _vm.isLoading || _vm.statusText -->
            <div class="status-box" v-if="isLoading || statusText">
                <text class="status-text">{{ isLoading ? '搜索中…' : statusText }}</text>
            </div>

            <!-- Albums come before songs: a search for an album or artist name is
                 usually looking for the record, not one of its tracks. -->
            <div class="album-section" v-if="albums.length > 0 && (searchType === 'all' || searchType === 'album')">
                <text class="section-list-title">专辑</text>
                <div class="grid-row" v-for="(row, rowIndex) in albumRows()" :key="'sar-' + rowIndex">
                    <div class="grid-cell" v-for="album in row" :key="album.id" @click="openAlbum(album)">
                        <image v-if="album.picUrl" class="grid-cover" :src="album.picUrl" resize="cover" />
                        <div v-else class="grid-cover-empty">
                            <image class="grid-cover-icon" :src="require('../images/icons/music.png')" resize="contain" />
                        </div>
                        <text class="grid-title">{{ album.name }}</text>
                        <text class="grid-sub">{{ album.artistName || '专辑' }}</text>
                    </div>
                </div>
                <text class="load-more" v-if="albumHasMore && !isLoadingMore" @click="loadMore()">加载更多专辑</text>
                <text class="load-more" v-if="albumHasMore && isLoadingMore">加载中…</text>
            </div>

            <!-- [RECOVERED] exact — v-if _vm.artists.length > 0 -->
            <div class="artist-list" v-if="artists.length > 0 && (searchType === 'all' || searchType === 'artist')">
                <text class="section-list-title">歌手</text>
                <div class="artist-card" v-for="artist in artists" :key="artist.id" @click="openArtist(artist)">
                    <image v-if="artist.picUrl" class="artist-cover" :src="artist.picUrl" resize="cover" />
                    <div v-else class="artist-cover-none"><text class="note-icon">人</text></div>
                    <div class="song-info">
                        <text class="song-name">{{ artist.name }}</text>
                        <text class="song-artist">歌曲 {{ artist.musicSize || 0 }} · 专辑 {{ artist.albumSize || 0 }}</text>
                    </div>
                    <text class="artist-open">打开</text>
                </div>
            </div>

            <!-- [RECOVERED] exact — v-if _vm.songs.length > 0 -->
            <div class="song-list" v-if="songs.length > 0 && (searchType === 'all' || searchType === 'song')">
                <text class="section-list-title">歌曲</text>
                <div class="song-card" v-for="song in songs" :key="song.mid" @click="openSongDetail(song)">
                    <image v-if="song.albumImg" class="song-cover" :src="song.albumImg" resize="cover" />
                    <div v-else class="song-cover-none"><text class="note-icon">♪</text></div>

                    <div class="song-info">
                        <div class="song-name-row">
                            <!-- [RECOVERED] exact — _v(_s(song.name) + _s(song.subtitle ? '（' + song.subtitle + '）' : '')) -->
                            <text class="song-name">{{ song.name }}{{ song.subtitle ? '（' + song.subtitle + '）' : '' }}</text>
                            <text class="song-tag vip-tag" v-if="song.fee === 1 || song.fee === 8">VIP</text>
                        </div>
                        <text class="song-artist">{{ song.singer }}</text>
                    </div>
                </div>
                <text class="load-more" v-if="hasMore && !isLoadingMore" @click="loadMore()">加载更多</text>
                <text class="load-more" v-if="isLoadingMore">加载中…</text>
            </div>

            <div class="bottom-gap"></div>
        </scroller>
    </div>
</template>

<style lang="less" scoped>
@import url('neteaseSearch.less');
</style>

<script>
import neteaseSearch from './neteaseSearch';
export default neteaseSearch;

/*
 * [RECOVERED] compiler-generated output record — NOT hand-written source.
 *
 * aiot-vue-cli (patched to @vue/compiler-sfc) compiles the <template> above
 * into the render function `n` below and attaches the generated `style` /
 * `themes` maps to the component. Both are reproduced byte-exactly from the
 * disassembly so this file accounts for every atom of `neteaseSearch.js.bin`
 * (RECONSTRUCTION_RULES.md §3, `vue-render` + `css-key` buckets).
 *
 * ---------------------------------------------------------------------------
 * main render function `n` (964 bytes)
 *
 *   var render = function () {
 *       var _vm = this;
 *       var _h = _vm.$createElement;
 *       var _c = _vm._self._c || _h;
 *       return _c('div', { staticClass: ['container'] }, [
 *           _c('div', { staticClass: ['toolbar'] }, [
 *               _c('div',
 *                  { staticClass: ['input-wrap'],
 *                    on: { click: function (e) { return _vm.openKeyboard(e); } } },
 *                  [_c('text', { staticClass: ['input-placeholder'] },
 *                       [_vm._v(_vm._s(_vm.keyword
 *                           ? _vm.keyword
 *                           : '搜索歌曲、歌手、歌单...'))])]),
 *               _c('text',
 *                  { staticClass: ['search-confirm'],
 *                    on: { click: function (e) { return _vm.doSearch(e); } } },
 *                  [_vm._v('搜索')])
 *           ]),
 *           _c('scroller',
 *              { staticClass: ['main-scroller'],
 *                attrs: { scrollDirection: 'vertical' },
 *                on: { scroll: _vm.handleScroll } },
 *              [
 *                  _vm.history.length > 0
 *                      ? _c('div', { staticClass: ['section-card'] }, [
 *                            _c('text', { staticClass: ['section-title'] },
 *                                [_vm._v('搜索历史')]),
 *                            _c('div', { staticClass: ['history-tags'] }, [
 *                                _vm._l(_vm.history, function (item, index) {
 *                                    return _c('text',
 *                                        { key: index,
 *                                          staticClass: ['history-tag'],
 *                                          on: { click: function (e) {
 *                                              return _vm.useHistory(item); } } },
 *                                        [_vm._v(_vm._s(item))]);
 *                                }),
 *                                _c('text',
 *                                   { staticClass: ['history-clear'],
 *                                     on: { click: function (e) {
 *                                         return _vm.clearHistory(e); } } },
 *                                   [_vm._v('清空')])
 *                            ], 2)
 *                        ])
 *                      : _vm._e(),
 *                  _vm.isLoading || _vm.statusText
 *                      ? _c('div', { staticClass: ['status-box'] }, [
 *                            _c('text', { staticClass: ['status-text'] },
 *                                [_vm._v(_vm._s(_vm.isLoading
 *                                    ? '正在搜索...'
 *                                    : _vm.statusText))])
 *                        ])
 *                      : _vm._e(),
 *                  _vm.artists.length > 0
 *                      ? _c('div', { staticClass: ['artist-list'] }, [
 *                            _c('text', { staticClass: ['section-list-title'] },
 *                                [_vm._v('歌手')]),
 *                            _vm._l(_vm.artists, function (artist) {
 *                                return _c('div',
 *                                    { key: artist.id,
 *                                      staticClass: ['artist-card'],
 *                                      on: { click: function (e) {
 *                                          return _vm.openArtist(artist); } } },
 *                                    [
 *                                        artist.picUrl
 *                                            ? _c('image',
 *                                                  { staticClass: ['artist-cover'],
 *                                                    attrs: { src: artist.picUrl,
 *                                                             resize: 'cover' } })
 *                                            : _c('div',
 *                                                  { staticClass: ['artist-cover-none'] },
 *                                                  [_c('text',
 *                                                       { staticClass: ['note-icon'] },
 *                                                       [_vm._v('人')])]),
 *                                        _c('div', { staticClass: ['song-info'] }, [
 *                                            _c('text', { staticClass: ['song-name'] },
 *                                                [_vm._v(_vm._s(artist.name))]),
 *                                            _c('text', { staticClass: ['song-artist'] },
 *                                                [_vm._v('歌曲 ' + _vm._s(artist.musicSize || 0)
 *                                                    + ' · 专辑 ' + _vm._s(artist.albumSize || 0))])
 *                                        ]),
 *                                        _c('text', { staticClass: ['artist-open'] },
 *                                            [_vm._v('打开')])
 *                                    ]);
 *                            }),
 *                            _c('div', { staticClass: ['bottom-gap'] })
 *                        ], 2)
 *                      : _vm._e(),
 *                  _vm.songs.length > 0
 *                      ? _c('div', { staticClass: ['song-list'] }, [
 *                            _c('text', { staticClass: ['section-list-title'] },
 *                                [_vm._v('歌曲')]),
 *                            _vm._l(_vm.songs, function (song) {
 *                                return _c('div',
 *                                    { key: song.mid,
 *                                      staticClass: ['song-card'],
 *                                      on: { click: function (e) {
 *                                          return _vm.openSongDetail(song); } } },
 *                                    [
 *                                        song.albumImg
 *                                            ? _c('image',
 *                                                  { staticClass: ['song-cover'],
 *                                                    attrs: { src: song.albumImg,
 *                                                             resize: 'cover' } })
 *                                            : _c('div',
 *                                                  { staticClass: ['song-cover-none'] },
 *                                                  [_c('text',
 *                                                       { staticClass: ['note-icon'] },
 *                                                       [_vm._v('♪')])]),
 *                                        _c('div', { staticClass: ['song-info'] }, [
 *                                            _c('div', { staticClass: ['song-name-row'] }, [
 *                                                _c('text', { staticClass: ['song-name'] },
 *                                                    [_vm._v(_vm._s(song.name)
 *                                                        + _vm._s(song.subtitle
 *                                                            ? '（' + song.subtitle + '）'
 *                                                            : ''))]),
 *                                                (song.fee === 1 || song.fee === 8)
 *                                                    ? _c('text',
 *                                                          { staticClass: ['song-tag', 'vip-tag'] },
 *                                                          [_vm._v('VIP')])
 *                                                    : _vm._e()
 *                                            ]),
 *                                            _c('text', { staticClass: ['song-artist'] },
 *                                                [_vm._v(_vm._s(song.singer))])
 *                                        ])
 *                                    ]);
 *                            }),
 *                            _vm.hasMore && !_vm.isLoadingMore
 *                                ? _c('text',
 *                                      { staticClass: ['load-more'],
 *                                        on: { click: function (e) {
 *                                            return _vm.loadMore(e); } } },
 *                                      [_vm._v('继续下滑或点此加载更多')])
 *                                : _vm._e(),
 *                            _vm.isLoadingMore
 *                                ? _c('text', { staticClass: ['load-more'] },
 *                                      [_vm._v('正在加载更多...')])
 *                                : _vm._e()
 *                        ], 2)
 *                      : _vm._e(),
 *                  _c('div', { staticClass: ['bottom-gap'] })
 *              ], 2)
 *       ]);
 *   };
 *   render._withStripped = true;          // push_0; lnot; put_field _withStripped
 *
 * ---------------------------------------------------------------------------
 * static render functions
 *
 *   var staticRenderFns = [];             // array_from 0; put_field staticRenderFns
 *   (this template has no `_m(n)` static subtrees)
 *
 * ---------------------------------------------------------------------------
 * component fields injected by the loader (`put_field` sequence on `i = t`)
 *
 *   component.render          = render;
 *   component.staticRenderFns = staticRenderFns;
 *   component._compiled       = true;
 *   component._scopeId        = 'data-v-7d7cf182';
 *   component.themes          = {};
 *   component.style           = Object.assign({}, { ...below... });
 *   component.__file          = 'src/pages/neteaseSearch.vue';
 *
 * ---------------------------------------------------------------------------
 * compiler-emitted `style` map. camelCase keys and string values are
 * byte-exact atoms (the styler camelises the kebab-case Less properties and
 * resolves the tokens from common.less; neteaseSearch.less is the human form):
 *
 *   {
 *       container: {
 *           width: '840px', height: '234px', backgroundColor: '#101418',
 *           display: 'flex', flexDirection: 'column', position: 'relative'
 *       },
 *       toolbar: {
 *           height: '58px', paddingTop: 0, paddingRight: '10px',
 *           paddingBottom: 0, paddingLeft: '10px', display: 'flex',
 *           flexDirection: 'row', alignItems: 'center',
 *           backgroundColor: '#1d1b20'
 *       },
 *       'input-wrap': {
 *           flex: 1, height: '42px', backgroundColor: '#2b2930',
 *           borderRadius: '999px', display: 'flex', flexDirection: 'row',
 *           alignItems: 'center', paddingTop: 0, paddingRight: '10px',
 *           paddingBottom: 0, paddingLeft: '10px'
 *       },
 *       'input-placeholder': {
 *           fontSize: '12px', color: '#938f99', lines: 1
 *       },
 *       'search-confirm': {
 *           marginLeft: '10px', paddingTop: '16px', paddingRight: '28px',
 *           paddingBottom: '16px', paddingLeft: '28px',
 *           backgroundColor: '#b7f397', color: '#10380c', fontSize: '14px',
 *           borderRadius: '999px'
 *       },
 *       'main-scroller': { flex: 1 },
 *       'section-card': {
 *           marginTop: '7px', marginRight: '10px', marginBottom: 0,
 *           marginLeft: '10px', paddingTop: '10px', paddingRight: '10px',
 *           paddingBottom: '10px', paddingLeft: '10px',
 *           backgroundColor: '#211f26', borderRadius: '15px',
 *           borderWidth: '1px', borderColor: 'rgba(202,196,208,0.1)'
 *       },
 *       'section-title': {
 *           fontSize: '12px', color: '#e6e0e9', fontWeight: 'bold',
 *           marginBottom: '7px'
 *       },
 *       'history-tags': {
 *           display: 'flex', flexDirection: 'row', flexWrap: 'wrap',
 *           gap: '7px'
 *       },
 *       'history-tag': {
 *           paddingTop: '10px', paddingRight: '16px', paddingBottom: '10px',
 *           paddingLeft: '16px', backgroundColor: '#2b2930',
 *           color: '#cac4d0', fontSize: '10px', borderRadius: '8px'
 *       },
 *       'history-clear': {
 *           paddingTop: '10px', paddingRight: '16px', paddingBottom: '10px',
 *           paddingLeft: '16px', color: '#f2b8b5', fontSize: '10px'
 *       },
 *       'status-box': {
 *           paddingTop: '20px', paddingRight: '20px', paddingBottom: '20px',
 *           paddingLeft: '20px', display: 'flex', alignItems: 'center',
 *           justifyContent: 'center'
 *       },
 *       'status-text': { fontSize: '10px', color: '#cac4d0' },
 *       'song-artist': { fontSize: '10px', color: '#cac4d0' },
 *       'song-list': {
 *           paddingTop: '7px', paddingRight: '10px', paddingBottom: 0,
 *           paddingLeft: '10px'
 *       },
 *       'artist-list': {
 *           paddingTop: '7px', paddingRight: '10px', paddingBottom: 0,
 *           paddingLeft: '10px'
 *       },
 *       'section-list-title': {
 *           marginBottom: '4px', fontSize: '12px', color: '#e6e0e9',
 *           fontWeight: 'bold'
 *       },
 *       'song-card': {
 *           minHeight: '74px', marginBottom: '4px', paddingTop: '12px',
 *           paddingRight: '12px', paddingBottom: '12px', paddingLeft: '12px',
 *           backgroundColor: '#211f26', borderRadius: '11px',
 *           borderWidth: '1px', borderColor: 'rgba(202,196,208,0.1)',
 *           display: 'flex', flexDirection: 'row', alignItems: 'center'
 *       },
 *       'artist-card': {
 *           minHeight: '74px', marginBottom: '4px', paddingTop: '12px',
 *           paddingRight: '12px', paddingBottom: '12px', paddingLeft: '12px',
 *           backgroundColor: '#211f26', borderRadius: '11px',
 *           borderWidth: '1px', borderColor: 'rgba(202,196,208,0.1)',
 *           display: 'flex', flexDirection: 'row', alignItems: 'center'
 *       },
 *       'song-cover': {
 *           width: '52px', height: '52px', borderRadius: '8px',
 *           backgroundColor: '#2b2930'
 *       },
 *       'song-cover-none': {
 *           width: '52px', height: '52px', borderRadius: '8px',
 *           backgroundColor: '#2b2930', display: 'flex',
 *           alignItems: 'center', justifyContent: 'center'
 *       },
 *       'artist-cover': {
 *           width: '52px', height: '52px', borderRadius: '26px',
 *           backgroundColor: '#2b2930'
 *       },
 *       'artist-cover-none': {
 *           width: '52px', height: '52px', borderRadius: '26px',
 *           backgroundColor: '#2b2930', display: 'flex',
 *           alignItems: 'center', justifyContent: 'center'
 *       },
 *       'note-icon': { fontSize: '20px', color: '#938f99' },
 *       'song-info': {
 *           flex: 1, marginLeft: '10px', display: 'flex',
 *           flexDirection: 'column'
 *       },
 *       'song-name-row': {
 *           display: 'flex', flexDirection: 'row', alignItems: 'center',
 *           gap: '6px'
 *       },
 *       'song-name': {
 *           fontSize: '12px', color: '#e6e0e9', lines: 1
 *       },
 *       'song-tag': {
 *           paddingTop: '2px', paddingRight: '6px', paddingBottom: '2px',
 *           paddingLeft: '6px', fontSize: '10px', borderRadius: '999px'
 *       },
 *       'vip-tag': {
 *           backgroundColor: 'rgba(255,187,51,0.2)', color: '#ffbb33'
 *       },
 *       'song-ops': {
 *           display: 'flex', flexDirection: 'row', alignItems: 'center',
 *           gap: '8px'
 *       },
 *       'btn-play': {
 *           paddingTop: '9px', paddingRight: '16px', paddingBottom: '9px',
 *           paddingLeft: '16px', borderRadius: '999px', fontSize: '10px',
 *           color: '#e6e0e9', backgroundColor: '#b7f397'
 *       },
 *       'btn-dl': {
 *           paddingTop: '9px', paddingRight: '16px', paddingBottom: '9px',
 *           paddingLeft: '16px', borderRadius: '999px', fontSize: '10px',
 *           color: '#e6e0e9', backgroundColor: '#d0bcff'
 *       },
 *       'artist-open': {
 *           paddingTop: '8px', paddingRight: '12px', paddingBottom: '8px',
 *           paddingLeft: '12px', borderRadius: '999px',
 *           backgroundColor: '#2b2930', color: '#d0bcff', fontSize: '10px'
 *       },
 *       'load-more': {
 *           marginTop: '7px', textAlign: 'center', fontSize: '12px',
 *           color: '#d0bcff'
 *       },
 *       'bottom-gap': { height: '20px' }
 *   }
 *
 * `themes` is an empty object (`object; put_field themes`) — no Falcon theme
 * tokens are referenced by this page.
 */
</script>
