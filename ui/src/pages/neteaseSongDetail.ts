import { defineComponent } from 'vue';
import { SongComment, SongDetail, SongArtist, getSongComments, getSongDetail, Song, getSongUrlInfo, getLyric, getArtistAvatar, NETEASE_QUALITY_OPTIONS, formatDuration, formatFileSize, getPlaylistTrackPage, searchMusic, toggleSongLike, toggleSongCommentLike, getArtistSongPage, addSongsToPlaylist, getUserPlaylists, getNeteaseSession, PlaylistSummary } from '../utils/musicApi';
import { musicPlayer } from '../utils/musicPlayer';
import { musicDownloader, storage } from '../utils/musicService';
import { HUB_TABS, HubTab, setPendingTab } from '../utils/uiState';
import { setPendingSongDetail, takePendingSongDetail } from '../utils/songDetailNav';

// [RECOVERED] buildStreamTrack with 5 parameters to match bytecode
function buildStreamTrack(song: Song, url: string, lyric: string, sourceId?: string, streamFallbackUrls?: string[]) {
    return {
        name: song.name,
        path: `netease:${song.mid}`,
        streamUrl: url,
        streamFallbackUrls: streamFallbackUrls || [],
        forceStandardStream: Number(song.fee) === 8,
        size: 0,
        artist: song.singer,
        subtitle: song.subtitle || '',
        cover: song.albumImg,
        lyricText: lyric || '',
        sourceId: sourceId || song.sourceId || '',
        duration: song.duration || 0,
        sourceType: 'stream' as const
    };
}

const NETEASE_QUALITY_KEY = 'netease_download_quality';

