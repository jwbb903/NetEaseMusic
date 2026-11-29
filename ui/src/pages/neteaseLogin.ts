import { defineComponent } from 'vue';
import {
    loginAnonymously,
    getLoginStatus,
    logoutNetease,
    NeteaseSession,
    createQrLogin,
    checkQrLogin,
    QrLoginState,
    getNeteaseUserStatus,
    NeteaseUserStatus
} from '../utils/musicApi';

export default defineComponent({
    data() {
        return {
            $page: {} as FalconPage<{}>,
            session: null as NeteaseSession | null,
            qrLogin: null as QrLoginState | null,
            qrPollingTimer: null as number | null,
            userStatus: null as NeteaseUserStatus | null,
            isLoggingIn: false,
            /** Guest-mode confirmation sheet. */
            confirmGuest: false,
            /** Confirmation sheet for 退出登录: nothing is cleared until 退出. */
            confirmLogout: false,
            isLoadingStatus: false,
            statusText: ''
        };
    },
    async mounted() {
        await this.refreshSession();
    },
    beforeDestroy() {
        this.stopQrPolling();
    },
    computed: {
        isLoggedIn() {
            return !!this.session && !this.session.isAnonymous && !!this.session.profile?.userId;
        },
        userDisplayName() {
            return this.session?.profile?.nickname || (this.session?.isAnonymous ? '游客模式' : '未登录');
        },
        loginStatusText() {
            if (this.isLoggedIn) {
                return '已登录，可返回音乐页查看日推与个人歌单';
            }
            if (this.session?.isAnonymous) {
                return '当前为游客模式';
            }
            return '支持二维码登录和游客模式';
        }
    },
    methods: {
        showStatus(msg: string, duration = 2200) {
            this.statusText = msg;
            setTimeout(() => {
                if (this.statusText === msg) {
                    this.statusText = '';
                }
            }, duration);
        },
        async refreshSession() {
            this.session = await getLoginStatus();
            await this.loadUserStatus();
        },
        async loadUserStatus() {
            this.userStatus = null;
            if (!this.session || this.session.isAnonymous || !this.session.profile?.userId) {
                return;
            }
            this.isLoadingStatus = true;
            try {
                this.userStatus = await getNeteaseUserStatus();
            } catch (error) {
                console.log('[neteaseLogin] loadUserStatus error:', error);
            } finally {
                this.isLoadingStatus = false;
            }
        },
        async generateQrLogin() {
            this.stopQrPolling();
            this.isLoggingIn = true;
            try {
                const qrState = await createQrLogin();
                if (!qrState) {
                    this.showStatus('二维码生成失败');
                    return;
                }
                this.qrLogin = qrState;
                this.startQrPolling(qrState.key);
                this.showStatus('二维码已生成，请使用网易云扫码');
            } catch (error) {
                console.log('[neteaseLogin] generateQrLogin error:', error);
                this.showStatus('二维码生成失败');
            } finally {
                this.isLoggingIn = false;
            }
        },
        startQrPolling(key: string) {
            this.stopQrPolling();
            this.qrPollingTimer = setInterval(async () => {
                try {
                    const state = await checkQrLogin(key);
                    if (!state) {
                        return;
                    }
                    this.qrLogin = {
                        ...(this.qrLogin || state),
                        statusCode: state.statusCode,
                        statusText: state.statusText
                    };
                    if (state.statusCode === 803) {
                        this.stopQrPolling();
                        await this.refreshSession();
                        this.showStatus(`登录成功：${this.userDisplayName}`);
                    } else if (state.statusCode === 800) {
                        this.stopQrPolling();
                    }
                } catch (error) {
                    console.log('[neteaseLogin] qr polling error:', error);
                }
            }, 2000) as unknown as number;
        },
        stopQrPolling() {
            if (this.qrPollingTimer !== null) {
                clearInterval(this.qrPollingTimer);
                this.qrPollingTimer = null;
            }
        },
        /** Guest mode replaces the stored session, and on this device the only
         *  way back in is a QR scan — so it must not be a single stray tap. */
        async enterGuestMode() {
            if (this.session && !this.session.isAnonymous) {
                this.confirmGuest = true;
                return;
            }
            await this.doEnterGuestMode();
        },
        cancelGuest() {
            this.confirmGuest = false;
        },
        async confirmEnterGuest() {
            this.confirmGuest = false;
            await this.doEnterGuestMode();
        },
        async doEnterGuestMode() {
            this.isLoggingIn = true;
            try {
                const session = await loginAnonymously();
                if (!session) {
                    this.showStatus('游客模式初始化失败');
                    return;
                }
                this.stopQrPolling();
                this.qrLogin = null;
                this.session = session;
                this.userStatus = null;
                this.showStatus('已进入游客模式');
            } catch (error) {
                console.log('[neteaseLogin] enterGuestMode error:', error);
                this.showStatus('游客模式失败');
            } finally {
                this.isLoggingIn = false;
            }
        },
        logout() {
            this.confirmLogout = true;
        },
        cancelLogout() {
            this.confirmLogout = false;
        },
        async doLogout() {
            this.confirmLogout = false;
            await logoutNetease();
            this.stopQrPolling();
            this.qrLogin = null;
            this.session = null;
            this.userStatus = null;
            this.showStatus('已退出登录');
        }
    }
});

