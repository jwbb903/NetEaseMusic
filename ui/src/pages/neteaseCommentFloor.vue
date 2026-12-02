<template>
    <div class="container">
        <div class="post-bar" @click="postCommentFlow()">
            <!-- [FIX 2.0.1] ✎ (U+270E) is not in the pen font — the button read
                 as just "写评论" (or a blank box). Use the edit.png icon. -->
            <image class="post-bar-icon" :src="require('../images/icons/edit.png')" resize="contain" />
            <text class="post-bar-text">{{ isPosting ? '发表中…' : '写评论' }}</text>
        </div>
        <scroller class="main-scroller" scroll-direction="vertical">
            <div class="status-box" v-if="isLoading || statusText">
                <text class="status-text">{{ isLoading ? '正在加载楼层评论...' : statusText }}</text>
            </div>

            <div class="section-card" v-if="ownerComment">
                <text class="section-title">原评论</text>
                <div class="comment-item">
                    <image class="comment-avatar" :src="ownerComment.userAvatar || require('../images/icons/account_circle.png')" resize="cover" />
                    <div class="comment-body">
                        <div class="comment-top">
                            <text class="comment-user">{{ ownerComment.userName }}</text>
                            <div class="comment-like-btn" @click="toggleCommentLike(ownerComment)">
                                <text :class="ownerComment.liked ? 'comment-like comment-like-active' : 'comment-like'">赞 {{ ownerComment.likedCount }}</text>
                            </div>
                        </div>
                        <text class="comment-content">{{ ownerComment.content }}</text>
                        <text class="comment-time">{{ ownerComment.timeText }}</text>
                    </div>
                </div>
            </div>

            <div class="section-card" v-if="ownerComment">
                <div class="comment-header">
                    <text class="section-title">楼层回复</text>
                    <text class="comment-total">{{ total || comments.length }} 条</text>
                </div>
                <div class="comment-item" v-for="comment in comments" :key="comment.id">
                    <image class="comment-avatar" :src="comment.userAvatar || require('../images/icons/account_circle.png')" resize="cover" />
                    <div class="comment-body">
                        <div class="comment-top">
                            <text class="comment-user">{{ comment.userName }}</text>
                            <div class="comment-like-btn" @click="toggleCommentLike(comment)">
                                <text :class="comment.liked ? 'comment-like comment-like-active' : 'comment-like'">赞 {{ comment.likedCount }}</text>
                            </div>
                        </div>
                        <text class="comment-content" @click="postCommentFlow(comment.id)">{{ comment.content }}</text>
                        <text class="comment-time">{{ comment.timeText }} · 点击内容可回复</text>
                    </div>
                </div>
                <text class="detail-line" v-if="!comments.length && !isLoading">暂无楼层回复</text>
                <div class="load-more-row" v-if="hasMore || isLoadingMore" @click="loadMore()">
                    <text class="load-more-text">{{ isLoadingMore ? '加载中…' : '加载更多回复' }}</text>
                </div>
            </div>

            <div class="bottom-gap"></div>
        </scroller>
    </div>
</template>

<style lang="less" scoped>
@import url('neteaseCommentFloor.less');
</style>

<script>
import neteaseCommentFloor from './neteaseCommentFloor';
export default neteaseCommentFloor;
</script>
