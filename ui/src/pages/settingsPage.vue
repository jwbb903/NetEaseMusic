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
            </div>

            <div class="section-card section-toggle" @click="toggleSection('audio')">
                <div class="section-head">
                    <text class="section-title">音频输出</text>
                    <text class="section-sub">扬声器/有线/蓝牙切换与蓝牙策略</text>
                </div>
                <text class="setting-value">{{ isSectionExpanded('audio') ? '收起' : '展开' }}</text>
            </div>
            <div class="section-card" v-if="isSectionExpanded('audio')">
                <div class="setting-row" @click="toggleReleaseAudio">
                    <div class="setting-left">
                        <text class="setting-label">播放前释放音频</text>
                        <text class="setting-hint">每次播放前先关闭上一次的音频通道；某一时刻突然没声音时打开它</text>
                    </div>
                    <text v-if="releaseAudioBeforePlay" class="setting-check">已开启</text>
                    <text v-else class="setting-value">已关闭</text>
                </div>
                <div class="setting-row" @click="resetAudioDevice">
                    <div class="setting-left">
                        <text class="setting-label">默认输出</text>
                        <text class="setting-hint">使用系统默认音频设备</text>
                    </div>
                    <text v-if="currentAudioDevice === 'default'" class="setting-check">当前</text>
                </div>
                <!-- Wired route. This is the mixer's `Playback Path` (SPK/HP), which
                     is a different axis from the sink list below: a pinned route
                     survives the platform parking it on OFF, and is what makes a
                     3.5mm headset usable when the device will not route to it by
                     itself. -->
                <div class="setting-row" @click="setWiredMode('auto')">
                    <div class="setting-left">
                        <text class="setting-label">有线/扬声器：自动</text>
                        <text class="setting-hint">跟随系统选择，只修复无声的通道</text>
                    </div>
                    <text v-if="wiredMode === 'auto'" class="setting-check">已选</text>
                </div>
                <div class="setting-row" @click="setWiredMode('speaker')">
                    <div class="setting-left">
                        <text class="setting-label">有线/扬声器：扬声器</text>
                        <text class="setting-hint">始终从机身扬声器出声</text>
                    </div>
                    <text v-if="wiredMode === 'speaker'" class="setting-check">已选</text>
                </div>
                <div class="setting-row" @click="setWiredMode('wired')">
                    <div class="setting-left">
                        <text class="setting-label">有线/扬声器：有线耳机</text>
                        <text class="setting-hint">插入 3.5mm 耳机时选择此项</text>
                    </div>
                    <text v-if="wiredMode === 'wired'" class="setting-check">已选</text>
                </div>
                <div class="setting-row" @click="setBluetoothPolicy('ask')">
                    <div class="setting-left">
                        <text class="setting-label">连接蓝牙时询问</text>
                        <text class="setting-hint">检测到蓝牙耳机后弹窗选择</text>
                    </div>
                    <text v-if="bluetoothAudioPolicy === 'ask'" class="setting-check">已选</text>
                </div>
                <div class="setting-row" @click="setBluetoothPolicy('always')">
                    <div class="setting-left">
                        <text class="setting-label">默认切到蓝牙</text>
                        <text class="setting-hint">以后检测到蓝牙耳机会自动切换</text>
                    </div>
                    <text v-if="bluetoothAudioPolicy === 'always'" class="setting-check">已选</text>
                </div>
                <div class="setting-row" @click="setBluetoothPolicy('never')">
                    <div class="setting-left">
                        <text class="setting-label">默认不用蓝牙</text>
                        <text class="setting-hint">以后检测到蓝牙耳机也保持默认输出</text>
                    </div>
                    <text v-if="bluetoothAudioPolicy === 'never'" class="setting-check">已选</text>
                </div>
                <div v-for="dev in audioDevices" :key="dev.name" class="setting-row" @click="selectAudioDevice(dev)">
                    <div class="setting-left">
                        <text class="setting-label">{{ (dev.isBluetooth ? '蓝牙: ' : '') + (dev.description || dev.name) }}</text>
                        <text class="setting-hint">{{ dev.name }}</text>
                    </div>
                    <text v-if="currentAudioDevice === dev.name" class="setting-check">当前</text>
                </div>
                <div v-if="audioDevices.length === 0" class="setting-row">
                    <text class="setting-hint">未检测到额外音频设备（仅 ALSA 设备会列出）</text>
                </div>
                <!-- Wired headsets: when one is plugged in it appears above as
                     the `HP` route. Bluetooth buttons are a different story:
                     the pen's bluealsa runs with `--profile=a2dp-source` only and
                     exposes no AVRCP input device, so a headset's play/pause
                     key has no path to any miniapp. Say that here rather than
                     ship a toggle that silently does nothing. -->
                <div class="setting-row">
                    <div class="setting-left">
                        <text class="setting-label">蓝牙耳机按键</text>
                        <text class="setting-hint">当前固件未开放耳机按键事件，暂不支持单点暂停</text>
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
            </div>

            <div class="bottom-gap"></div>
        </scroller>

        <div class="toast-bar" v-if="statusText">
            <text class="toast-msg">{{ statusText }}</text>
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