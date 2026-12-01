import { defineComponent } from 'vue';
import { SongComment, getSongCommentFloor, toggleSongCommentLike, postSongComment } from '../utils/musicApi';
import { getGlobalModule } from '../utils/keyboard';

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
            isPosting: false,
            inputTaskUuid: '',
            editFinished: null as ((uuid: string, jsonData: string) => void) | null,
            statusText: ''
        };
    },
    async mounted() {
        this.songId = String(this.$page.options?.songId || '');
        this.commentId = String(this.$page.options?.commentId || '');
        await this.loadFloor(false);
    },
    beforeDestroy() {
        const gm = getGlobalModule();
        if (gm.closeTextEdit && this.inputTaskUuid) {
            gm.closeTextEdit(this.inputTaskUuid);
        }
        if (gm.textEditFinished && this.editFinished) {
            gm.textEditFinished.off(this.editFinished);
        }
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
        /** [1.0.92] 发表评论 / 回复：系统键盘输入（与搜索页同一 textEdit 通道），
         *  确认后 POST /comment。传 parentCommentId 即回复该楼层。 */
        async postCommentFlow(parentCommentId?: string) {
            if (this.isPosting) return;
            const gm = getGlobalModule();
            if (!gm || !gm.startTextEdit) {
                this.statusText = '系统键盘不可用';
                return;
            }
            this.inputTaskUuid = gm.startTextEdit(JSON.stringify({
                text: '',
                placeholder: parentCommentId ? '回复这条评论…' : '说点什么…',
                placeholderColor: '#878A99',
                autofocus: true,
                maxlength: 140,
                showCursor: true,
                cursorColor: '#FF683D',
                cursorSize: 3,
                confirmButtonDisabledOnTextEmpty: true,
                inputType: 'ZhCNPreferred',
                multiLinesEditVisible: false,
                capsLockSwitchOn: false,
                enterButtonText: '发表'
            }));
            if (this.editFinished) return;
            this.editFinished = async (uuid: string, jsonData: string) => {
                if (uuid !== this.inputTaskUuid) return;
                this.inputTaskUuid = '';
                let content = '';
                try {
                    const result = JSON.parse(jsonData);
                    if (!result.editConfirmed) return;
                    content = (result.text || '').replace(/\n/g, ' ').trim();
                } catch (error) {
                    console.log('[neteaseCommentFloor] parse error:', error);
                    return;
                }
                if (!content) return;
                this.isPosting = true;
                this.statusText = '正在发表…';
                try {
                    const ok = await postSongComment(this.songId, content, parentCommentId || undefined);
                    if (ok) {
                        this.statusText = '发表成功';
                        await this.loadFloor(false);
                    } else {
                        this.statusText = '发表失败，请确认已登录';
                    }
                } catch (error) {
                    console.log('[neteaseCommentFloor] postComment error:', error);
                    this.statusText = '发表异常';
                } finally {
                    this.isPosting = false;
                }
            };
            if (gm.textEditFinished) {
                gm.textEditFinished.on(this.editFinished);
            }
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
