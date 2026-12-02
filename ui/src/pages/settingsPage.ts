/**
 * [RECOVERED] ui/src/pages/settingsPage.ts
 *
 * v1.6.56 source, lost between v1.6.39 and v1.6.56. Reconstructed from
 * `settingsPage.js.bin` inside `miniapp-glibc-aarch64-dev.amr` (QuickJS
 * 2020-07-05, bytecode version 1). Evidence:
 * amr_recovery/disasm/settingsPage.txt, atoms/settingsPage.txt,
 * skeletons/settingsPage.md.
 *
 * Mangled -> chosen identifier mapping (imports are graph-wide):
 *
 *   mangled             chosen                        confidence   evidence
 *   -----------------   ---------------------------   ----------   --------------------------------
 *   a (aiConfig)        aiConfig                      [INFERRED]   .load()/.save()
 *   N (musicApi)        NETEASE_QUALITY_OPTIONS       [RECOVERED]  data field `neteaseQualityOptions`
 *   E (musicApi)        DEFAULT_NETEASE_API_BASE      [INFERRED]   `||` fallback in loadPlaybackQuality
 *   m (musicApi)        musicConfig                   [INFERRED]   .load()/.save({neteaseApiBase})
 *   F (musicApi)        clearNeteaseSession           [INFERRED]   call0 in empty-cookie branch
 *   G (musicApi)        loginWithNeteaseCookie        [INFERRED]   call1(cookie) -> session
 *   g (musicApi)        getNeteaseSession             [INFERRED]   call0 -> session in refreshNeteaseAccount
 *   l (bilibiliApi)     getBilibiliLogEnabled         [INFERRED]   awaited in mounted
 *   U (bilibiliApi)     setBilibiliLogEnabled         [INFERRED]   call1 in toggleBilibiliLog
 *   R (bilibiliApi)     bilibiliConfig                [INFERRED]   .save({apiBase,cookie,preloadSeconds})
 *   V (bilibiliApi)     normalizeBilibiliCookieInput  [INFERRED]   call1(cookie) -> string
 *   s (musicService)    storage                       [INFERRED]   get/set(quality key)
 *   l (musicPlayer)     loadBackgroundPlayback        [INFERRED]   awaited -> boolean
 *   c (musicPlayer)     saveBackgroundPlayback        [INFERRED]   call1(boolean)
 *   l (lyricConfig)     loadLyricConfig               [INFERRED]   awaited in mounted
 *   g (lyricConfig)     getLyricMode                  [INFERRED]   mounted -> lyricMode
 *   i (lyricConfig)     getAlignLeft                  [INFERRED]   mounted -> lyricAlignLeft
 *   b (lyricConfig)     getShowTranslation            [INFERRED]   mounted -> lyricTranslation
 *   s (lyricConfig)     saveLyricMode                 [INFERRED]   toggleLyricMode
 *   c (lyricConfig)     saveAlignLeft                 [INFERRED]   toggleLyricAlign
 *   d (lyricConfig)     saveShowTranslation           [INFERRED]   toggleLyricTranslation
 *   g (keyboard)        getGlobalModule               [INFERRED]   startTextEdit / textEditFinished
 *   Shell (sixi)        Shell                         [RECOVERED]  exact export name
 *   l (bluetoothAudio)  listAudioDevices              [INFERRED]   loadAudioDevices
 *   g (bluetoothAudio)  getCurrentAudioDevice         [INFERRED]   loadAudioDevices
 *   b (bluetoothAudio)  getBluetoothAudioPolicy       [INFERRED]   loadAudioDevices
 *   a (bluetoothAudio)  applyAudioDevice              [INFERRED]   select/reset
 *   s (bluetoothAudio)  setBluetoothAudioPolicy       [INFERRED]   setBluetoothPolicy
 *   F (buildFlags)      IS_DEV_BUILD                  [INFERRED]   gates fileManagerEnabled
 *   C (update)          CURRENT_VERSION               [INFERRED]   data field `appVersion`
 *
 * New hand-written symbols vs v1.6.39 (the 16 repo-wide-lost ones):
 *   lyricMode, neteaseAccount, neteaseCookie, LoliAPP, backgroundPlayback,
 *   editNeteaseCookie, fileManagerEnabled, lyricAlignLeft, lyricTranslation,
 *   neteaseQualityName, qualityPickerOpen, refreshNeteaseAccount,
 *   toggleBackgroundPlayback, toggleLyricAlign, toggleLyricMode,
 *   toggleLyricTranslation.
 *
 * Behaviour delta vs v1.6.39:
 *   - REMOVED: the whole local-HTTP-server section (toggleHttpServer,
 *     testHttpServer, refreshHttpServerQr, port/root editing, QR) and the
 *     stable/animated `lyricDisplayMode` pair.
 *   - ADDED: the 鸣谢 (thanks) card, the 账号 Cookie / netease account row,
 *     后台播放, 歌词模式/左对齐/翻译 rows driven by `lyricConfig`, and a
 *     chip-style playback-quality picker (`qualityPickerOpen`).
 *   - `fileManagerEnabled` is now `IS_DEV_BUILD`, so 文件管理 is dev-only.
 *   - [NetEaseMusic] AI 参数 / 哔哩哔哩 / 设备信息 / 文件管理 settings were
 *     removed for the standalone build: those modules are not shipped, so their
 *     imports, data fields, keyboard branches and rows are gone. The recorded
 *     import map above is kept as provenance for the recovery audit.
 */

