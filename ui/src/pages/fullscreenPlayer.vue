<!--
  [RECOVERED] ui/src/pages/fullscreenPlayer.vue  —  PulseBox v1.6.56

  The `<template>` below is reconstructed from the compiler-generated render
  function `x` in `amr_recovery/disasm/fullscreenPlayer.txt` (<eval> constant
  pool index 33).  The `<script>` wiring matches the surviving v1.6.39 file.

  Confidence: HIGH for structure and every class/event/attribute name (they are
  byte-exact atoms).  MEDIUM for the grouping of `v-if` / `v-else` branches —
  the render function's nested `_c(...)`/`_l(...)` shape fixes the children, but
  the original source may have used `<template>` wrappers differently.

  Mangled -> chosen names (compiler-generated identifiers appearing in this
  file; the hand-written ones are documented in fullscreenPlayer.ts):

    mangled                    chosen / reproduced as
    -------------------------  ------------------------------------------
    S.render                   the <template> below
    S.staticRenderFns          (empty array)
    S._withStripped            true
    S._compiled                true
    S._scopeId / data-v-71970500  scoped-style id
    S.themes                   {}         (falcon-vue-loader)
    S.style                    Object.assign({}, styles)  (see .less)
    S.__file                   'src/pages/fullscreenPlayer.vue'
    $createElement / _self / _c  render helpers
    _v / _s / _e / _l          render helpers
    staticClass / attrs / key  compiled from class / resize+src / :key

  Render-function constants (byte-exact) used by the template:
    * click          -> @click
    * touchstart     -> @touchstart   (left-panel-shell)
    * touchmove      -> @touchmove
    * touchend       -> @touchend
    * touchcancel    -> @touchcancel  (bound to the same handler as touchend)
    * resize="cover" / resize="contain"
    * key            -> :key
    * staticClass    -> class
    * attrs          -> :src / resize

  Asset URLs emitted by the bundler for the inline `require()` calls below
  (the PNGs survive under ui/src/images/icons/, so the build re-links them):
    images/7a19278131c45763b5f98093339ceecd.png  = pause_circle.png
    images/df5448bd1b9ea079b5547df557cef844.png  = skip_next.png
    images/9e4be19eb4f35e9a1aa70309136d0034.png  = queue_music.png
    images/d1f25e2612ef7d1723e07a68ee58b87f.png  = menu.png
    images/db2203d137fe10d3c0604d2e14cf9129.png  = repeat_one.png
    images/d503e28668f11be682464e44ad037f32.png  = shuffle.png
    images/81c9a8a7e9ce60801052ae4c3ba6d1e1.png  = repeat.png

  skip_previous.png / play.png / thumb_up.png are the three icons the bundler
  hoisted into shared asset modules (`skip_previous-3902fb51.js`,
  `play-70f43951.js`, `thumb_up-0abee218.js`); the render function reaches them
  through module bindings, not through literals, so their hashed URLs live in
  those modules and are not repeated here.
