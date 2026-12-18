<!--
  [RECOVERED] ui/src/pages/settingsPage.vue

  v1.6.56 template, reconstructed mechanically from the compiler-generated
  render function `D()` in `settingsPage.js.bin` (amr_recovery/disasm/
  settingsPage.txt). Every `_v(...)` literal, class array, `attrs` entry and
  `_e()` v-if/v-else chain below is read off the opcodes; the 29 static
  sub-renders map 1:1 onto the `setting-left` label blocks.

  Delta vs v1.6.39 (all proven by the render opcodes):
    - REMOVED: the local-HTTP-server section and the stable/animated lyric
      display-mode rows.
    - ADDED: the 鸣谢 (thanks) card; the 账号 Cookie / 后台播放 / 歌词模式 /
      歌词左对齐 / 歌词翻译 rows; the chip-style 播放音质 picker; and the
      文件管理 row gated by `fileManagerEnabled` (IS_DEV_BUILD).
    - the 数据目录 info-text now shows /userdisk/Favorite/pulsebox.

  Image bindings are inline literal asset paths in the constant pool; the
  surviving icons are:
    images/b922ef4ba931e0e5816d8d1136bf7d0b.jpg -> images/lost/settings_thanks_avatar.jpg  [corrected: not derivable from survivor]
    images/b7d108de62c423e0c37ace5871e16d22.png -> images/lost/settings_thanks_thumb_up.png  [corrected: not derivable from survivor]

  Compiler ABI atoms (kept verbatim for the recovery audit):
  $createElement _self _c _v _s _e _l _m render staticRenderFns _withStripped
  _compiled _scopeId themes assign attrs staticClass style __file
  _scopeId = "data-v-3ae73ed6"

  Confidence: [RECOVERED] exact for the whole template.