import { defineComponent } from 'vue';
import { musicConfig } from '../utils/musicConfig';
import {
    NETEASE_QUALITY_OPTIONS,
    clearNeteaseSession,
    getNeteaseSession,
    loginWithNeteaseCookie,
    DEFAULT_NETEASE_API_BASE
} from '../utils/musicApi';
import { MUSIC_DIR_CHOICES, getMusicDir, setMusicDir, getFolderPerSong, setFolderPerSong, getSongTapAction, setSongTapAction } from '../utils/musicService';
import { storage } from '../utils/musicService';
import { loadBackgroundPlaybackSetting, setBackgroundPlaybackEnabled } from '../utils/musicPlayer';
import {
    loadReleaseAudioSetting,
    setReleaseAudioBeforePlay
} from '../utils/musicPlayer';
import {
    getShowTranslation,
    getAlignLeft,
    getLyricMode,
    loadLyricConfig,
    getLyricMotion,
    saveLyricMotion,
    LyricMotion,
    saveShowTranslation,
    saveAlignLeft,
    saveLyricMode,
    LyricMode
} from '../utils/lyricConfig';
import { getGlobalModule } from '../utils/keyboard';
import { Shell } from 'sixi';
import { applyAudioDevice, getBluetoothAudioPolicy, getCurrentAudioDevice, listAudioDevices, setBluetoothAudioPolicy, BluetoothAudioPolicy } from '../utils/bluetoothAudio';
import { musicPlayer, WiredOutputMode, getWiredOutputMode } from '../utils/musicPlayer';
import { CURRENT_VERSION } from './update/update';
// [INFERRED] the bytecode registers these three modules with no import binding,
// i.e. they are side-effect imports in the original source.
import '../utils/paths';
import '../utils/db';
import 'global';

const NETEASE_QUALITY_KEY = 'netease_download_quality'; // [RECOVERED] exact atom

