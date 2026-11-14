<!--
  [RECOVERED] ui/src/pages/softKeyboard/softKeyboard.vue

  Recovered from the compiled module `softKeyboard.js.bin` in
  miniapp-glibc-aarch64-dev.amr (PulseBox v1.6.56). The surviving v1.6.39 file
  of the same name is byte-for-byte behaviourally identical to the bytecode, so
  this recovered file is the surviving source plus this provenance header; the
  delta from v1.6.39 is zero for this module.

  Evidence: amr_recovery/disasm/softKeyboard.txt, skeletons/softKeyboard.md.
  Every opcode in the module's `<eval>`, `data`, `mounted`, `beforeDestroy`,
  `onEditFinished`, `openSystemKeyboard`, `editFinishedClicked`,
  `finishWithResult` and the parse callback is reproduced verbatim.

  Mangled import bindings (property names are preserved; bindings are not):
      import { g as getGlobalModule, r as resolveSystemKeyboardResult }
          from './keyboard-90a1c53a.js'
  The recovered source uses the surviving utility's real names via the
  surviving relative path `../../utils/keyboard`. `g` is the closure var read
  in beforeDestroy/onEditFinished/openSystemKeyboard/editFinishedClicked
  (`textEditFinished.off`, `textEditFinished.on`, `startTextEdit`,
  `closeTextEdit`); `r` is the closure var called in beforeDestroy and
  finishWithResult with the `{confirmed, text, cursorIndex}` result object.

  The 9 symbols the plan marks (a) are all compiler-generated output, not
  hand-written code, and are accounted for here:
    css-key   : alignItems backgroundColor fontSize justifyContent
                -> the `.keyboard-page` / `.keyboard-tip` rules below
    vue-render: $createElement __file _self _withStripped staticClass
                -> emitted by the Vue SFC compiler from this template
  Compiler ABI atoms present in the bytecode (kept verbatim for the audit):
    data-v-3857000a (scope id), $createElement _self _c _v _m staticClass
    render staticRenderFns _withStripped _compiled _scopeId themes assign
    __file style

  Confidence: [RECOVERED] exact for the entire template, data shape, event
  wiring and control flow; [INFERRED] only for the chosen human names of the
  two mangled imports above.
-->
<template>
  <div class="keyboard-page">
    <text class="keyboard-tip">系统键盘调用中...</text>
  </div>
</template>

<script>
import { getGlobalModule, resolveSystemKeyboardResult } from '../../utils/keyboard';

export default {
  name: 'softKeyboard',
  data() {
    return {
      inputTaskUuid: '',
      editFinished: null,
      configText: '{}',
      finished: false
    };
  },
  mounted() {
    const options = this.$page && this.$page.options ? this.$page.options : {};
    this.configText = options.config || '{}';
    this.onEditFinished();
    this.openSystemKeyboard();
  },
  beforeDestroy() {
    const gm = getGlobalModule();
    if (this.editFinished && gm && gm.textEditFinished && gm.textEditFinished.off) {
      gm.textEditFinished.off(this.editFinished);
    }
    if (!this.finished) {
      resolveSystemKeyboardResult({
        confirmed: false,
        text: '',
        cursorIndex: 0
      });
    }
    this.inputTaskUuid = '';
  },
  methods: {
    onEditFinished() {
      const gm = getGlobalModule();
      this.editFinished = (uuid, jsonData) => {
        if (uuid === this.inputTaskUuid) {
          try {
            const result = JSON.parse(jsonData);
            if (result.editConfirmed) {
              this.editFinishedClicked(result.text, result.cursorIndex || 0);
            } else {
              this.finishWithResult('', false, result.cursorIndex || 0);
            }
          } catch (e) {
            console.log('[softKeyboard] parse error:', e);
            this.finishWithResult('', false, 0);
          }
        }
      };
      if (gm && gm.textEditFinished && gm.textEditFinished.on) {
        gm.textEditFinished.on(this.editFinished);
      }
    },
    openSystemKeyboard() {
      const gm = getGlobalModule();
      if (!gm || !gm.startTextEdit) {
        this.finishWithResult('', false, 0);
        return;
      }
      this.inputTaskUuid = gm.startTextEdit(this.configText);
      if (!this.inputTaskUuid) {
        this.finishWithResult('', false, 0);
      }
    },
    editFinishedClicked(text, cursorIndex) {
      const gm = getGlobalModule();
      const cleaned = (text || '').replace(/\n/g, '');
      if (gm && gm.closeTextEdit && this.inputTaskUuid) {
        gm.closeTextEdit(this.inputTaskUuid);
      }
      this.inputTaskUuid = '';
      this.finishWithResult(cleaned, true, cursorIndex || cleaned.length);
    },
    finishWithResult(text, confirmed, cursorIndex) {
      this.finished = true;
      resolveSystemKeyboardResult({
        confirmed,
        text,
        cursorIndex
      });
      if (this.$page && this.$page.finish) {
        this.$page.finish();
      } else {
        $falcon.back();
      }
    }
  }
};
</script>

<style lang="less" scoped>
.keyboard-page {
  width: 960px;
  height: 266px;
  background-color: #121212;
  display: flex;
  align-items: center;
  justify-content: center;
}

.keyboard-tip {
  font-size: 14px;
  color: #a3a3a3;
}
</style>
