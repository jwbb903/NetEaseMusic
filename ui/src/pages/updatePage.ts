/**
 * [RECOVERED] ui/src/pages/updatePage.ts
 *
 * v1.6.56 source, lost between v1.6.39 and v1.6.56. Reconstructed by applying
 * the delta found in the shipped bytecode `updatePage.js.bin` inside
 * `miniapp-glibc-aarch64-dev.amr` (QuickJS 2020-07-05, bytecode version 1).
 *
 * Evidence: amr_recovery/disasm/updatePage.txt, atoms/updatePage.txt,
 *           skeletons/updatePage.md
 *
 * Mangled -> chosen identifier mapping (imports are graph-wide, so these names
 * must match the recovered producers):
 *
 *   mangled        chosen                 confidence   note
 *   -----------    -------------------    ----------   --------------------------------
 *   B (updSvc)     BUILD_VARIANT          [INFERRED]   data field `buildVariant`; render fallback
 *   c (updSvc)     checkForUpdate         [INFERRED]   call0 0 -> UpdateInfo
 *   i (updSvc)     installUpdate          [INFERRED]   call0 0 -> { ok, detail }
 *   d (updSvc)     downloadUpdate         [INFERRED]   call2 2 (info, onProgress)
 *   b (updSvc)     getReinstallInfo       [GUESS]      call0 0 -> UpdateInfo for reinstall
 *   C (update)     CURRENT_VERSION        [INFERRED]   data field `currentVersion`; header/current text
 *
 * New hand-written symbols vs v1.6.39 (the 6 hand-written lost ones):
 *   - buildVariant        (data field)   [RECOVERED] exact atom, from BUILD_VARIANT
 *   - installDetail       (data field)   [RECOVERED] exact atom, put_field from result.detail
 *   - installNow          (method)       [RECOVERED] exact atom, install + result handling
 *   - downloadAndInstall  (method)       [RECOVERED] exact atom, shared download/install flow
 *   - reinstallCurrent    (method)       [RECOVERED] exact atom, no-update reinstall button
 *   - showScrollbar       (render attr)  [RECOVERED] exact atom, false on both scrollers
 *
 * Changed behaviour vs v1.6.39 (proven by the bytecode):
 *   - `installUpdate` now returns `{ ok, detail }`; the page stores `detail` in
 *     `installDetail` and shows it inside the installed block.
 *   - `startUpdate` delegates to `downloadAndInstall(this.updateInfo)`; the
 *     `downloadAndInstall` body is the old v1.6.39 `startUpdate` plus `installNow`.
 *   - the device-package fallback is `buildVariant`, not the literal `'p5'`.
 *   - `sizeText` is a computed property (not a data field).
 */

import { defineComponent } from 'vue';
import { CURRENT_VERSION } from './update/update'; // [INFERRED] module
import {
    BUILD_VARIANT,
    checkForUpdate,
    downloadUpdate,
    installUpdate,
    getReinstallInfo,
    UpdateInfo,
    DownloadProgress
} from '../utils/updateService';
// [RECOVERED] both modules appear in req_module_entries with NO binding, i.e.
// they are side-effect imports in the original source.
import 'sixi';
import '../utils/paths';

