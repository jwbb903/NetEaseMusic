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
import { scanNearbyWifi, WifiEntry } from '../utils/wifiScanner';
import { MUSIC_DIR_CHOICES, getMusicDir, setMusicDir, getFolderPerSong, setFolderPerSong, getSongTapAction, setSongTapAction } from '../utils/musicService';
import {
    storage, DOWNLOAD_CONCURRENCY_CHOICES, getDownloadConcurrency,
    loadDownloadConcurrency, saveDownloadConcurrency
} from '../utils/musicService';

/** Default shown before the persisted value loads (mirrors musicService). */
const DEFAULT_DOWNLOAD_CONCURRENCY = 3;
import { musicPlayer, loadBackgroundPlaybackSetting, setBackgroundPlaybackEnabled, releaseAudioDevice,
    PLAYER_ENGINE_CHOICES, getPlayerEngineKind, loadPlayerEngineSetting, PlayerEngineKind } from '../utils/musicPlayer';
import { systemPlayback } from '../utils/systemPlayback';import {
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
import { CURRENT_VERSION } from './update/update';
// [INFERRED] the bytecode registers these three modules with no import binding,
// i.e. they are side-effect imports in the original source.
import '../utils/paths';
import '../utils/db';
import 'global';

const NETEASE_QUALITY_KEY = 'netease_download_quality'; // [RECOVERED] exact atom
/** [2.1.37] 系统媒体卡片开关。 */
const SYSTEM_MEDIA_KEY = 'system_media_card';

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
            // [2.1.37] 系统媒体卡片接管（默认关；固件不支持时开关不出现）
            systemMediaSupported: false,
            systemMediaEnabled: false,
            releaseStatus: '', // [2.1.0] result of the "hand the speaker back" tool
            lyricMode: 'line' as LyricMode, // [RECOVERED] exact (new)
            lyricMotion: 'smooth' as LyricMotion,
            lyricAlignLeft: false, // [RECOVERED] exact (new)
            lyricTranslation: true, // [RECOVERED] exact (new)
            expandedSection: 'music',
            settingsField: '',
            neteaseQualityOptions: NETEASE_QUALITY_OPTIONS,
            qualityPickerOpen: false, // [RECOVERED] exact (new)
            // [2.1.32] user-selectable batch download width
            concurrencyOptions: DOWNLOAD_CONCURRENCY_CHOICES,
            downloadConcurrency: DEFAULT_DOWNLOAD_CONCURRENCY,
            concurrencyPickerOpen: false,
            // [2.1.44] playback engine: system soundPlayer / PenMusic ffmpeg|aplay
            engineOptions: PLAYER_ENGINE_CHOICES,
            playerEngine: getPlayerEngineKind() as PlayerEngineKind,
            enginePickerOpen: false,
            statusText: '',
            wifiBusy: false,
            wifiVisible: false,
            wifiEntries: [] as WifiEntry[],
            wifiSavedPath: '',
            inputTaskUuid: '',
            editFinished: null as ((uuid: string, jsonData: string) => void) | null
        };
    },

    async mounted() {
        await this.loadPlaybackQuality();
        this.downloadConcurrency = await loadDownloadConcurrency();
        this.playerEngine = await loadPlayerEngineSetting();
        this.backgroundPlayback = await loadBackgroundPlaybackSetting(); // [RECOVERED] exact
        // [2.1.37] 系统媒体卡片：固件没有 `$service_proxy` 就不显示这个开关
        this.systemMediaSupported = systemPlayback.isSupported();
        if (this.systemMediaSupported) {
            try {
                systemPlayback.loadEnabled(await storage.get(SYSTEM_MEDIA_KEY));
            } catch (error) {
                systemPlayback.loadEnabled(false);
            }
            this.systemMediaEnabled = systemPlayback.isEnabled();
        }
        await loadLyricConfig(); // [RECOVERED] exact
        this.lyricMode = getLyricMode(); // [RECOVERED] exact
        this.lyricAlignLeft = getAlignLeft(); // [RECOVERED] exact
        this.lyricTranslation = getShowTranslation(); // [RECOVERED] exact
        this.lyricMotion = getLyricMotion();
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
        /** [2.1.0] The one audio tool left: stop our engine and wait for the
         *  kernel to report the speaker PCM closed, so the home-screen system
         *  player can open it. Anything other than "closed"/"setup" is shown
         *  as-is — it names the holder, which is the useful diagnostic. */
        async releaseNow() {
            this.releaseStatus = '释放中…';
            try {
                const state = await releaseAudioDevice();
                this.releaseStatus = state;
                this.showStatus(`音频已释放：${state}`);
            } catch (e) {
                this.releaseStatus = '失败';
                this.showStatus('释放失败');
            }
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
        async scanWifi() {
            if (this.wifiBusy) return;
            if (!Shell) {
                this.showStatus('Shell 模块不可用');
                return;
            }
            this.wifiBusy = true;
            this.wifiVisible = true;
            this.wifiEntries = [];
            this.wifiSavedPath = '';
            try {
                const res = await scanNearbyWifi();
                this.wifiEntries = res.entries;
                this.wifiSavedPath = res.savedPath;
            } catch (e) {
                console.log('[settingsPage] wifi scan error:', e);
                this.showStatus('扫描失败');
            } finally {
                this.wifiBusy = false;
            }
        },
        closeWifiList() {
            this.wifiVisible = false;
        },
        wifiBand(ap: WifiEntry) {
            return ap.frequency >= 4000 ? '5G' : ap.frequency >= 2000 ? '2.4G' : ap.frequency + 'MHz';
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

        /**
         * [2.1.37] 系统媒体卡片开关。
         *
         * 打开后系统卡片会接管解码（我们不再出声），换取锁屏/通知栏可控制。
         * 关闭时会把正在放的歌交还给我们自己的播放器。
         */
        async toggleSystemMedia() {
            const previous = this.systemMediaEnabled;
            const next = systemPlayback.setEnabled(!this.systemMediaEnabled);
            this.systemMediaEnabled = next;
            // [2.1.42] storage.set resolves false on failure (never throws), so the
            // old try/catch was dead code and the UI reported success anyway.
            const saved = await storage.set(SYSTEM_MEDIA_KEY, next);
            if (!saved) {
                systemPlayback.setEnabled(previous);
                this.systemMediaEnabled = previous;
                this.showStatus('保存失败，请重试（存储空间不足或只读）');
                return;
            }
            this.showStatus(next
                ? '系统媒体卡片已开启：下拉卡片和锁屏可控制播放'
                : '系统媒体卡片已关闭，播放回到应用内');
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
            const saved = await storage.set(NETEASE_QUALITY_KEY, quality);
            this.showStatus(saved ? '网易云播放音质已更新' : '保存失败，请重试（存储空间不足或只读）');
        },
        // [2.1.32] Batch download width. Tapping a chip persists it and pumps
        // the queue so the extra slots fill immediately.
        async setDownloadConcurrency(value: number) {
            this.downloadConcurrency = await saveDownloadConcurrency(value);
            this.concurrencyPickerOpen = false;
            this.showStatus(`同时下载：${this.downloadConcurrency} 首`);
        },
        // [2.1.44] Playback engine picker. `switchPlayerEngine` persists the
        // choice and, when a track is playing, reopens it on the new backend.
        engineName(): string {
            const opt = PLAYER_ENGINE_CHOICES.find((item) => item.id === this.playerEngine);
            return opt ? opt.name : String(this.playerEngine);
        },
        async setPlayerEngine(kind: PlayerEngineKind) {
            this.enginePickerOpen = false;
            this.playerEngine = await musicPlayer.switchPlayerEngine(kind);
            this.showStatus(`播放引擎：${this.engineName()}`);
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
        wifiSummary(): string {
            if (this.wifiBusy) return '正在扫描…';
            return this.wifiEntries.length ? `共 ${this.wifiEntries.length} 个，按信号强弱排列` : '';
        },
        wifiSavedText(): string {
            return this.wifiSavedPath && this.wifiSavedPath.indexOf('/') === 0 ? `已保存：${this.wifiSavedPath}` : '';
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