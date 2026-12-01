<template>
    <div class="container">
        <scroller class="main-scroller" scroll-direction="vertical">
            <div class="status-box" v-if="isLoading || statusText">
                <text class="status-text">{{ isLoading ? '正在加载歌曲信息...' : statusText }}</text>
            </div>

            <div class="section-card" v-if="song">
                <div class="song-head">
                    <image v-if="song.albumImg" class="detail-cover" :src="song.albumImg" resize="cover" />
                    <div class="detail-lines">
                        <text class="detail-name">{{ song.name }}</text>
                        <!-- [NetEaseMusic] One chip per artist: a duet used to be a
                             single label that always opened the FIRST artist. The
                             avatar comes from `/artists` and arrives a beat later. -->
                        <div class="artist-row" v-if="songArtists.length">
                            <text class="artist-row-label">歌手</text>
                            <div class="artist-chip" v-for="item in visibleArtists" :key="'ar' + item.id" @click="openArtistById(item)">
                                <image v-if="artistAvatars[item.id]" class="artist-chip-avatar" :src="artistAvatars[item.id]" resize="cover" />
                                <text class="artist-chip-name">{{ item.name }}</text>
                            </div>
                            <text class="artist-chip-more" v-if="hiddenArtistCount > 0">+{{ hiddenArtistCount }}</text>
                        </div>
                        <text class="detail-line artist-link" v-else @click="openArtist()">歌手：{{ song.singer }}</text>
                        <!-- [UI] Facts are chips on one wrapped row instead of six
                             stacked lines: the stacked form pushed the actions
                             below the 234px fold, so 播放 needed a scroll. -->
                        <div class="meta-row">
                            <text class="meta-item meta-link" v-if="song.albumId" @click="openAlbum()">{{ song.album || '未知专辑' }}</text>
                            <text class="meta-item" v-else>{{ song.album || '未知专辑' }}</text>
                            <text class="meta-item">{{ formatDuration(song.duration) || '未知' }}</text>
                            <text class="meta-item">{{ song.vipLabel || '免费' }}</text>
                            <text class="meta-item" v-if="song.maxQuality">{{ song.maxQuality }}</text>
                            <text class="meta-item">评论 {{ song.commentCount || 0 }}</text>
                            <text class="meta-item">{{ song.liked ? '已收藏' : '未收藏' }}</text>
                        </div>
                    </div>
                    <div class="action-col">
                        <text class="action-btn action-primary" @click="playSong()">播放</text>
                        <text class="action-btn action-secondary" @click="showQuality()">下载</text>
                        <text class="action-btn action-third" @click="toggleLike()">{{ song.liked ? '取消收藏' : '收藏' }}</text>
                        <text class="action-btn action-third" @click="openPlaylistPicker()">存入歌单</text>
                        <text class="action-btn action-third" @click="openFullscreenPlayer">歌词</text>
                    </div>
                </div>
            </div>

            <div class="section-card" v-if="song">
                <div class="comment-header">
                    <text class="section-title">评论</text>
                    <text class="comment-total">{{ commentTotal || song.commentCount || 0 }} 条</text>
                </div>
                <div class="comment-item" v-for="comment in comments" :key="comment.id">
                    <image class="comment-avatar" :src="comment.userAvatar || require('../images/icons/account_circle.png')" resize="cover" />
                    <div class="comment-body">
                        <div class="comment-top">
                            <text class="comment-user">{{ comment.userName }}</text>
                            <text :class="comment.liked ? 'comment-like comment-like-active' : 'comment-like'" @click="toggleCommentLike(comment)">赞 {{ comment.likedCount }}</text>
                        </div>
                        <text class="comment-content">{{ comment.content }}</text>
                        <div class="comment-actions">
                            <text class="comment-time">{{ comment.timeText }}</text>
                            <text class="comment-floor" @click="openCommentFloor(comment)">楼层评论 {{ comment.replyCount || '' }}</text>
                        </div>
                    </div>
                </div>
                <text class="detail-line" v-if="!comments.length && !isLoadingComments">暂无评论</text>
                <div class="load-more-row" v-if="hasMoreComments || isLoadingComments" @click="loadMoreComments()">
                    <text class="load-more-text">{{ isLoadingComments ? '正在加载评论...' : '加载更多评论' }}</text>
                </div>
            </div>

            <div class="bottom-gap"></div>
        </scroller>

        <div class="modal-mask" v-if="showQualitySelector">
            <div class="modal-card">
                <text class="modal-title">选择下载音质</text>
                <scroller class="quality-scroll" scroll-direction="vertical">
                    <div class="quality-item" v-for="opt in qualityOptions" :key="opt.code" @click="confirmDownload(opt.code)">
                        <text class="quality-label">{{ opt.name }}</text>
                        <text class="quality-size">{{ opt.size }}</text>
                    </div>
                </scroller>
                <text class="modal-close" @click="showQualitySelector = false">取消</text>
            </div>
        </div>

        <!-- [1.0.98] 存入歌单 picker：same modal pattern as the quality selector -->
        <div class="modal-mask" v-if="showPlaylistPicker">
            <div class="modal-card">
                <text class="modal-title">存入哪个歌单？</text>
                <scroller class="quality-scroll" scroll-direction="vertical">
                    <div class="quality-item" v-for="pl in pickerPlaylists" :key="pl.id" @click="addToPlaylist(pl)">
                        <text class="quality-label">{{ pl.name }}</text>
                        <text class="quality-size">{{ pl.trackCount }} 首</text>
                    </div>
                </scroller>
                <text class="modal-close" @click="showPlaylistPicker = false">取消</text>
            </div>
        </div>
    </div>
</template>

<style lang="less" scoped>
@import url('neteaseSongDetail.less');
</style>

<script>
import neteaseSongDetail from './neteaseSongDetail';
export default neteaseSongDetail;
</script>