function formatSize(bytes: number): string {
    if (!bytes || bytes <= 0) return '0 B';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

export default defineComponent({
    data() {
        return {
            $page: {} as FalconPage<{}>,
            currentVersion: CURRENT_VERSION, // [RECOVERED] exact: data field `currentVersion` = import C
            buildVariant: BUILD_VARIANT, // [RECOVERED] exact: data field `buildVariant` = import B
            checking: false, // [RECOVERED] exact: push_0; lnot === false
            updateInfo: null as UpdateInfo | null,
            downloading: false,
            downloadPercent: 0,
            downloadText: '',
            statusText: '',
            installed: false,
            installDetail: ''
        };
    },
    async mounted() {
        await this.doCheck();
    },
    computed: {
        sizeText(): string {
            if (!this.updateInfo?.size) return '';
            return formatSize(this.updateInfo.size);
        }
    },
    methods: {
        showStatus(msg: string, dur = 2500) {
            this.statusText = msg;
            setTimeout(() => {
                if (this.statusText === msg) this.statusText = '';
            }, dur);
        },
        async doCheck() {
            this.checking = true;
            try {
                const info = await checkForUpdate();
                if (info && info.enabled && info.available) {
                    this.updateInfo = info;
                } else {
                    this.updateInfo = null;
                }
            } catch (e) {
                console.log('[updatePage] check error:', e);
                this.updateInfo = null;
            }
            this.checking = false;
        },
        async installNow() {
            this.showStatus('正在安装，请勿关机...', 10000);
            const result = await installUpdate();
            this.installDetail = result.detail;
            if (result.ok) {
                this.installed = true;
                this.showStatus('安装命令已执行，应用将重启', 5000);
            } else {
                this.showStatus('安装失败: ' + result.detail, 6000);
            }
        },
        async downloadAndInstall(info: UpdateInfo) {
            if (this.downloading) return;
            this.downloading = true;
            this.downloadPercent = 0;
            this.downloadText = '准备下载...';

            const ok = await downloadUpdate(info, (p: DownloadProgress) => {
                this.downloadPercent = p.percent;
                if (p.total > 0) {
                    this.downloadText = `${formatSize(p.downloaded)} / ${formatSize(p.total)} (${p.percent}%)`;
                } else {
                    this.downloadText = `${formatSize(p.downloaded)}...`;
                }
            });

            if (!ok) {
                this.downloading = false;
                this.downloadPercent = 0;
                this.downloadText = '';
                this.showStatus('下载失败，请重试');
                return;
            }

            this.downloadPercent = 100;
            this.downloadText = '下载完成';
            this.downloading = false;
            this.installed = false;
            await this.installNow();
        },
        async startUpdate() {
            if (!this.updateInfo) return;
            await this.downloadAndInstall(this.updateInfo);
        },
        async reinstallCurrent() {
            if (this.downloading) return;
            await this.downloadAndInstall(getReinstallInfo());
        },
        goBack() {
            $falcon.back();
        }
    }
});

/*
 * ---------------------------------------------------------------------------
 * COMPILED STYLE MAP — [RECOVERED] exact, compiler-emitted `style` object read
 * straight off the constant pool of the render function. Kept here because the
 * camelCase CSS keys (backgroundColor, flexDirection, …) are property names in
 * the bytecode and contain no source-level equivalent. The build regenerates
 * this map from `updatePage.less`; the v1.6.56 values are reproduced there.
 * ---------------------------------------------------------------------------
 * scroller attrs:         { scrollDirection: "vertical", showScrollbar: false }
 * container:              { width:"840px", height:"234px", backgroundColor:"#101418", display:"flex", flexDirection:"column" }
 * header:                 { height:"40px", flexDirection:"row", alignItems:"center", paddingTop:0, paddingRight:"10px", paddingBottom:0, paddingLeft:"10px", backgroundColor:"#211f26", borderBottomWidth:"1px", borderBottomColor:"rgba(202,196,208,0.1)" }
 * header-back:            { paddingTop:"4px", paddingRight:"10px", paddingBottom:"4px", paddingLeft:"10px", marginRight:"7px" }
 * header-back-text:       { fontSize:"12px", color:"#d0bcff" }
 * header-title:           { flex:1, fontSize:"12px", color:"#e6e0e9", fontWeight:"bold" }
 * header-ver:             { fontSize:"10px", color:"#938f99" }
 * body-scroll:            { flex:1 }
 * body-wrap:              { minHeight:"100%", display:"flex", flexDirection:"column", paddingTop:"15px", paddingRight:"10px", paddingBottom:"15px", paddingLeft:"10px", alignItems:"center", justifyContent:"center" }
 * notes-scroll:           { width:"100%", maxHeight:"72px", marginTop:"7px" }
 * center-block:           { flex:1, display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center" }
 * icon-ok:                { fontSize:"40px", color:"#d0bcff", marginBottom:"10px" }
 * center-title:           { fontSize:"14px", color:"#e6e0e9", fontWeight:"bold", marginBottom:"7px" }
 * center-text:            { fontSize:"12px", color:"#cac4d0", marginBottom:"10px" }
 * btn-wrap:               { paddingTop:"8px", paddingRight:"24px", paddingBottom:"8px", paddingLeft:"24px", borderRadius:"999px", backgroundColor:"rgba(208,188,255,0.18)", marginTop:"7px" }
 * btn-text:               { fontSize:"12px", color:"#d0bcff" }
 * update-card:            { width:"100%", maxWidth:"500px", display:"flex", flexDirection:"column", paddingTop:"15px", paddingRight:"15px", paddingBottom:"15px", paddingLeft:"15px", backgroundColor:"#211f26", borderRadius:"15px", borderWidth:"1px", borderColor:"rgba(202,196,208,0.1)", alignItems:"center" }
 * update-title:           { fontSize:"14px", color:"#d0bcff", fontWeight:"bold", marginBottom:"10px" }
 * update-label:           { fontSize:"12px", color:"#cac4d0", marginBottom:"4px" }
 * update-notes:           { width:"100%", fontSize:"12px", color:"#e6e0e9", marginTop:"7px", marginBottom:"10px", textAlign:"center", lineHeight:"22px" }
 * progress-wrap:          { width:"100%", display:"flex", flexDirection:"column", marginTop:"10px", alignItems:"center" }
 * progress-track:         { width:"100%", height:"8px", backgroundColor:"#2b2930", borderRadius:"999px", overflow:"hidden" }
 * progress-fill:          { height:"8px", backgroundColor:"#d0bcff", borderRadius:"999px" }
 * progress-text:          { fontSize:"10px", color:"#938f99", marginTop:"6px" }
 * done-block:             { display:"flex", flexDirection:"column", marginTop:"10px", alignItems:"center" }
 * done-text:              { fontSize:"12px", color:"#d0bcff" }
 * action-row:             { flexDirection:"row", marginTop:"15px" }
 * btn-primary:            { paddingTop:"10px", paddingRight:"32px", paddingBottom:"10px", paddingLeft:"32px", borderRadius:"999px", backgroundColor:"#d0bcff", marginRight:"7px" }
 * btn-primary-text:       { fontSize:"12px", color:"#381e72", fontWeight:"bold" }
 * btn-secondary:          { paddingTop:"10px", paddingRight:"24px", paddingBottom:"10px", paddingLeft:"24px", borderRadius:"999px", backgroundColor:"#2b2930", marginLeft:"7px" }
 * toast-bar:              { position:"fixed", bottom:"20px", left:0, right:0, display:"flex", flexDirection:"column", alignItems:"center" }
 * toast-text:             { paddingTop:"8px", paddingRight:"20px", paddingBottom:"8px", paddingLeft:"20px", backgroundColor:"#2f2d35", borderRadius:"999px", fontSize:"10px", color:"#e6e0e9" }
 */