-->
<template>
    <div class="player-fullscreen-page">
        <div class="fullscreen-top-mask" @click="closeFullscreen"></div>
        <div class="ultra-shell">
            <section class="left-panel">
                <div
                    class="left-panel-shell"
                    @touchstart="onPlaybackTouchStart"
                    @touchmove="onPlaybackTouchMove"
                    @touchend="onPlaybackTouchEnd"
                    @touchcancel="onPlaybackTouchEnd"
                >
                    <image
                        v-if="playerState.currentTrackCover"
                        :class="playerState.isPlaying ? 'left-panel-cover cover-playing' : 'left-panel-cover'"
                        :src="playerState.currentTrackCover"
                        resize="cover"
                    />
                    <div class="left-panel-overlay"></div>
                    <div class="left-panel-contrast-mask"></div>
                    <div class="left-panel-content">
                        <text class="song-title">{{ playerState.currentTrackName }}{{ playerState.currentTrackAlias ? '（' + playerState.currentTrackAlias + '）' : '' }}</text>
                        <text class="artist-name">{{ playerState.currentTrackArtist }}</text>
                        <text class="error-text" v-if="playerState.error || favoriteStatus">{{ playerState.error || favoriteStatus }}</text>

                        <div class="progress-container">
                            <text class="time-text">{{ formatPlaybackTime(playerState.currentTime) }}</text>
                            <div class="track-bar">
                                <div class="track-fill" :style="{ width: playerState.progressPercent + '%' }"></div>
                            </div>
                            <text class="time-text">{{ formatPlaybackTime(playerState.duration) }}</text>
                        </div>

                        <nav class="action-buttons">
                            <div class="icon-btn" @click="playPreviousTrack">
                                <image class="control-icon" :src="require('../images/icons/skip_previous.png')" resize="contain" />
                            </div>
                            <div class="icon-btn icon-btn-main" v-if="playerState.isPlaying" @click="pausePlayback">
                                <image class="control-icon control-icon-main" :src="require('../images/icons/pause_circle.png')" resize="contain" />
                            </div>
                            <div class="icon-btn icon-btn-main" v-else @click="resumePlayback">
                                <image class="control-icon control-icon-main" :src="require('../images/icons/play.png')" resize="contain" />
                            </div>
                            <div class="icon-btn" @click="playNextTrack">
                                <image class="control-icon" :src="require('../images/icons/skip_next.png')" resize="contain" />
                            </div>
                        </nav>

                        <div class="mode-actions">
                            <div :class="currentSongLiked ? 'mode-inline mode-inline-active' : 'mode-inline'" v-if="getCurrentNeteaseSongId()" @click="toggleFavorite">
                                <image class="control-icon control-icon-small" :src="require('../images/icons/thumb_up.png')" resize="contain" />
                            </div>
                            <div class="mode-inline" @click="toggleViewMode">
                                <image class="control-icon control-icon-small" :src="viewMode === 'playlist' ? require('../images/icons/queue_music.png') : require('../images/icons/menu.png')" resize="contain" />
                            </div>
                            <div class="mode-inline" v-if="getCurrentNeteaseSongId()" @click="openCurrentSongDetail">
                                <image class="control-icon control-icon-small" :src="require('../images/icons/info.png')" resize="contain" />
                            </div>
                            <div class="mode-inline" @click="cyclePlayMode">
                                <image v-if="playerState.playMode === 'single'" class="control-icon control-icon-small" :src="require('../images/icons/repeat_one.png')" resize="contain" />
                                <image v-else-if="playerState.playMode === 'shuffle'" class="control-icon control-icon-small" :src="require('../images/icons/shuffle.png')" resize="contain" />
                                <image v-else class="control-icon control-icon-small" :src="require('../images/icons/repeat.png')" resize="contain" />
                            </div>
                            <div :class="sleepTimerMinutes ? 'sleep-timer-btn sleep-timer-btn-active' : 'sleep-timer-btn'" @click="cycleSleepTimer">
                                <text class="sleep-timer-text">{{ sleepTimerLabel() }}</text>
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            <section class="right-panel">
                <div class="right-panel-shell">
                    <div class="right-panel-overlay"></div>
                    <div v-if="viewMode === 'playlist'" class="playlist-container">
                        <text class="playlist-title">播放列表 ({{ playerState.playlist.length }})</text>
                        <scroller class="playlist-scroll">
                            <div v-for="(track, index) in playerState.playlist" :key="trackKey(track, index)" class="playlist-item" @click="playPlaylistItem(index)">
                                <text :class="index === playerState.playlistIndex ? 'playlist-item-name playlist-item-name-active' : 'playlist-item-name'">{{ track.name }}{{ track.alias ? '（' + track.alias + '）' : '' }}</text>
                                <text class="playlist-item-artist">{{ track.artist }}</text>
                                <text class="playlist-item-remove" @click.stop="removePlaylistItem(index)">移除</text>
                            </div>
                        </scroller>
                    </div>
                    <div v-else class="lyrics-center-shell"
                        @touchstart="onLyricTouchStart"
                        @touchmove="onLyricTouchMove"
                        @touchend="onLyricTouchEnd"
                        @touchcancel="onLyricTouchEnd">
                        <!-- Empty states. Without these the panel was a blank black
                             rectangle whenever a track had no lyrics, or nothing
                             was playing at all (e.g. right after a cold start). -->
                        <text class="lyric-empty" v-if="!playerState.currentTrackName">还没有在播的歌曲</text>
                        <text class="lyric-empty" v-else-if="!playerState.lyricLines.length">暂无歌词</text>
                        <div class="lyrics-wrapper" :style="{ transform: 'translateY(' + lyricTranslate() + 'px)' }">
                            <div
                                v-for="line in playerState.lyricLines"
                                :key="line.absIndex"
                                :class="(line.motionClass || 'lyric-item') + (lyricAlignLeft ? ' ly-item-left' : '') + (lyricWordLift && line.active ? ' lyric-item-lift' : '')"
                                :style="{ height: lyricRowHeight(line) + 'px' }"
                                @click="seekToLyric(line)"
                            >
                                <template v-if="line.lyricMode === 'word' && line.wordTimings && line.wordTimings.length">
                                    <div
                                        :class="(line.lineClass || (line.active ? 'lyric-line lyric-line-active' : 'lyric-line')) + ' lyric-word-line' + (lyricAlignLeft ? ' ly-line-left ly-word-left' : '')"
                                        :style="{ fontSize: line.fontSize + 'px', lineHeight: line.lineHeight + 'px' }"
                                    >
                                        <view v-for="(group, groupIndex) in line.wordTimings" :key="groupIndex" class="lyric-word-group">
                                            <text v-for="(word, wordIndex) in group.chars" :key="wordIndex" :class="getWordClass(word, playerState.currentTime)" :style="getWordStyle(word, playerState.currentTime)">{{ word.text }}</text>
                                        </view>
                                    </div>
                                </template>
                                <template v-else>
                                    <text
                                        v-for="(segment, segmentIndex) in line.displayLines"
                                        :key="segmentIndex"
                                        :class="(line.lineClass || (line.active ? 'lyric-line lyric-line-active' : 'lyric-line')) + (lyricAlignLeft ? ' ly-line-left' : '')"
                                        :style="{ fontSize: line.fontSize + 'px', lineHeight: line.lineHeight + 'px' }"
                                    >{{ segment }}</text>
                                </template>
                                <text :class="(line.translationClass || 'lyric-translation') + (lyricAlignLeft ? ' ly-line-left' : '')" v-if="line.translation">{{ line.translation }}</text>
                            </div>
                        </div>
                    </div>
                </div>
            </section>
        </div>
    </div>
