<template>
    <div class="container">
        <scroller class="main-scroller" scroll-direction="vertical">
            <div class="section-card">
                <text class="section-title">账号状态</text>
                <div class="user-head" v-if="userStatus">
                    <image v-if="userStatus.avatarUrl" class="user-avatar" :src="userStatus.avatarUrl" resize="cover" />
                    <div class="user-lines">
                        <text class="user-name">{{ userStatus.nickname }}</text>
                        <text class="section-desc">UID：{{ userStatus.userId }} · Lv.{{ userStatus.level }}</text>
                    </div>
                </div>
                <text class="section-desc" v-if="!userStatus">{{ loginStatusText }}</text>
                <text class="section-desc" v-if="isLoadingStatus">正在加载账号数据...</text>
                <text class="section-desc" v-if="userStatus">累计听歌：{{ userStatus.listenSongs }} 首</text>
                <text class="section-desc" v-if="userStatus">歌单数量：{{ userStatus.playlistCount }} 个</text>
                <text class="section-desc" v-if="userStatus">喜欢歌曲：{{ userStatus.likedSongCount }} 首</text>
                <text class="section-desc" v-if="userStatus">VIP 类型：{{ userStatus.vipType || 0 }}</text>
                <text class="section-desc" v-if="userStatus">注册天数：{{ userStatus.createDays || 0 }} 天</text>
            </div>

            <div class="section-card">
                <text class="section-title">二维码登录</text>
                <div class="action-row">
                    <text class="action-btn action-primary" @click="generateQrLogin()">生成二维码</text>
                </div>
                <div class="qr-box" v-if="qrLogin">
                    <image v-if="qrLogin.qrImage" class="qr-image" :src="qrLogin.qrImage" resize="contain" />
                    <text class="qr-status">{{ qrLogin.statusText }}</text>
                </div>
            </div>

            <div class="section-card">
                <text class="section-title">其他操作</text>
                <div class="action-row">
                    <text class="action-btn action-secondary" @click="enterGuestMode()">游客模式</text>
                    <text class="action-btn action-secondary" v-if="session" @click="logout()">退出登录</text>
                </div>
            </div>

            <div class="bottom-gap"></div>
        </scroller>

        <div class="toast-bar" v-if="statusText">
            <text class="toast-msg">{{ statusText }}</text>
        </div>
        <!-- Logout confirmation: the session is cleared locally, so a stray tap
             on 退出登录 used to log the account out immediately. -->
        <div class="modal-mask" v-if="confirmLogout" @click="cancelLogout">
            <div class="modal-card" @click.stop="">
                <text class="modal-title">退出登录</text>
                <text class="modal-body">退出后需要重新扫码登录，确定继续？</text>
                <div class="modal-actions">
                    <div class="modal-btn modal-cancel" @click="cancelLogout">
                        <text class="modal-btn-text">取消</text>
                    </div>
                    <div class="modal-btn modal-ok" @click="doLogout">
                        <text class="modal-btn-text modal-ok-text">退出</text>
                    </div>
                </div>
            </div>
        </div>
    </div>


        <!-- Guest-mode confirmation: replacing a real session means a QR
             re-login, so it cannot be a single stray tap. -->
        <div class="modal-mask" v-if="confirmGuest" @click="cancelGuest">
            <div class="modal-card" @click.stop="">
                <text class="modal-title">进入游客模式</text>
                <text class="modal-body">当前已登录。进入游客模式会替换登录状态，之后需要重新扫码登录，确定继续？</text>
                <div class="modal-actions">
                    <div class="modal-btn modal-cancel" @click="cancelGuest">
                        <text class="modal-btn-text">取消</text>
                    </div>
                    <div class="modal-btn modal-ok" @click="confirmEnterGuest">
                        <text class="modal-btn-text modal-ok-text">继续</text>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<style lang="less" scoped>
@import url('neteaseLogin.less');
</style>

<script>
import neteaseLogin from './neteaseLogin';
export default neteaseLogin;
</script>
