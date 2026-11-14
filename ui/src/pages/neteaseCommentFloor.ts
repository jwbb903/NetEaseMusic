import { defineComponent } from 'vue';
import { SongComment, getSongCommentFloor, toggleSongCommentLike } from '../utils/musicApi';

export default defineComponent({
    data() {
        return {
            $page: {} as FalconPage<{ songId?: string; commentId?: string }>,
            songId: '',
            commentId: '',
            ownerComment: null as SongComment | null,
            comments: [] as SongComment[],
            total: 0,
            nextTime: 0,
            hasMore: false,
            isLoading: false,
            isLoadingMore: false,
            busyCommentId: '',
            statusText: ''
        };
    },
    async mounted() {
        this.songId = String(this.$page.options?.songId || '');
        this.commentId = String(this.$page.options?.commentId || '');
        await this.loadFloor(false);
    },
    methods: {
        async loadFloor(append: boolean = false) {
            if (!this.songId || !this.commentId) {
                this.statusText = '缺少评论参数';
                return;
            }
            if (append && (!this.hasMore || this.isLoadingMore)) return;
            if (append) {
                this.isLoadingMore = true;
            } else {
                this.isLoading = true;
                this.statusText = '';
            }
            try {
                const page = await getSongCommentFloor(this.songId, this.commentId, 20, append ? this.nextTime : 0);
                this.ownerComment = page.ownerComment || this.ownerComment;
                const nextComments = append ? this.comments.concat(page.comments) : page.comments;
                const seen = new Set<string>();
                this.comments = nextComments.filter((comment: SongComment) => {
                    if (!comment.id || seen.has(comment.id)) return false;
                    seen.add(comment.id);
                    return true;
                });
                this.total = page.total;
                this.nextTime = page.nextTime;
                this.hasMore = page.hasMore;
                if (!this.ownerComment) {
                    this.statusText = '楼层评论加载失败';
                }
            } catch (error) {
                console.log('[neteaseCommentFloor] loadFloor error:', error);
                if (!append) {
                    this.statusText = '楼层评论加载失败';
                }
            } finally {
                this.isLoading = false;
                this.isLoadingMore = false;
            }
        },
        loadMore() {
            this.loadFloor(true);
        },
        async toggleCommentLike(comment: SongComment) {
            if (!comment?.id || this.busyCommentId) return;
            this.busyCommentId = comment.id;
            const nextLiked = !comment.liked;
            try {
                const ok = await toggleSongCommentLike(this.songId, comment.id, nextLiked);
                if (!ok) {
                    this.statusText = '评论点赞失败，请确认已登录';
                    return;
                }
                comment.liked = nextLiked;
                comment.likedCount = Math.max(0, Number(comment.likedCount || 0) + (nextLiked ? 1 : -1));
                this.statusText = nextLiked ? '已点赞评论' : '已取消评论点赞';
            } catch (error) {
                console.log('[neteaseCommentFloor] toggleCommentLike error:', error);
                this.statusText = '评论点赞异常';
            } finally {
                this.busyCommentId = '';
            }
        }
    }
});