export default defineComponent({
    data() {
        return {
            $page: {} as FalconPage<any>,
            songId: '',
            song: null as SongDetail | null,
            /** artist id -> avatar url, filled lazily by loadArtistAvatars(). */
            artistAvatars: {} as Record<string, string>,
            contextType: '',
            contextId: '',
            contextName: '',
            contextKeyword: '',
            contextSongs: [] as Song[],
            comments: [] as SongComment[],
            commentTotal: 0,
            commentOffset: 0,
            hasMoreComments: false,
            isLoadingComments: false,
            isLoading: false,
            statusText: '',
            busyCommentId: '',
            showQualitySelector: false,
            // [1.0.98] 存入歌单：picker lists the logged-in user's own playlists.
            showPlaylistPicker: false,
            pickerPlaylists: [] as PlaylistSummary[],
            pickerLoading: false,
            songRefreshHandler: null as any
        };
    },
    async mounted() {
        // [RECOVERED] Register refresh handler for navigation-based refresh
        this.songRefreshHandler = (data: any) => {
            // [RECOVERED] bytecode: `(t && t.data) || t`
            const options = (data && data.data) || data;
            this.loadRequestedSong(options);
        };
        $falcon.on('netease_song_detail_refresh', this.songRefreshHandler);
        // [RECOVERED] bytecode: mounted() passes `!0` (=true) so the page's
        // on-mount navigation params are actually loaded.
        await this.refreshFromNavigation(true);
    },
    /**
     * Reopening this page for a different song must not show the previous one.
     *
     * [PENMUSIC-PORT] The original fix read `$page.options` here, but the
     * runtime does NOT reliably refresh options when `navTo` re-enters an
     * existing instance — the reported bug (歌曲页 → 歌手 → 专辑 → 点歌 仍旧显示
     * 原来的歌) survived it. The pending store (`songDetailNav.ts`) is now the
     * primary source: every caller deposits the payload BEFORE navigating, so
     * re-entry always sees the newly requested song regardless of what the
     * framework did with options. Options remain as a fallback for callers
     * that bypass the store. `autoPlay` matches PenMusic: tapping a song in a
     * list opens the detail page AND starts playback.
     */
    onShow() {
        const pending = takePendingSongDetail();
        const options = (this.$page.options || {}) as any;
        const source: any = pending || options;
        const requested = String(source.id || source.mid || '');
        const current = this.song ? String((this.song as Song).mid || '') : '';
        if (requested && requested !== current) {
            void (async () => {
                await this.loadRequestedSong(source);
                if (source.autoPlay && this.song) {
                    await this.playSong();
                }
            })();
        }
    },
    beforeDestroy() {
        // [RECOVERED] Unregister refresh handler
        if (this.songRefreshHandler) {
            $falcon.off('netease_song_detail_refresh', this.songRefreshHandler);
            this.songRefreshHandler = null;
        }
    },
    computed: {
        qualityOptions() {
            return NETEASE_QUALITY_OPTIONS;
        },
        /** Artist entries with a usable id; falls back to a single entry built
         *  from the joined `singer` label when the payload had no id array. */
        songArtists(): SongArtist[] {
            const song = this.song as Song | null;
            if (!song) return [];
            const pairs = (song.artists || []).filter((item) => !!item.name);
            if (pairs.length) return pairs;
            const ids = song.artistIds || [];
            return ids.map((id, index) => ({
                id,
                name: (song.singer || '').split('/')[index] || song.singer || ''
            }));
        },
        /** Chips rendered in the artist row. A compilation can credit a dozen
         *  artists; the row is a single line, so anything past three overflows the
         *  card (and, on the pen's 234px band, runs into the bottom strip). */
        visibleArtists(): SongArtist[] {
            return this.songArtists.slice(0, 3);
        },
        hiddenArtistCount(): number {
            return Math.max(0, this.songArtists.length - 3);
        }
    },
    methods: {
        formatDuration,
        formatFileSize,
        goBack() {
            $falcon.back();
        },
        showStatus(msg: string, duration = 2200) {
            this.statusText = msg;
            setTimeout(() => {
                if (this.statusText === msg) {
                    this.statusText = '';
                }
            }, duration);
        },

        // [RECOVERED] refreshFromNavigation - called on mount
        async refreshFromNavigation(force?: boolean) {
            if (force) {
                // [FIX 2.1.6] Prefer the pending store over `$page.options`.
                // Falcon reuses the page instance on `navTo` and does NOT
                // reliably refresh `$page.options`, so after a tap-to-play
                // entry (autoPlay: true) a later long-press entry (autoPlay:
                // false) that re-mounts the page still saw the stale `true` and
                // started playing the song the user only wanted to LOOK at —
                // the "long-pressing a song starts it" report. The store is
                // deposited right before every navTo (see songDetailNav.ts).
                const pending = takePendingSongDetail();
                const options = (pending || this.$page.options || {}) as any;
                await this.loadRequestedSong(options);
                /* Fast path from a list: `navTo('neteaseSongDetail', {mid,
                 * autoPlay: true})` starts playback without the extra tap on
                 * 播放. Guarded so a failed load never triggers it. */
                if (options && options.autoPlay && this.song) {
                    await this.playSong();
                }
            }
        },

        // [RECOVERED] loadRequestedSong - loads song from navigation options
        async loadRequestedSong(options?: any) {
            // Callers disagree on the key: the home/player pages pass `id`,
            // album/playlist/search pass `mid`. Only `id` was read, so a `mid`
            // navigation hit the empty-id guard below and left the previous
            // song on screen — the "tap another album's song, still see the
            // current one" report.
            const id = String(options?.id || options?.mid || '');
            // [FIXED] The empty-id case fell through into the block and assigned
            // `this.songId = ''`, wiping a perfectly good loaded song: every
            // `if (!this.songId)` guard then fired and the page showed 缺少歌曲 ID.
            // This happens whenever a list row passes the song object instead of
            // the id, which is common in this codebase (contextSongs items).
            // Reject an empty id *before* touching any state.
            if (!id) {
                return;
            }
            if (id !== this.songId) {
                this.songId = id;
                this.contextType = options?.contextType || '';
                this.contextId = options?.contextId || '';
                this.contextName = options?.contextName || '';
                this.contextKeyword = options?.contextKeyword || '';
                this.contextSongs = Array.isArray(options?.contextSongs) ? options.contextSongs : [];
                this.song = null;
                this.comments = [];
                this.commentTotal = 0;
                this.commentOffset = 0;
                this.hasMoreComments = false;
                this.statusText = '';
                await this.loadSongDetail();
                await Promise.all([
                    this.loadContextSongs(),
                    this.loadComments()
                ]);
            }
        },

        async loadSongDetail() {
            if (!this.songId) {
                this.statusText = '缺少歌曲 ID';
                return;
            }
            this.isLoading = true;
            this.statusText = '';
            try {
                this.song = await getSongDetail(this.songId);
                if (!this.song) {
                    this.statusText = '歌曲信息加载失败';
                } else {
                    // Fire-and-forget: the chips render immediately, the pictures
                    // drop in when the (cached) `/artists` call lands.
                    void this.loadArtistAvatars();
                }
            } catch (error) {
                console.log('[neteaseSongDetail] loadSongDetail error:', error);
                this.statusText = '歌曲信息加载失败';
            } finally {
                this.isLoading = false;
            }
        },
        /** Pictures for the artist chips.
         *
         * Songs reached from an artist page already carry `artists[].img1v1Url`
         * (`normalizeSong` keeps it); search / playlist / context rows do not, so
         * those need one `/artists` call per artist — cached module-side, and
         * capped at three so a long collab list cannot stall the page. */
        async loadArtistAvatars() {
            const list = this.songArtists.slice(0, 3);
            for (const item of list) {
                if (!item.id || this.artistAvatars[item.id]) {
                    continue;
                }
                if (item.picUrl) {
                    this.artistAvatars = { ...this.artistAvatars, [item.id]: item.picUrl };
                    continue;
                }
                try {
                    const url = await getArtistAvatar(item.id);
                    if (url) {
                        this.artistAvatars = { ...this.artistAvatars, [item.id]: url };
                    }
                } catch (error) {
                    console.log('[neteaseSongDetail] loadArtistAvatars error:', error);
                }
            }
        },
        async loadContextSongs() {
            try {
                if (this.contextType === 'playlist' && this.contextId) {
                    if (this.contextSongs.length) {
                        return;
                    }
                    const page = await getPlaylistTrackPage(this.contextId, 100, 0);
                    this.contextSongs = page.tracks;
                    return;
                }
                if (this.contextType === 'search' && this.contextKeyword && !this.contextSongs.length) {
                    this.contextSongs = await searchMusic(this.contextKeyword, 1, 100, 'netease');
                    return;
                }
                if (this.contextType === 'artist' && this.contextId && !this.contextSongs.length) {
                    const page = await getArtistSongPage(this.contextId, 100, 0);
                    this.contextSongs = page.songs;
                    return;
                }
                if (this.contextType === 'homeRecommend' && !this.contextSongs.length) {
                    // [FIXED] Bytecode (disasm/neteaseSongDetail offsets 205-252) tests
                    // contextType==='homeRecommend' + !contextSongs.length, then does
                    // contextSongs = this.song ? [this.song] : [] and RETURNS — there is
                    // NO network call. The old body invented a 30-result searchMusic by
                    // song name, queueing 30 unrelated songs as playback context.
                    this.contextSongs = this.song ? [this.song] : [];
                    return;
                }
                if (!this.contextSongs.length && this.song) {
                    this.contextSongs = [this.song];
                }
            } catch (error) {
                console.log('[neteaseSongDetail] loadContextSongs error:', error);
                if (!this.contextSongs.length) {
                    this.contextSongs = this.song ? [this.song] : [];
                }
            }
        },
        async loadComments(append: boolean = false) {
            if (!this.songId || this.isLoadingComments) return;
            this.isLoadingComments = true;
            try {
                const offset = append ? this.commentOffset : 0;
                const page = await getSongComments(this.songId, 20, offset);
                const nextComments = append ? this.comments.concat(page.comments) : page.comments;
                const seen = new Set<string>();
                this.comments = nextComments.filter((comment: SongComment) => {
                    const key = comment.id || `${comment.userName}:${comment.content}`;
                    if (seen.has(key)) return false;
                    seen.add(key);
                    return true;
                });
                this.commentTotal = page.total;
                // [FIXED] The next request's offset was taken from the *deduped*
                // array length. A page whose comments all dedupe away (duplicate ids
                // across pages, which the server returns for pinned/re-posted
                // comments) left `commentOffset` frozen while `commentTotal` stayed
                // large, so 加载更多 re-requested the same offset forever: the user
                // taps the button repeatedly and gets nothing new, with no
                // end-of-list message.
                this.commentOffset = append ? this.commentOffset + page.comments.length : page.comments.length;
                this.hasMoreComments = page.hasMore && this.commentOffset < this.commentTotal;
            } catch (error) {
                console.log('[neteaseSongDetail] loadComments error:', error);
                if (!append) {
                    this.comments = [];
                    this.commentTotal = 0;
                    this.commentOffset = 0;
                    this.hasMoreComments = false;
                }
            } finally {
                this.isLoadingComments = false;
            }
        },
        async loadMoreComments() {
            if (!this.hasMoreComments || this.isLoadingComments) return;
            await this.loadComments(true);
        },
        async getPlaybackQuality(): Promise<number> {
            const preferred = await storage.get(NETEASE_QUALITY_KEY);
            if (NETEASE_QUALITY_OPTIONS.some((item) => item.code === preferred)) {
                return preferred;
            }
            return 5;
        },
        // [FIXED] Removed buildQualityFallbacks(): not present in the
        // disasm/neteaseSongDetail.txt atom table (atoms 0..~250) nor in any
        // function body. The multi-quality retry chain it fed was invented.
        async resolvePlayableInfo(song: Song) {
            // [FIXED] Bytecode (disasm/neteaseSongDetail resolvePlayableInfo, 87 bytes
            // of code) does a SINGLE await: this.getPlaybackQuality(), then
            //   c(song.mid, <quality>, 'netease')   -> put_loc1 s
            // and returns { info, quality, usedFallback } when s && s.url. There is NO
            // quality fallback loop — 'buildQualityFallbacks' does not exist in the
            // atom table at all, so the multi-quality retry chain below was invented.
            // usedFallback is `!1; lnot` over the s.url truthiness result in the
            // bytecode, i.e. it records whether the primary url lookup had to fall
            // back, NOT a quality comparison.
            const preferredQuality = await this.getPlaybackQuality();
            const info = await getSongUrlInfo(song.mid, preferredQuality, 'netease');
            if (info && info.url) {
                return {
                    info,
                    quality: preferredQuality,
                    usedFallback: !!info.usedFallback
                };
            }
            return null;
        },
        async playSong() {
            if (!this.song) return;
            try {
                const [resolved, lyric] = await Promise.all([
                    this.resolvePlayableInfo(this.song),
                    getLyric(this.song.mid, 'netease')
                ]);
                if (!resolved || !resolved.info || !resolved.info.url) {
                    this.showStatus('获取播放链接失败');
                    return;
                }
                // [RECOVERED per bytecode disasm/neteaseSongDetail playSong offsets
                // 165-486] Build the playback path FIRST, then choose between two
                // queue strategies:
                //   (a) the player already holds a queue with >1 entry that
                //       contains this song -> MAP that queue (closure at
                //       disasm:2296 enriches each entry with streamUrl/
                //       streamFallbackUrls/forceStandardStream/lyricText/
                //       sourceId/duration), find the current entry, and
                //       setPlaylist(mapped, entry.path). The queue is PRESERVED so
                //       next/prev keep working.
                //   (b) otherwise -> rebuild the queue from contextSongs.
                //
                // [FIXED] (a) used to require `contextType === 'homeRecommend'`,
                // so starting playback from any other source (private FM, artist,
                // playlist, search) fell through to (b) and rebuilt the queue from
                // `contextSongs` — a value carried across a page push, which the
                // runtime does not reliably keep for long arrays. The visible
                // symptom was "FM 没有加入播放队列": the queue collapsed to the
                // single song. Queue preservation is source-agnostic now; only the
                // queue's CONTENT matters.
                const path = `netease:${this.songId}`;
                const song = this.song; // non-null: guarded at the top of playSong
                const playerState = musicPlayer.getState();
                const existingPlaylist = playerState.playlist;
                if (
                    existingPlaylist.length > 1
                    && existingPlaylist.some((entry: any) => entry && entry.path === path)
                ) {
                    const mapped = existingPlaylist.map((entry: any) => {
                        if (!entry || entry.path !== path) {
                            return { ...entry };
                        }
                        return {
                            ...entry,
                            streamUrl: resolved.info.url,
                            streamFallbackUrls: resolved.info.fallbackUrls || [],
                            forceStandardStream: Number(song.fee) === 8,
                            lyricText: lyric || '',
                            sourceId: entry.sourceId || song.sourceId || '',
                            duration: entry.duration || song.duration || 0
                        };
                    });
                    const currentTrack = mapped.find((entry: any) => entry.path === path)
                        || buildStreamTrack(this.song, resolved.info.url, lyric, this.song.sourceId, resolved.info.fallbackUrls);
                    // keepExtender: an endless feed (private FM) must keep topping
                    // the queue up after this re-map.
                    musicPlayer.setPlaylist(mapped, currentTrack.path, { keepExtender: true });
                    const ok = await musicPlayer.play(currentTrack);
                    if (ok) {
                        $falcon.navTo('fullscreenPlayer', { sourcePage: 'neteaseSongDetail' });
                    } else {
                        this.showStatus('播放失败');
                    }
                    return;
                }
                // (b) rebuild the queue from contextSongs (disasm offsets 302-486).
                const playlistSource = this.contextSongs.length ? this.contextSongs : [this.song];
                // [FIXED per disasm offsets 336-375] the 4th buildStreamTrack argument is
                // contextType==='playlist' ? contextId : (item.sourceId || '') — the
                // reconstruction used to pass this.song?.sourceId unconditionally, so
                // playlist-queued tracks lost their playlist id.
                const streamTracks = playlistSource.map((item: Song) => buildStreamTrack(
                    item,
                    item.mid === this.songId ? resolved.info.url : '',
                    item.mid === this.songId ? lyric : '',
                    this.contextType === 'playlist' && this.contextId ? this.contextId : (item.sourceId || ''),
                    resolved.info.fallbackUrls
                ));
                const currentTrack = streamTracks.find((item: any) => item.path === path) || buildStreamTrack(this.song, resolved.info.url, lyric, this.song.sourceId, resolved.info.fallbackUrls);
                musicPlayer.setPlaylist(streamTracks, currentTrack.path);
                const ok = await musicPlayer.play(currentTrack);
                if (ok) {
                    $falcon.navTo('fullscreenPlayer', { sourcePage: 'neteaseSongDetail' });
                } else {
                    this.showStatus('播放失败');
                }
            } catch (error) {
                console.log('[neteaseSongDetail] playSong error:', error);
                this.showStatus('播放异常');
            }
        },
        /** Open the full-screen player (lyrics / playlist) for the current song. */
        goHubTab(tab: HubTab) {
            setPendingTab(tab);
            $falcon.navTo('onlineMusic', { tab });
        },
        openFullscreenPlayer() {
            $falcon.navTo('fullscreenPlayer', { sourcePage: 'neteaseSongDetail' });
        },
        async toggleLike() {
            if (!this.song) return;
            const nextLiked = !this.song.liked;
            const ok = await toggleSongLike(this.song.mid, nextLiked);
            if (ok) {
                this.song = {
                    ...this.song,
                    liked: nextLiked
                };
                this.showStatus(nextLiked ? '已收藏' : '已取消收藏');
            } else {
                this.showStatus('收藏操作失败，请确认已登录');
            }
        },
        openAlbum() {
            if (!this.song || !this.song.albumId) return;
            $falcon.navTo('neteaseAlbum', {
                id: this.song.albumId,
                name: this.song.album
            });
        },
        openArtist() {
            if (!this.song) return;
            const artistId = this.song.artistIds?.[0] || '';
            if (!artistId) {
                this.showStatus('缺少歌手 ID');
                return;
            }
            $falcon.navTo('neteaseArtist', {
                id: artistId,
                name: this.song.singer
            });
        },
        /** Open the artist that was actually tapped. */
        openArtistById(artist: SongArtist) {
            const artistId = String(artist?.id || '');
            if (!artistId) {
                this.showStatus('缺少歌手 ID');
                return;
            }
            $falcon.navTo('neteaseArtist', {
                id: artistId,
                name: artist.name || ''
            });
        },
        openCommentFloor(comment: SongComment) {
            if (!this.songId || !comment?.id) return;
            $falcon.navTo('neteaseCommentFloor', {
                songId: this.songId,
                commentId: comment.id
            });
        },
        async toggleCommentLike(comment: SongComment) {
            if (!comment?.id || this.busyCommentId) return;
            this.busyCommentId = comment.id;
            const nextLiked = !comment.liked;
            try {
                const ok = await toggleSongCommentLike(this.songId, comment.id, nextLiked);
                if (!ok) {
                    this.showStatus('评论点赞失败，请确认已登录');
                    return;
                }
                comment.liked = nextLiked;
                comment.likedCount = Math.max(0, Number(comment.likedCount || 0) + (nextLiked ? 1 : -1));
                this.showStatus(nextLiked ? '已点赞评论' : '已取消评论点赞');
            } catch (error) {
                console.log('[neteaseSongDetail] toggleCommentLike error:', error);
                this.showStatus('评论点赞异常');
            } finally {
                this.busyCommentId = '';
            }
        },
        showQuality() {
            this.showQualitySelector = true;
        },
        /** [1.0.98] 存入歌单：pick one of the user's own playlists and POST
         *  /playlist/manipulate op=add (addSongsToPlaylist). Shows why it failed
         *  instead of silently doing nothing (not logged in / no playlists). */
        async openPlaylistPicker() {
            if (this.pickerLoading) return;
            try {
                const session = await getNeteaseSession();
                if (!session || !session.profile) {
                    this.showStatus('请先登录后再收藏到歌单');
                    return;
                }
                this.pickerLoading = true;
                const playlists = await getUserPlaylists(session.profile.userId);
                if (!playlists.length) {
                    this.showStatus('没有可用的歌单');
                    this.pickerLoading = false;
                    return;
                }
                this.pickerPlaylists = playlists;
                this.showPlaylistPicker = true;
            } catch (error) {
                this.showStatus('获取歌单失败，请稍后再试');
            } finally {
                this.pickerLoading = false;
            }
        },
        async addToPlaylist(playlist: PlaylistSummary) {
            if (!this.song || this.pickerLoading) return;
            this.pickerLoading = true;
            try {
                const moved = await addSongsToPlaylist(playlist.id, [this.song.mid]);
                this.showPlaylistPicker = false;
                if (moved > 0) {
                    this.showStatus('已存入「' + playlist.name + '」');
                } else {
                    this.showStatus('歌曲已在歌单中');
                }
            } catch (error) {
                this.showStatus('存入失败，请稍后再试');
            } finally {
                this.pickerLoading = false;
            }
        },
        async confirmDownload(quality: number) {
            if (!this.song) return;
            this.showQualitySelector = false;
            this.showStatus(`开始下载: ${this.song.name}`);
            try {
                await musicDownloader.download({
                    mid: this.song.mid,
                    name: this.song.name,
                    singer: this.song.singer,
                    quality,
                    cover: this.song.albumImg,
                    // [1.0.99] Persist the album into the sidecar — 本地音乐's
                    // album tab and album search were useless (every track
                    // showed 未知专辑) because the download never recorded it.
                    album: this.song.album,
                    albumId: this.song.albumId,
                    onComplete: () => this.showStatus('下载完成: ' + this.song?.name),
                    onError: (err) => this.showStatus('下载失败: ' + err)
                });
            } catch (error) {
                console.log('[neteaseSongDetail] confirmDownload error:', error);
                this.showStatus('下载异常');
            }
        }
    }
});