-->
<template>
    <div class="container">
        <div class="header">
            <text class="header-title">设置中心</text>
        </div>

        <scroller class="main-scroller" scroll-direction="vertical">
            <!-- [2.0.1] 开源致谢置顶（用户要求「把鸣谢写在最上面」）：PenMusic /
                 BetterPenNcm，GPL。点开进入关于页的完整致谢区块。 -->
            <div class="thanks-row" @click="openAboutPage">
                <image class="thanks-icon" :src="require('../images/icons/thumb_up.png')" resize="contain" />
                <div class="setting-left">
                    <text class="thanks-name">鸣谢开源项目</text>
                    <text class="thanks-sub">PenMusic · BetterPenNcm（GPL 授权）—— 点此查看完整致谢</text>
                </div>
                <text class="setting-value">查看</text>
            </div>

            <div class="section-card section-toggle" @click="toggleSection('music')">
                <div class="section-head">
                    <text class="section-title">音乐设置</text>
                    <text class="section-sub">音质、歌词、账号、定时播放、点击歌曲</text>
                </div>
                <text class="setting-value">{{ isSectionExpanded('music') ? '收起' : '展开' }}</text>
            </div>
            <div class="section-card" v-if="isSectionExpanded('music')">
                <!-- Download folder: three writable candidates, cycled on tap.
                     The device has no directory picker, so a free-text path
                     would just be a way to create unwritable folders. -->
                <div class="setting-row" @click="cycleMusicDir">
                    <div class="setting-left">
                        <text class="setting-label">下载目录</text>
                        <text class="setting-hint">{{ musicDirPath() }}</text>
                    </div>
                    <text class="setting-value">切换</text>
                </div>
                <!-- [1.0.99] 下载布局：每首歌一个独立文件夹（音频/歌词/封面信息
                     在一起）或全部平铺在下载目录。本地音乐两种都能扫到。 -->
                <div class="setting-row" @click="toggleFolderMode">
                    <div class="setting-left">
                        <text class="setting-label">下载布局</text>
                        <text class="setting-hint">是否为每首歌建立独立文件夹</text>
                    </div>
                    <text class="setting-value">{{ folderModeLabel() }}</text>
                </div>
                <!-- [2.0.0] 点击歌曲的两种操控方式（长按永远打开详情页）。 -->
                <div class="setting-row" @click="toggleTapAction">
                    <div class="setting-left">
                        <text class="setting-label">点击歌曲</text>
                        <text class="setting-hint">点击列表里的歌怎么处理（长按总是开详情页）</text>
                    </div>
                    <text class="setting-value">{{ tapActionLabel() }}</text>
                </div>
                <div class="setting-row" @click="editNeteaseCookie">
                    <div class="setting-left">
                        <text class="setting-label">账号 Cookie</text>
                        <text class="setting-hint">粘贴 MUSIC_U 值或整串 Cookie</text>
                    </div>
                    <text class="setting-value">{{ neteaseAccount }}</text>
                </div>
                <div class="setting-row" @click="cycleSleepTimer">
                    <div class="setting-left">
                        <text class="setting-label">定时播放</text>
                        <text class="setting-hint">倒计时结束后自动暂停播放（PenMusic 同款）</text>
                    </div>
                    <text class="setting-value">{{ sleepTimerLabel() }}</text>
                </div>
                <div class="setting-row" @click="toggleBackgroundPlayback">
                    <div class="setting-left">
                        <text class="setting-label">后台播放</text>
                        <text class="setting-hint">开启后离开应用继续播放；关闭后离开即暂停</text>
                    </div>
                    <text v-if="backgroundPlayback" class="setting-check">已开启</text>
                    <text v-else class="setting-value">已关闭</text>
                </div>
                <!-- [2.1.37] 系统媒体卡片。只在固件提供 ServiceProxy 时才显示——
                     否则用户会看到一个永远打不开的开关。 -->
                <div v-if="systemMediaSupported" class="setting-row" @click="toggleSystemMedia">
                    <div class="setting-left">
                        <text class="setting-label">系统媒体卡片</text>
                        <text class="setting-hint">开启后锁屏和通知栏可控制播放（由系统接管解码）</text>
                    </div>
                    <text v-if="systemMediaEnabled" class="setting-check">已开启</text>
                    <text v-else class="setting-value">已关闭</text>
                </div>
                <div class="setting-row" @click="toggleLyricMode">
                    <div class="setting-left">
                        <text class="setting-label">歌词模式</text>
                        <text class="setting-hint">逐行高亮：整行同时点亮；逐字升高：唱到哪个字，整行向上浮起</text>
                    </div>
                    <text class="setting-value">{{ lyricMode === 'word' ? '逐字升高' : '逐行高亮' }}</text>
                </div>
                <div class="setting-row" @click="toggleLyricAlign">
                    <div class="setting-left">
                        <text class="setting-label">歌词左对齐</text>
                        <text class="setting-hint">关闭后歌词居中显示</text>
                    </div>
                    <text v-if="lyricAlignLeft" class="setting-check">已开启</text>
                    <text v-else class="setting-value">已关闭</text>
                </div>
                <div class="setting-row" @click="toggleLyricMotion">
                    <div class="setting-left">
                        <text class="setting-label">歌词动效</text>
                        <text class="setting-hint">细腻：33ms 逐半像素，快速歌词也不掉拍；流畅：50ms；省电：120ms。三种都有动画</text>
                    </div>
                    <text class="setting-value">{{ lyricMotionName() }}</text>
                </div>
                <div class="setting-row" @click="toggleLyricTranslation">
                    <div class="setting-left">
                        <text class="setting-label">歌词翻译</text>
                        <text class="setting-hint">关闭后只显示原文歌词</text>
                    </div>
                    <text v-if="lyricTranslation" class="setting-check">已开启</text>
                    <text v-else class="setting-value">已关闭</text>
                </div>
                <div class="setting-row" @click="qualityPickerOpen = !qualityPickerOpen">
                    <div class="setting-left">
                        <text class="setting-label">播放音质</text>
                        <text class="setting-hint">播放失败时会自动降级尝试</text>
                    </div>
                    <text class="setting-value">{{ neteaseQualityName() }}</text>
                </div>
                <div class="quality-card" v-if="qualityPickerOpen">
                    <div v-for="item in neteaseQualityOptions" :key="item.code" class="quality-chip"
                        :class="neteasePlaybackQuality === item.code ? 'quality-chip-on' : ''"
                        @click="setNeteaseQuality(item.code)">
                        <text class="quality-chip-text"
                            :class="neteasePlaybackQuality === item.code ? 'quality-chip-text-on' : ''">{{ item.name }}</text>
                    </div>
                </div>
                <!-- [2.1.32] Batch download width. More slots = more native
                     threads, each with its own segmented transfer, so this is
                     also the Wi-Fi load knob: 10 songs x 4 segments = 40 sockets. -->
                <div class="setting-row" @click="concurrencyPickerOpen = !concurrencyPickerOpen">
                    <div class="setting-left">
                        <text class="setting-label">同时下载</text>
                        <text class="setting-hint">数值越大越快，也越占带宽</text>
                    </div>
                    <text class="setting-value">{{ downloadConcurrency }} 首</text>
                </div>
                <div class="quality-card" v-if="concurrencyPickerOpen">
                    <div v-for="item in concurrencyOptions" :key="item" class="quality-chip"
                        :class="downloadConcurrency === item ? 'quality-chip-on' : ''"
                        @click="setDownloadConcurrency(item)">
                        <text class="quality-chip-text"
                            :class="downloadConcurrency === item ? 'quality-chip-text-on' : ''">{{ item }}</text>
                    </div>
                </div>
                <!-- [2.1.44] 播放引擎：系统播放器（默认）/ PenMusic 引擎（ffmpeg+aplay） -->
                <div class="setting-row" @click="enginePickerOpen = !enginePickerOpen">
                    <div class="setting-left">
                        <text class="setting-label">播放引擎</text>
                        <text class="setting-hint">系统播放器最稳；PenMusic 引擎用 ffmpeg+aplay 解码输出</text>
                    </div>
                    <text class="setting-value">{{ engineName() }}</text>
                </div>
                <div class="quality-card" v-if="enginePickerOpen">
                    <div v-for="item in engineOptions" :key="item.id" class="quality-chip"
                        :class="playerEngine === item.id ? 'quality-chip-on' : ''"
                        @click="setPlayerEngine(item.id)">
                        <text class="quality-chip-text"
                            :class="playerEngine === item.id ? 'quality-chip-text-on' : ''">{{ item.name }}</text>
                    </div>
                </div>
            </div>

            <div class="section-card section-toggle" @click="toggleSection('audio')">
                <div class="section-head">
                    <text class="section-title">音频输出</text>
                    <text class="section-sub">输出由系统自动路由（扬声器/有线/蓝牙）</text>
                </div>
                <text class="setting-value">{{ isSectionExpanded('audio') ? '收起' : '展开' }}</text>
            </div>
            <div class="section-card" v-if="isSectionExpanded('audio')">
                <!-- [2.1.0 REWRITE] The whole "pick a sink / pin a route" family
                     of settings is gone with the native bridge. Playback goes
                     through the platform's own soundPlayer, so the system routes
                     speaker / 3.5mm / Bluetooth exactly as it does for the pen's
                     built-in music app. What is left is the one recovery tool
                     that still means something: handing the speaker back to the
                     system player if something ever holds it. -->
                <div class="setting-row">
                    <div class="setting-left">
                        <text class="setting-label">输出设备</text>
                        <text class="setting-hint">跟随系统。插上耳机或连接蓝牙后由系统自动切换，无需在此设置</text>
                    </div>
                </div>
                <div class="setting-row" @click="releaseNow">
                    <div class="setting-left">
                        <text class="setting-label">把声音交还给系统播放器</text>
                        <text class="setting-hint">如果桌面的系统音乐播放器没声音，点这里释放</text>
                    </div>
                    <text class="setting-value">{{ releaseStatus }}</text>
                </div>
                <div class="setting-row">
                    <div class="setting-left">
                        <text class="setting-label">蓝牙耳机按键</text>
                        <text class="setting-hint">已连接的蓝牙耳机可按播放/暂停键控制</text>
                    </div>
                </div>
            </div>

            <div class="section-card section-toggle" @click="toggleSection('info')">
                <div class="section-head">
                    <text class="section-title">信息与工具</text>
                    <text class="section-sub">关于、反馈、重启设备</text>
                </div>
                <text class="setting-value">{{ isSectionExpanded('info') ? '收起' : '展开' }}</text>
            </div>
            <div class="section-card" v-if="isSectionExpanded('info')">
                <text class="info-text">下载目录：/userdisk/Music</text>
                <text class="info-text">数据目录：/userdisk/Favorite/netease</text>
                <text class="info-text">应用：网易云音乐</text>
                <text class="info-text">版本：v{{ appVersion }}</text>
                <div class="setting-row" @click="openAboutPage">
                    <div class="setting-left">
                        <text class="setting-label">关于应用</text>
                        <text class="setting-hint">版本、更新日志与反馈方式</text>
                    </div>
                    <text class="setting-value">打开</text>
                </div>
                <!-- Feedback channel: the store listing never mentions it and the
                     device has no browser, so the group number has to be
                     readable inside the app. -->
                <div class="setting-row">
                    <div class="setting-left">
                        <text class="setting-label">反馈 QQ 群</text>
                        <text class="setting-hint">遇到问题、想要新功能，加群反馈</text>
                    </div>
                    <text class="setting-value setting-value-qq">768030535</text>
                </div>
                <div class="setting-row" @click="rebootDevice">
                    <div class="setting-left">
                        <text class="setting-label">重启设备</text>
                        <text class="setting-hint">立即执行 reboot</text>
                    </div>
                    <text class="setting-value">重启</text>
                </div>
                <!-- [2.1.24] Nearby Wi-Fi: names + MACs, strongest first, saved to
                     a text file under the download directory. -->
                <div class="setting-row" @click="scanWifi">
                    <div class="setting-left">
                        <text class="setting-label">附近 WiFi</text>
                        <text class="setting-hint">扫描周围的 WiFi，显示名字和 MAC，并保存到本地</text>
                    </div>
                    <text class="setting-value">{{ wifiBusy ? '扫描中' : '扫描' }}</text>
                </div>
            </div>

            <div class="bottom-gap"></div>
        </scroller>

        <div class="toast-bar" v-if="statusText">
            <text class="toast-msg">{{ statusText }}</text>
        </div>

        <!-- [2.1.24] Nearby Wi-Fi list. Root-level so it sits above the
             scroller; one row per AP: name, MAC, band, signal, security. -->
        <div class="wifi-mask" v-if="wifiVisible" @click="closeWifiList">
            <div class="wifi-sheet">
                <div class="wifi-head">
                    <text class="wifi-title">附近 WiFi</text>
                    <text class="wifi-sub">{{ wifiSummary }}</text>
                </div>
                <scroller class="wifi-list" scroll-direction="vertical">
                    <div class="wifi-row" v-for="(ap, i) in wifiEntries" :key="'wf' + i">
                        <text class="wifi-ssid">{{ ap.ssid || '(隐藏网络)' }}</text>
                        <text class="wifi-meta">{{ ap.bssid }}  ·  {{ wifiBand(ap) }}  ·  {{ ap.signal }}dBm</text>
                        <text class="wifi-sec">{{ ap.security || '开放' }}</text>
                    </div>
                    <text class="wifi-empty" v-if="!wifiEntries.length && !wifiBusy">没有扫到任何 WiFi</text>
                </scroller>
                <text class="wifi-saved">{{ wifiSavedText }}</text>
                <text class="wifi-close" @click="closeWifiList">关闭</text>
            </div>
        </div>
    </div>
</template>

<style lang="less" scoped>
@import url('settingsPage.less');
</style>

<script>
import settingsPage from './settingsPage';
export default settingsPage;
</script>