export default defineComponent({
    data() {
        return {
            $page: {} as FalconPage<{}>,
            appVersion: CURRENT_VERSION, // [RECOVERED] exact
            neteaseApiBase: '',
            neteasePlaybackQuality: 5,
            neteaseCookie: '', // [RECOVERED] exact (new)
            neteaseAccount: '未登录', // [RECOVERED] exact (new)
            backgroundPlayback: true, // [RECOVERED] exact (new)
            releaseAudioBeforePlay: true, // [NetEaseMusic] 播放前释放音频
            lyricMode: 'line' as LyricMode, // [RECOVERED] exact (new)
            lyricMotion: 'smooth' as LyricMotion,
            lyricAlignLeft: false, // [RECOVERED] exact (new)
            lyricTranslation: true, // [RECOVERED] exact (new)
            audioDevices: [] as { name: string; description: string; isBluetooth: boolean; mac?: string }[],
            currentAudioDevice: 'default',
            bluetoothAudioPolicy: 'ask' as BluetoothAudioPolicy,
            wiredMode: getWiredOutputMode() as WiredOutputMode,
            expandedSection: 'music',
            settingsField: '',
            neteaseQualityOptions: NETEASE_QUALITY_OPTIONS,
            qualityPickerOpen: false, // [RECOVERED] exact (new)
            statusText: '',
            inputTaskUuid: '',
            editFinished: null as ((uuid: string, jsonData: string) => void) | null
        };
    },

    async mounted() {
        await this.loadPlaybackQuality();
        this.backgroundPlayback = await loadBackgroundPlaybackSetting(); // [RECOVERED] exact
        this.releaseAudioBeforePlay = await loadReleaseAudioSetting(); // [NetEaseMusic]
        await loadLyricConfig(); // [RECOVERED] exact
        this.lyricMode = getLyricMode(); // [RECOVERED] exact
        this.lyricAlignLeft = getAlignLeft(); // [RECOVERED] exact
        this.lyricTranslation = getShowTranslation(); // [RECOVERED] exact
        this.lyricMotion = getLyricMotion();
        await this.loadAudioDevices();
        this.onEditFinished();
    },

    beforeDestroy() {
        const gm = getGlobalModule();
        if (gm && gm.textEditFinished && gm.textEditFinished.off && this.editFinished) {
            gm.textEditFinished.off(this.editFinished);
        }
        if (gm && gm.closeTextEdit && this.inputTaskUuid) {
            gm.closeTextEdit(this.inputTaskUuid);
        }
        this.inputTaskUuid = '';
    },

    methods: {
        showStatus(msg: string) {
            this.statusText = msg;
            setTimeout(() => {
                if (this.statusText === msg) this.statusText = '';
            }, 1800);
        },
        toggleSection(section: string) {
            this.expandedSection = this.expandedSection === section ? '' : section;
        },
        /** [PENMUSIC-PORT 1.0.95] Sleep timer (定时播放): cycle through the
         *  PenMusic presets — off → 15 → 30 → 60 → 90 minutes. */
        sleepTimerLabel() {
            const timer = musicPlayer.sleepTimer;
            if (!timer) return '关闭';
            const state = timer.state();
            if (!state.active) return '关闭';
            const minutes = Math.ceil(timer.remainingMs() / 60000);
            return `剩余 ${minutes} 分钟`;
        },
        cycleSleepTimer() {
            const timer = musicPlayer.sleepTimer;
            if (!timer) return;
            const presets = [0, 15, 30, 60, 90];
            // [FIX 2.0.1] Cycle by the CONFIGURED duration, not the remaining
            // time: computing from remaining made a 15-minute timer re-select
            // 15 for as long as a minute had elapsed (user saw「两个15、两个30」).
            const state = timer.state();
            const curMin = state.active && state.durationMs
                ? Math.round(state.durationMs / 60000)
                : 0;
            // Pick the next preset ABOVE the current setting (or wrap to 0/off).
            let next = presets.find((m) => m > curMin);
            if (next === undefined) next = 0;
            timer.set(next);
            this.showStatus(next ? `定时播放：${next} 分钟后暂停` : '定时播放已关闭');
        },
        isSectionExpanded(section: string) {
            return this.expandedSection === section;
        },
        async loadAudioDevices() {
            try {
                this.audioDevices = await listAudioDevices();
                this.currentAudioDevice = await getCurrentAudioDevice();
                this.bluetoothAudioPolicy = await getBluetoothAudioPolicy();
            } catch (e) {
                console.log('[settingsPage] loadAudioDevices error:', e);
            }
        },
        async selectAudioDevice(device: { name: string; description: string; isBluetooth: boolean; mac?: string }) {
            try {
                await applyAudioDevice(device.name);
                this.currentAudioDevice = device.name;
                this.showStatus(device.isBluetooth ? '已切换蓝牙音频输出' : '已切换: ' + (device.description || device.name));
            } catch (e) {
                console.log('[settingsPage] selectAudioDevice error:', e);
                this.showStatus('切换音频失败');
            }
        },
        async resetAudioDevice() {
            try {
                await applyAudioDevice('default');
                this.currentAudioDevice = 'default';
                this.showStatus('已恢复默认音频输出');
            } catch (e) {
                this.showStatus('恢复失败');
            }
        },
        async setBluetoothPolicy(policy: BluetoothAudioPolicy) {
            this.bluetoothAudioPolicy = policy;
            await setBluetoothAudioPolicy(policy);
            this.showStatus(policy === 'always' ? '已默认切换蓝牙' : policy === 'never' ? '已默认不用蓝牙' : '连接时会询问');
        },
        async setWiredMode(mode: WiredOutputMode) {
            this.wiredMode = mode;
            await musicPlayer.setWiredOutput(mode);
            this.showStatus(mode === 'auto' ? '已恢复自动选择' : mode === 'speaker' ? '已固定为扬声器' : '已固定为有线耳机');
        },
        onEditFinished() {
            const gm = getGlobalModule();
            this.editFinished = async (uuid: string, jsonData: string) => {
                if (uuid === this.inputTaskUuid) {
                    try {
                        const result = JSON.parse(jsonData);
                        if (result.editConfirmed) {
                            await this.applyInputValue((result.text || '').replace(/\n/g, '').trim());
                        }
                    } catch (e) {
                        console.log('[settingsPage] parse error:', e);
                    }
                    this.inputTaskUuid = '';
                    this.settingsField = '';
                }
            };
            if (gm && gm.textEditFinished) {
                gm.textEditFinished.on(this.editFinished);
            }
        },
        async rebootDevice() {
            if (!Shell) {
                this.showStatus('Shell 模块不可用');
                return;
            }
            try {
                await Shell.initialize();
                this.showStatus('设备重启中...');
                await Shell.exec('reboot');
            } catch (e) {
                console.log('[settingsPage] reboot error:', e);
                this.showStatus('重启失败');
            }
        },
        async applyInputValue(i: string) {
            if (this.settingsField === 'neteaseApiBase') {
                this.neteaseApiBase = i || DEFAULT_NETEASE_API_BASE;
                await musicConfig.save({ neteaseApiBase: this.neteaseApiBase });
                this.showStatus('网易云 API 地址已更新');
            } else if (this.settingsField === 'neteaseCookie') {
                if (!i) {
                    await clearNeteaseSession();
                    await this.refreshNeteaseAccount();
                    this.showStatus('网易云 Cookie 已清空');
                    return;
                }
                const session = await loginWithNeteaseCookie(i);
                await this.refreshNeteaseAccount();
                this.showStatus(session && session.profile ? '已登录：' + session.profile.nickname : 'Cookie 已保存，登录校验未通过');
            }
        },
        openKeyboard() {
            const gm = getGlobalModule();
            if (!gm || !gm.startTextEdit) {
                this.showStatus('系统键盘不可用');
                return;
            }
            let text = '';
            let placeholder = '请输入内容';
            let maxlength = 64;
            let confirmButtonDisabledOnTextEmpty = true;

            if (this.settingsField === 'neteaseApiBase') {
                text = this.neteaseApiBase;
                placeholder = '请输入网易云 API 地址';
                maxlength = 256;
                confirmButtonDisabledOnTextEmpty = false;
            } else if (this.settingsField === 'neteaseCookie') {
                text = this.neteaseCookie;
                placeholder = '粘贴 MUSIC_U 值或整串 Cookie';
                maxlength = 8192;
                confirmButtonDisabledOnTextEmpty = false;
            }

            this.inputTaskUuid = gm.startTextEdit(JSON.stringify({
                text,
                placeholder,
                placeholderColor: '#878A99',
                autofocus: true,
                maxlength,
                showCursor: true,
                cursorColor: '#3EA6FF',
                cursorSize: 3,
                confirmButtonDisabledOnTextEmpty,
                inputType: 'All',
                multiLinesEditVisible: false,
                capsLockSwitchOn: false,
                enterButtonText: '确认'
            }));
        },
        async loadPlaybackQuality() {
            const config = await musicConfig.load();
            this.neteaseApiBase = config.neteaseApiBase || DEFAULT_NETEASE_API_BASE;
            const neteaseQuality = await storage.get(NETEASE_QUALITY_KEY);
            if (neteaseQuality && NETEASE_QUALITY_OPTIONS.some((q) => q.code === neteaseQuality)) {
                this.neteasePlaybackQuality = neteaseQuality as any;
            }
            await this.refreshNeteaseAccount(); // [RECOVERED] exact: new call in v1.6.56
        },
        // [RECOVERED] exact control flow (new in v1.6.56).
        async refreshNeteaseAccount() {
            const session = await getNeteaseSession().catch((e: any) => {
                console.log('[settingsPage] read netease session error:', e);
                return null;
            });
            this.neteaseCookie = (session && (session as any).cookie) || '';
            this.neteaseAccount = ((session as any)?.profile?.nickname) || ((session as any)?.cookie ? '已登录' : '未登录');
        },
        editNeteaseApiBase() {
            this.settingsField = 'neteaseApiBase';
            this.openKeyboard();
        },
        // [RECOVERED] exact (new in v1.6.56).
        editNeteaseCookie() {
            this.settingsField = 'neteaseCookie';
            this.openKeyboard();
        },
        async toggleBackgroundPlayback() {
            this.backgroundPlayback = !this.backgroundPlayback;
            await setBackgroundPlaybackEnabled(this.backgroundPlayback);
            this.showStatus(this.backgroundPlayback ? '后台播放已开启' : '后台播放已关闭，离开应用即暂停');
        },
        /** [NetEaseMusic] 播放前释放音频开关。 */
        async toggleReleaseAudio() {
            this.releaseAudioBeforePlay = !this.releaseAudioBeforePlay;
            await setReleaseAudioBeforePlay(this.releaseAudioBeforePlay);
            this.showStatus(this.releaseAudioBeforePlay
                ? '播放前会先释放音频通道'
                : '播放前不再释放音频通道');
        },
        // [RECOVERED] exact (new in v1.6.56).
        async toggleLyricMode() {
            this.lyricMode = this.lyricMode === 'word' ? 'line' : 'word';
            await saveLyricMode(this.lyricMode);
            this.showStatus(this.lyricMode === 'word' ? '歌词模式：逐字升高' : '歌词模式：逐行高亮');
        },
        /** 细腻 / 流畅 / 省电 — cycles 33ms · 50ms · 120ms clocks. */
        async toggleLyricMotion() {
            const order: LyricMotion[] = ['fine', 'smooth', 'lite'];
            const next = order[(order.indexOf(this.lyricMotion) + 1) % order.length];
            this.lyricMotion = next;
            await saveLyricMotion(next);
            this.showStatus('歌词动效：' + this.lyricMotionName());
        },
        lyricMotionName(): string {
            if (this.lyricMotion === 'lite') return '省电';
            if (this.lyricMotion === 'fine') return '细腻';
            return '流畅';
        },
        // [RECOVERED] exact (new in v1.6.56).
        async toggleLyricAlign() {
            this.lyricAlignLeft = !this.lyricAlignLeft;
            await saveAlignLeft(this.lyricAlignLeft);
            this.showStatus(this.lyricAlignLeft ? '歌词已左对齐' : '歌词已居中');
        },
        // [RECOVERED] exact (new in v1.6.56).
        async toggleLyricTranslation() {
            this.lyricTranslation = !this.lyricTranslation;
            await saveShowTranslation(this.lyricTranslation);
            this.showStatus(this.lyricTranslation ? '歌词翻译已开启' : '歌词翻译已关闭');
        },
        // [RECOVERED] exact (new in v1.6.56).
        neteaseQualityName() {
            const opt = NETEASE_QUALITY_OPTIONS.find((q) => q.code === this.neteasePlaybackQuality);
            return opt ? opt.name : String(this.neteasePlaybackQuality);
        },
        async setNeteaseQuality(quality: number) {
            this.neteasePlaybackQuality = quality;
            this.qualityPickerOpen = false; // [RECOVERED] exact (new in v1.6.56)
            await storage.set(NETEASE_QUALITY_KEY, quality);
            this.showStatus('网易云播放音质已更新');
        },
        musicDirPath(): string {
            return getMusicDir();
        },
        folderModeLabel(): string {
            return getFolderPerSong() ? '每首一个文件夹' : '平铺（不建文件夹）';
        },
        async toggleFolderMode() {
            const next = !getFolderPerSong();
            await setFolderPerSong(next);
            this.showStatus(next
                ? '下载布局已改为每首一个文件夹'
                : '下载布局已改为平铺，不再建文件夹');
        },
        // [2.0.0] 点击歌曲：play=直接播放（默认） / detail=打开详情页。
        // 长按在任何模式下都打开详情页。
        async toggleTapAction() {
            const next = getSongTapAction() === 'play' ? 'detail' : 'play';
            await setSongTapAction(next);
            this.showStatus(next === 'detail'
                ? '点击歌曲将打开详情页（长按同）'
                : '点击歌曲将直接播放');
        },
        tapActionLabel(): string {
            return getSongTapAction() === 'detail' ? '打开详情页' : '直接播放';
        },
        async cycleMusicDir() {
            const current = MUSIC_DIR_CHOICES.indexOf(getMusicDir());
            const next = MUSIC_DIR_CHOICES[(current + 1) % MUSIC_DIR_CHOICES.length];
            await setMusicDir(next);
            this.showStatus('下载目录已改为 ' + next);
        },
        openAboutPage() {
            $falcon.navTo('aboutPage', {});
        },
    }
});

