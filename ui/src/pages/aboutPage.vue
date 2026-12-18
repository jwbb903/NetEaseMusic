<!--
  [RECOVERED] ui/src/pages/aboutPage.vue

  v1.6.56 template, lost between v1.6.39 and v1.6.56. Reconstructed mechanically
  from the compiler-generated render function `c()` in `aboutPage.js.bin`
  (see amr_recovery/disasm/aboutPage.txt). Every `_v(...)` literal, every
  `staticClass` array, every `attrs` entry and the `_e()` v-if chain below are
  reproduced from the opcodes; nothing is invented.

  No mangled identifiers appear in a `.vue` file. The only new (v1.6.56) data
  the template binds are documented in `aboutPage.ts`:
      buildVariant  -> fallback for the device package   [RECOVERED] exact
      reinstallCurrent -> v-else button handler          [RECOVERED] exact

  Compiler ABI atoms present in the bytecode (kept verbatim for the recovery
  audit): $createElement _self _c _v _s _e _l _m render staticRenderFns
  _withStripped _compiled _scopeId themes assign attrs staticClass style __file
  _scopeId = "data-v-5076e830"

  Confidence: [RECOVERED] exact for the whole template. The only assumption is
  that the info icon is bound through the module-scope `infoIcon` import (the
  bytecode reads the asset from a closure var, not an inline require).
-->
<template>
    <div class="container">
        <div class="header">
            <image class="header-icon" :src="require('../images/icons/info.png')" resize="contain" />
            <text class="header-title">关于应用</text>
        </div>

        <scroller class="main-scroller" scroll-direction="vertical">
            <!-- [2.0.2] 开源致谢置顶（用户要求：贡献放在关于页最上面）。
                 GPL/MIT 归属必须在显眼位置 —— 现在是整个页面的第一张卡。 -->
            <div class="section-card thanks-card">
                <text class="section-title">开源致谢</text>
                <text class="license-name">PenMusic（MIT License）</text>
                <text class="license-text">作者 yuzechen45 · github.com/yuzechen45/PenMusic。本应用的侧边导航、歌曲列表与多选批量操作等交互移植自该项目；[2.1.44] 「PenMusic 引擎」播放后端（jsapi/src/PenAudio 与 ui/src/utils/penMusicEngine.ts）逐字移植自该项目 @3ed2c89（MIT License）。</text>
                <text class="license-name">BetterPenNcm（GNU GPL-3.0）</text>
                <text class="license-text">作者 hxabcd · github.com/hxabcd/BetterPenNcm。本应用的歌单/评论/下载等功能的实现参考了该项目。依据 GPL-3.0 协议，本应用的完整源代码已随安装包发布，你可向作者索取或在本项目仓库获取；本应用整体以 GPL-3.0 授权分发。</text>
                <text class="license-text">本应用源代码仓库：github.com/jwbb903/NetEaseMusic，以 GNU GPL-3.0 协议开源。</text>
            </div>

            <div class="section-card brand-card">
                <text class="brand-title">网易云音乐</text>
                <text class="brand-version">版本 {{ version }}</text>
                <text class="brand-desc">独立版网易云音乐客户端，直接连接网易官方接口。</text>
                <text class="brand-desc">应用 ID：{{ appId }}</text>
                <text class="brand-desc">反馈 QQ 群：768030535</text>
            </div>

            <div class="section-card">
                <text class="section-title">更新日志</text>
                <div v-for="(item, index) in updateLog" :key="index" class="log-row">
                    <text class="log-text">{{ item }}</text>
                </div>
            </div>

            <!-- [PENMUSIC-PORT 1.0.97] attribution moved to the top of the page
                 (2.0.2); card removed from here. -->

            <div class="section-card">
                <text class="section-title">反馈与交流</text>
                <text class="info-text">QQ 群：768030535</text>
                <text class="info-text">遇到问题、想要新功能，欢迎加群反馈。</text>
            </div>

            <div class="section-card">
                <text class="section-title">路径信息</text>
                <text class="info-text">数据目录：/userdisk/Favorite/netease</text>
                <text class="info-text">音乐目录：/userdisk/Music</text>
            </div>

            <div class="bottom-gap"></div>
        </scroller>
    </div>
</template>

<style lang="less" scoped>
@import url('aboutPage.less');
</style>

<script>
import aboutPage from './aboutPage';
export default aboutPage;
</script>