</template>

<style lang="less" scoped>
@import url('fullscreenPlayer.less');
</style>

<script>
import fullscreenPlayer from './fullscreenPlayer';
export default fullscreenPlayer;
</script>

<!--
  ============================================================================
  [RECOVERED] COMPILED SFC SCAFFOLDING (bytecode <eval>, fields written on `S`)
  ============================================================================
  The falcon-vue-loader wraps the default export of ./fullscreenPlayer and the
  compiled <template> before the module is emitted.  The bytecode records the
  following assignments verbatim; they are compiler output, not hand-written
  source, and are reproduced here so the atom table stays fully accounted for:

      S._withStripped   = true;                       // push_0; lnot
      S.render          = x;                          // the reconstructed template
      S.staticRenderFns = [];
      S._compiled       = true;                       // push_0; lnot
      S._scopeId        = 'data-v-71970500';
      S.themes          = {};
      S.style           = Object.assign({}, styles);  // see fullscreenPlayer.less
      S.__file          = 'src/pages/fullscreenPlayer.vue';

  The render function `x` (2090 bytes, 37-slot stack) is built from:
      $createElement    (this.$createElement)
      _self, _c        (this._self._c || this.$createElement)
      _v, _s, _e, _l   (createTextVNode / toString / createEmptyVNode / renderList)
      staticClass      (class="...")
      attrs            (resize / src)
      key, on, class, style
      div, section, nav, scroller, text, image
  and the handlers click / touchstart / touchmove / touchend / touchcancel.
-->