/*
 * ---------------------------------------------------------------------------
 * COMPILED STYLE MAP — [RECOVERED] exact, compiler-emitted `themes` object from
 * the render function's constant pool (render() in disasm/neteaseLogin.txt).
 * Kept because the camelCase CSS keys are property names in the bytecode; the
 * values are compiled LESS literals. `neteaseLogin.less` is re-emitted with the
 * same class set (container / main-scroller / section-card / section-title /
 * section-desc / user-head / user-avatar / user-lines / user-name / action-row /
 * action-btn / action-primary / action-secondary / qr-box / qr-image / qr-status /
 * bottom-gap / toast-bar / toast-msg).
 * ---------------------------------------------------------------------------
 * container:       { width:"840px", height:"234px", backgroundColor:"#101418", display:"flex", flexDirection:"column", position:"relative" }
 * main-scroller:   { flex:1 }
 * section-card:    { marginTop:"7px", marginRight:"10px", marginBottom:0, marginLeft:"10px", paddingTop:"10px", paddingRight:"10px", paddingBottom:"10px", paddingLeft:"10px", backgroundColor:"#211f26", borderRadius:"15px", borderWidth:"1px", borderColor:"rgba(202,196,208,0.1)" }
 * section-title:   { fontSize:"14px", color:"#e6e0e9", fontWeight:"bold" }
 * section-desc:    { marginTop:"6px", fontSize:"10px", color:"#cac4d0" }
 * user-head:       { marginTop:"7px", display:"flex", flexDirection:"row", alignItems:"center" }
 * user-avatar:     { width:"58px", height:"58px", borderRadius:"29px", backgroundColor:"#2b2930" }
 * user-lines:      { flex:1, marginLeft:"10px", display:"flex", flexDirection:"column" }
 * user-name:       { fontSize:"14px", color:"#e6e0e9", fontWeight:"bold" }
 * action-row:      { marginTop:"10px", display:"flex", flexDirection:"row", gap:"10px" }
 * action-btn:      { paddingTop:"14px", paddingRight:"20px", paddingBottom:"14px", paddingLeft:"20px", borderRadius:"999px", fontSize:"12px", color:"#10380c" }
 * action-primary:  { backgroundColor:"#b7f397" }
 * action-secondary:{ backgroundColor:"#2b2930" }
 * qr-box:          { marginTop:"10px", paddingTop:"7px", paddingRight:"7px", paddingBottom:"7px", paddingLeft:"7px", backgroundColor:"#1d1b20", borderRadius:"11px", display:"flex", flexDirection:"column", alignItems:"center" }
 * qr-image:        { width:"196px", height:"196px", backgroundColor:"#e6e0e9", borderRadius:"8px" }
 * qr-status:       { marginTop:"8px", fontSize:"10px", color:"#cac4d0" }
 * bottom-gap:      { height:"20px" }
 * toast-bar:       { position:"absolute", left:0, right:0, bottom:0, height:"28px", backgroundColor:"#2f2d35", display:"flex", alignItems:"center", justifyContent:"center", borderTopWidth:"1px", borderTopColor:"#d0bcff" }
 * toast-msg:       { fontSize:"10px", color:"#d0bcff" }
 * scrollDirection (attr): "vertical"
 *
 * Vue render function (compiler output, reconstructed by the .vue template):
 *   $createElement (this._c), _self (this), _withStripped:false, attrs,
 *   staticClass, staticRenderFns:[], _compiled:false, _scopeId:"data-v-4a4532bc",
 *   __file:"src/pages/neteaseLogin.vue".
 */
