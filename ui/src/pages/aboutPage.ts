/**
 * [RECOVERED] ui/src/pages/aboutPage.ts
 *
 * v1.6.56 source, lost between v1.6.39 and v1.6.56. Reconstructed by applying
 * the delta found in the shipped bytecode `aboutPage.js.bin` inside
 * `miniapp-glibc-aarch64-dev.amr` (QuickJS 2020-07-05, bytecode version 1).
 *
 * Evidence: amr_recovery/disasm/aboutPage.txt, atoms/aboutPage.txt,
 *           skeletons/aboutPage.md
 *
 * Mangled -> chosen identifier mapping (imports are graph-wide, so these names
 * must match the recovered producers; only the two *hand-written* symbols below
 * were genuinely lost):
 *
 *   mangled        chosen                 confidence   note
 *   -----------    -------------------    ----------   --------------------------------
 *   C (update)     CURRENT_VERSION        [INFERRED]   value lives in ./update/update
 *   A (update)     APP_ID                 [INFERRED]   value lives in ./update/update
 *   U (update)     UPDATE_LOG             [INFERRED]   value lives in ./update/update
 *   B (updSvc)     BUILD_VARIANT          [INFERRED]   'glibc-aarch64-dev' (atom)
 *   c (updSvc)     checkForUpdate         [INFERRED]   call0 0 -> UpdateInfo
 *   d (updSvc)     downloadUpdate         [INFERRED]   call2 2 (info, onProgress)
 *   i (updSvc)     installUpdate          [INFERRED]   call0 0 -> { ok, detail }
 *   b (updSvc)     getReinstallInfo       [GUESS]      call0 0 -> UpdateInfo for reinstall
 *   _ (info)       infoIcon               [INFERRED]   images/icons/info.png asset module
 *
 * New hand-written symbols vs v1.6.39 (the 2 repo-wide-lost ones):
 *   - `buildVariant`  (data field)   [RECOVERED] exact atom, from BUILD_VARIANT
 *   - `reinstallCurrent` (method)    [RECOVERED] exact atom, control flow off opcodes
 *
 * Changed behaviour vs v1.6.39 (proven by the bytecode):
 *   - `installUpdate` now receives an `{ ok, detail }` result from the service
 *     (`get_field ok` / `get_field detail`) instead of a boolean.
 *   - the device-package fallback is `buildVariant`, not the literal `'p5'`.
 */

import { defineComponent } from 'vue';
import { CURRENT_VERSION, APP_ID, UPDATE_LOG } from './update/update'; // [INFERRED] module
// [INFERRED] the v1.6.56 update service additionally exports the build variant
// and a reinstall-info builder; names are chosen because the bundler mangled them.
import {
    BUILD_VARIANT,
    checkForUpdate,
    downloadUpdate,
    installUpdate,
    getReinstallInfo
} from '../utils/updateService';
// [INFERRED] the info.png asset is a module-scope import in the bytecode
// (`info-2388e338.js`), not an inline require, so the template binds it directly.
// [RECOVERED] both modules appear in req_module_entries with NO binding, i.e.
// they are side-effect imports in the original source.
import 'sixi';
import '../utils/paths';

export default defineComponent({
    data() {
        return {
            $page: {} as FalconPage<{}>,
            version: CURRENT_VERSION, // [RECOVERED] exact: data field `version` = import C
            appId: APP_ID, // [RECOVERED] exact: data field `appId` = import A
            buildVariant: BUILD_VARIANT, // [RECOVERED] exact: `buildVariant` = import B
            updateLog: UPDATE_LOG, // [RECOVERED] exact: `updateLog` = import U
            updateInfo: null as any,
            updateStatus: '',
            updateBusy: false,
            downloadPercent: 0
        };
    },
    async mounted() {
        // [RECOVERED] exact: `push_1; lnot` === false
        await this.checkUpdate(false);
    },
    methods: {
        showUpdateStatus(text: string) {
            this.updateStatus = text;
        },
        async checkUpdate(showLatest: boolean = true) {
            if (this.updateBusy) return;
            this.updateBusy = true;
            this.showUpdateStatus('正在检查更新...');
            try {
                const info = await checkForUpdate();
                this.updateInfo = info;
                if (!info || !info.enabled) {
                    this.showUpdateStatus('更新服务暂不可用');
                } else if (info.available) {
                    this.showUpdateStatus('发现新版本 ' + info.version);
                } else if (showLatest) {
                    this.showUpdateStatus('已是最新版本');
                } else {
                    this.updateStatus = '';
                }
            } catch (_error) {
                this.showUpdateStatus('检查更新失败');
            } finally {
                this.updateBusy = false;
            }
        },
        async installUpdate() {
            if (!this.updateInfo || !this.updateInfo.available || this.updateBusy) return;
            this.updateBusy = true;
            this.downloadPercent = 0;
            this.showUpdateStatus('正在下载更新...');
            const ok = await downloadUpdate(this.updateInfo, (p: { percent: number; total: number }) => {
                this.downloadPercent = p.percent;
                if (p.total > 0) {
                    this.showUpdateStatus('下载中 ' + p.percent + '%');
                }
            });
            if (!ok) {
                this.showUpdateStatus('下载失败，请重试');
                this.updateBusy = false;
                return;
            }
            this.showUpdateStatus('正在安装...');
            const result = await installUpdate();
            this.showUpdateStatus(result.ok ? '安装命令已执行，请返回桌面重启应用' : '更新安装失败: ' + result.detail);
            this.updateBusy = false;
        },
        // [RECOVERED] exact atom; [GUESS] the producer name `getReinstallInfo`.
        async reinstallCurrent() {
            if (this.updateBusy) return;
            this.updateBusy = true;
            this.downloadPercent = 0;
            this.showUpdateStatus('正在下载...');
            const ok = await downloadUpdate(getReinstallInfo(), (p: { percent: number; total: number }) => {
                this.downloadPercent = p.percent;
                if (p.total > 0) {
                    this.showUpdateStatus('下载中 ' + p.percent + '%');
                }
            });
            if (!ok) {
                this.showUpdateStatus('下载失败，请重试');
                this.updateBusy = false;
                return;
            }
            this.showUpdateStatus('正在安装...');
            const result = await installUpdate();
            this.showUpdateStatus(result.ok ? '安装命令已执行，请返回桌面重启应用' : '安装失败: ' + result.detail);
            this.updateBusy = false;
        }
    }
});