/*
 * ---------------------------------------------------------------------------
 * COMPILED STYLE MAP — [RECOVERED] exact, compiler-emitted `themes` object from
 * the render function's constant pool. Kept because the camelCase CSS keys are
 * property names in the bytecode. `settingsPage.less` is re-emitted with the
 * v1.6.56 class set (thanks-card, quality-card, …; the http/qr classes are gone).
 * ---------------------------------------------------------------------------
 * container:              { width:"840px", height:"234px", backgroundColor:"#101418", display:"flex", flexDirection:"column" }
 * header:                 { minHeight:"39px", backgroundColor:"#141218", borderBottomWidth:"1px", borderBottomColor:"rgba(202,196,208,0.14)", display:"flex", flexDirection:"row", alignItems:"center", paddingTop:0, paddingRight:"15px", paddingBottom:0, paddingLeft:"15px" }
 * header-title:           { fontSize:"16px", color:"#d0bcff", fontWeight:"bold" }
 * main-scroller:          { flex:1, paddingTop:"7px", paddingRight:"7px", paddingBottom:"7px", paddingLeft:"7px" }
 * section-card:           { backgroundColor:"#211f26", borderWidth:"1px", borderStyle:"solid", borderColor:"rgba(202,196,208,0.1)", borderRadius:"18px", paddingTop:"10px", paddingRight:"10px", paddingBottom:"10px", paddingLeft:"10px", marginBottom:"7px" }
 * section-toggle:         { display:"flex", flexDirection:"row", alignItems:"center", justifyContent:"space-between" }
 * section-title:          { fontSize:"13px", color:"#d0bcff", marginBottom:"7px", fontWeight:"bold" }
 * thanks-card:            { borderColor:"#d0bcff" }
 * thanks-title:           { fontSize:"13px", color:"#d0bcff", marginBottom:"7px", fontWeight:"bold" }
 * thanks-row:             { height:"52px", borderRadius:"15px", backgroundColor:"#2b2930", marginBottom:"7px", paddingTop:0, paddingRight:"14px", paddingBottom:0, paddingLeft:"14px", display:"flex", flexDirection:"row", alignItems:"center" }
 * thanks-avatar:          { width:"36px", height:"36px", borderRadius:"18px", marginRight:"12px" }
 * thanks-info:            { display:"flex", flexDirection:"column" }
 * thanks-name:            { fontSize:"12px", color:"#e6e0e9", fontWeight:"bold" }
 * thanks-desc:            { fontSize:"11px", color:"#938f99", marginTop:"2px" }
 * group-title:            { marginTop:"7px", marginBottom:"4px", fontSize:"10px", color:"#cac4d0" }
 * setting-row:            { height:"52px", borderRadius:"15px", backgroundColor:"#2b2930", marginBottom:"7px", paddingTop:0, paddingRight:"14px", paddingBottom:0, paddingLeft:"14px", display:"flex", flexDirection:"row", alignItems:"center", justifyContent:"space-between", "backgroundColor:active":"#2f2d35" }
 * setting-left:           { display:"flex", flexDirection:"column" }
 * setting-label-row:      { display:"flex", flexDirection:"row", alignItems:"center" }
 * setting-label:          { fontSize:"12px", color:"#e6e0e9" }
 * setting-tag:            { marginLeft:"6px", paddingTop:"2px", paddingRight:"8px", paddingBottom:"2px", paddingLeft:"8px", borderRadius:"999px", fontSize:"10px", color:"#332100", backgroundColor:"#ffd8a8" }
 * setting-hint:           { fontSize:"11px", color:"#938f99", marginTop:"2px" }
 * setting-check:          { fontSize:"13px", color:"#b7f397" }
 * setting-value:          { fontSize:"13px", color:"#d0bcff" }
 * quality-card:           { marginBottom:"7px", paddingTop:"10px", paddingRight:"10px", paddingBottom:"10px", paddingLeft:"10px", borderRadius:"15px", backgroundColor:"#211f26", display:"flex", flexDirection:"row", flexWrap:"wrap" }
 * quality-chip:           { marginTop:"3px", marginRight:"3px", marginBottom:"3px", marginLeft:"3px", paddingTop:"6px", paddingRight:"14px", paddingBottom:"6px", paddingLeft:"14px", borderRadius:"999px", backgroundColor:"#2b2930" }
 * quality-chip-on:        { backgroundColor:"rgba(208,188,255,0.18)" }
 * quality-chip-text:      { fontSize:"12px", color:"#cac4d0" }
 * quality-chip-text-on:   { color:"#d0bcff" }
 * setting-icon:           { width:"18px", height:"18px" }
 * setting-label-icon:     { width:"16px", height:"16px", marginRight:"6px" }
 * info-text:              { fontSize:"11px", color:"#cac4d0", marginBottom:"3px" }
 * bottom-gap:             { height:"24px" }
 * toast-bar:              { position:"absolute", left:"40px", right:"40px", bottom:"12px", minHeight:"32px", backgroundColor:"#e6e0e9", borderRadius:"999px", display:"flex", alignItems:"center", justifyContent:"center" }
 * toast-msg:              { fontSize:"11px", color:"#1d1b20" }
 * scrollDirection (attr): "vertical"
 */