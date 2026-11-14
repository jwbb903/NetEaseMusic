<!--
  [RECOVERED] ui/src/pages/updatePage.vue

  v1.6.56 template, reconstructed mechanically from the compiler-generated
  render function `l()` in `updatePage.js.bin` (see amr_recovery/disasm/updatePage.txt).
  Every class array, text literal, `attrs` entry and the `_e()` v-if/v-else
  chain below come straight from the opcodes.

  Compiler ABI atoms (kept verbatim for the recovery audit):
  $createElement _self _c _v _s _e on click div scroller vertical showScrollbar
  staticClass staticStyle attrs render staticRenderFns _withStripped _compiled
  _scopeId themes assign style __file
  _scopeId = "data-v-31427f08"

  Render structure (opcode-exact):
    div.container
      div.header
        div.header-back on:{click:goBack} > text.header-back-text _v("← 返回")
        text.header-title _v("软件更新")
        text.header-ver _v("v" + _s(currentVersion))
      scroller.body-scroll attrs:{scrollDirection:"vertical",showScrollbar:false}
        div.body-wrap
          checking         -> div.center-block > text.center-text _v("正在检查更新...")
          updateInfo       -> div.update-card (7 children)
          else             -> div.center-block (4 children)
      statusText         -> div.toast-bar > text.toast-text _v(_s(statusText))

  Confidence: [RECOVERED] exact for the whole template. The two `<scroller>`
  nodes correspond to atom `scroller`; their `attrs` are `vertical`/`showScrollbar`.
-->
<template>
    <div class="container">
        <div class="header">
            <div class="header-back" @click="goBack">
                <text class="header-back-text">← 返回</text>
            </div>
            <text class="header-title">软件更新</text>
            <text class="header-ver">v{{ currentVersion }}</text>
        </div>

        <scroller class="body-scroll" scroll-direction="vertical" :show-scrollbar="false">
            <div class="body-wrap">
                <div v-if="checking" class="center-block">
                    <text class="center-text">正在检查更新...</text>
                </div>

                <div v-else-if="updateInfo" class="update-card">
                    <text class="update-title">发现新版本 v{{ updateInfo.version }}</text>
                    <text class="update-label">设备包：{{ updateInfo.device || buildVariant }}</text>
                    <text v-if="sizeText" class="update-label">大小：{{ sizeText }}</text>

                    <div v-if="downloading" class="progress-wrap">
                        <div class="progress-track">
                            <div class="progress-fill" :style="{ width: downloadPercent + '%' }"></div>
                        </div>
                        <text class="progress-text">{{ downloadText }}</text>
                    </div>

                    <div v-if="installed" class="done-block">
                        <text class="done-text">安装命令已执行，设备将自动重启</text>
                        <text v-if="installDetail" class="update-label">{{ installDetail }}</text>
                    </div>

                    <div v-if="!downloading && !installed" class="action-row">
                        <div class="btn-primary" @click="startUpdate">
                            <text class="btn-primary-text">下载并更新</text>
                        </div>
                        <div class="btn-secondary" @click="doCheck">
                            <text class="btn-text">刷新</text>
                        </div>
                    </div>

                    <scroller v-if="updateInfo.notes" class="notes-scroll" scroll-direction="vertical" :show-scrollbar="false">
                        <text class="update-notes">{{ updateInfo.notes }}</text>
                    </scroller>
                </div>

                <div v-else class="center-block">
                    <text class="icon-ok">✓</text>
                    <text class="center-title">已是最新版本</text>
                    <text class="center-text">当前版本 v{{ currentVersion }}</text>

                    <div v-if="downloading" class="progress-wrap">
                        <div class="progress-track">
                            <div class="progress-fill" :style="{ width: downloadPercent + '%' }"></div>
                        </div>
                        <text class="progress-text">{{ downloadText }}</text>
                    </div>

                    <div v-else class="action-row">
                        <div class="btn-primary" @click="reinstallCurrent">
                            <text class="btn-primary-text">下载并重新安装</text>
                        </div>
                        <div class="btn-secondary" @click="doCheck">
                            <text class="btn-text">重新检查</text>
                        </div>
                    </div>
                </div>
            </div>
        </scroller>

        <div v-if="statusText" class="toast-bar">
            <text class="toast-text">{{ statusText }}</text>
        </div>
    </div>
</template>

<style lang="less" scoped>
@import url('updatePage.less');
</style>

<script>
import updatePage from './updatePage';
export default updatePage;
</script>