/*
 * ---------------------------------------------------------------------------
 * COMPILED STYLE MAP — [RECOVERED] exact, compiler-emitted `themes` object read
 * straight off the constant pool of the render function. Kept here because the
 * camelCase CSS keys (backgroundColor, flexDirection, …) are property names in
 * the bytecode and contain no source-level equivalent. The build regenerates
 * this map from `aboutPage.less`; the v1.6.56 values are identical to v1.6.39,
 * so `aboutPage.less` is NOT re-emitted (no proven style delta).
 * ---------------------------------------------------------------------------
 * container:              { width:"840px", height:"234px", backgroundColor:"#101418", display:"flex", flexDirection:"column" }
 * header:                 { minHeight:"40px", backgroundColor:"#141218", borderBottomWidth:"1px", borderBottomColor:"rgba(202,196,208,0.14)", display:"flex", flexDirection:"row", alignItems:"center", paddingTop:0, paddingRight:"12px", paddingBottom:0, paddingLeft:"12px" }
 * header-icon:            { width:"18px", height:"18px", marginRight:"8px" }
 * header-title:           { fontSize:"16px", color:"#e6e0e9", fontWeight:"bold" }
 * main-scroller:          { flex:1, paddingTop:"8px", paddingRight:"8px", paddingBottom:"8px", paddingLeft:"8px" }
 * section-card:           { backgroundColor:"#211f26", borderWidth:"1px", borderStyle:"solid", borderColor:"rgba(202,196,208,0.1)", borderRadius:"11px", paddingTop:"12px", paddingRight:"12px", paddingBottom:"12px", paddingLeft:"12px", marginBottom:"8px" }
 * brand-card:             { alignItems:"flex-start" }
 * brand-title:            { fontSize:"18px", color:"#d0bcff", fontWeight:"bold" }
 * brand-version:          { marginTop:"4px", fontSize:"12px", color:"#e6e0e9" }
 * brand-desc:             { marginTop:"8px", fontSize:"11px", color:"#cac4d0" }
 * section-title:          { fontSize:"13px", color:"#d0bcff", marginBottom:"8px", fontWeight:"bold" }
 * log-row:                { marginBottom:"6px", paddingTop:"8px", paddingRight:"10px", paddingBottom:"8px", paddingLeft:"10px", borderRadius:"8px", backgroundColor:"#2b2930" }
 * log-text:               { fontSize:"11px", color:"#e6e0e9" }
 * info-text:              { fontSize:"11px", color:"#cac4d0", marginBottom:"4px" }
 * update-actions:         { display:"flex", flexDirection:"row", alignItems:"center", marginTop:"8px" }
 * update-btn:             { paddingTop:"7px", paddingRight:"12px", paddingBottom:"7px", paddingLeft:"12px", borderRadius:"999px", backgroundColor:"#2b2930", marginRight:"8px" }
 * update-btn-primary:     { backgroundColor:"#d0bcff" }
 * update-btn-text:        { fontSize:"11px", color:"#cac4d0" }
 * update-btn-text-primary:{ color:"#381e72" }
 * bottom-gap:             { height:"24px" }
 * scrollDirection (attr): "vertical"
 */