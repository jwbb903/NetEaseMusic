import { defineComponent } from 'vue';
import {
    AlbumSummary,
    Song,
    getAlbumDetail,
    getSongUrlInfo,
    getLyric,
    NETEASE_QUALITY_OPTIONS
} from '../utils/musicApi';
import { musicPlayer } from '../utils/musicPlayer';
import { musicDownloader, storage, getSongTapAction } from '../utils/musicService';
import { chunkRowsFor } from '../utils/listLayout';
import { openDetailForSong } from '../utils/songTap';

const NETEASE_QUALITY_KEY = 'netease_download_quality';

/** Zero-padded two-digit number (`padStart` is not in this TS lib target). */
function pad2(value: number): string {
    return value < 10 ? '0' + value : String(value);
}

/** Same shape the playlist page builds for stream playback.
 *  `sourceId` is the official play-record key from the song-url response; it
 *  rides along so the player can credit the listen to 听歌记录. */
function buildStreamTrack(song: Song, url: string, lyric: string, streamFallbackUrls?: string[], sourceId?: string) {
    return {
        name: song.name,
        path: `netease:${song.mid}`,
        streamUrl: url,
        streamFallbackUrls: streamFallbackUrls || [],
        forceStandardStream: Number(song.fee || 0) === 8,
        size: 0,
        artist: song.singer,
        alias: song.subtitle || '',
        cover: song.albumImg,
        lyricText: lyric || '',
        sourceId: sourceId || song.sourceId || '',
        duration: song.duration || 0,
        sourceType: 'stream' as const
    };
}

/**
 * 专辑页 — cover, metadata and the full track list.
 *
 * Album support was missing entirely: the artist page could list songs but not
 * the albums they came from, and nothing in the app could open one. The data
 * comes from `/api/v1/album/<id>`, which returns the album and its tracks in a
 * single round trip (see `getAlbumDetail`).
 */
export default defineComponent({
    data() {
        return {
            $page: {} as FalconPage<{ id?: string; name?: string }>,
            album: {} as AlbumSummary,
            songs: [] as Song[],
            isLoading: true,
            errorText: '',
            statusText: '',
            statusTimer: 0 as any
        };
    },
    async mounted() {
        const id = String(this.$page.options?.id || '');
        if (!id) {
            this.errorText = '缺少专辑 ID';
            this.isLoading = false;
            return;
        }
        await this.load(id);
    },
    methods: {
        songRows(): Song[][] {
            return chunkRowsFor(this.songs);
        },
        /** Cards open the song page, so lyrics are one tap away — the album
         *  list used to start playback directly and there was no way to reach
         *  the lyric view from it.
         *  [PENMUSIC-PORT] tap now plays too (autoPlay), and the payload goes
         *  through the pending store: navTo re-entry does not refresh
         *  $page.options, which is what kept the previous song on screen. */
        /** [2.0.0] 点击歌曲按设置分流：直接播放（复用专辑队列）或打开详情页。 */
        async openSongDetail(song: Song) {
            if (getSongTapAction() === 'play') {
                const index = this.songs.findIndex((item: Song) => item.mid === song.mid);
                if (index >= 0) {
                    await this.playSong(song, index);
                    return;
                }
            }
            openDetailForSong(song, {
                contextType: 'album',
                contextId: this.album.id,
                contextName: this.album.name,
                contextSongs: this.songs
            });
        },
        /** Transient one-line message in the page bar (no toast API on Falcon). */
        showStatus(message: string) {
            this.statusText = message;
            if (this.statusTimer) clearTimeout(this.statusTimer);
            this.statusTimer = setTimeout(() => {
                if (this.statusText === message) this.statusText = '';
            }, 2200);
        },
        async load(id: string) {
            this.isLoading = true;
            this.errorText = '';
            try {
                const detail = await getAlbumDetail(id);
                this.album = detail.album;
                this.songs = detail.songs;
                if (!this.songs.length) {
                    this.errorText = '这张专辑暂时没有可播放的歌曲';
                }
            } catch (error) {
                console.warn('[neteaseAlbum] load error:', String(error));
                this.errorText = '专辑加载失败，请返回重试';
            } finally {
                this.isLoading = false;
            }
        },
        albumMeta() {
            const parts: string[] = [];
            if (this.album.songCount) parts.push(`${this.album.songCount} 首`);
            const time = Number(this.album.publishTime || 0);
            if (time > 0) {
                const date = new Date(time);
                parts.push(`${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`);
            }
            return parts.join(' · ');
        },
        formatDuration(seconds: number) {
            const total = Math.max(0, Math.round(Number(seconds || 0)));
            return `${Math.floor(total / 60)}:${pad2(total % 60)}`;
        },
        openArtist() {
            if (!this.album.artistId) return;
            $falcon.navTo('neteaseArtist', { id: this.album.artistId, name: this.album.artistName });
        },
        /** Play the whole album: resolve the first track, hand the rest to the
         *  player as a stream playlist so 下一首 works without extra requests. */
        async playAll() {
            if (!this.songs.length) return;
            await this.playSong(this.songs[0], 0);
        },
        async playSong(song: Song, index: number) {
            try {
                const quality = Number(await storage.get(NETEASE_QUALITY_KEY) || 5);
                const info = await getSongUrlInfo(song.mid, quality, 'netease', Number(song.fee || 0) === 8);
                if (!info || !info.url) {
                    this.showStatus('无法获取播放链接');
                    return;
                }
                const lyric = await getLyric(song.mid, 'netease');
                const track = buildStreamTrack(song, info.url, lyric, (info as any).fallbackUrls, info.sourceId);
                // Keep the album as the queue so 下一首 walks the track list.
                const queue = this.songs.map((item: Song) => buildStreamTrack(item, '', ''));
                queue[index] = track;
                musicPlayer.setPlaylist(queue as any[], track.path);
                await musicPlayer.play(track as any);
            } catch (error) {
                console.warn('[neteaseAlbum] play error:', String(error));
                this.showStatus('播放失败');
            }
        },
        async downloadSong(song: Song) {
            const quality = Number(await storage.get(NETEASE_QUALITY_KEY) || 5);
            musicDownloader.enqueue({
                mid: song.mid,
                name: song.name,
                singer: song.singer,
                quality,
                cover: song.albumImg,
                album: song.album,
                albumId: song.albumId
            });
            this.showStatus(`已加入下载：${song.name}`);
        },
        async downloadAll() {
            if (!this.songs.length) return;
            const quality = Number(await storage.get(NETEASE_QUALITY_KEY) || 5);
            // [2.1.33] Whole-album downloads land in `专辑/<name>/` with the
            // cover and a manifest, same as playlists.
            const collection = {
                type: 'album' as const,
                id: String(this.album.id || this.$page.options?.id || ''),
                name: this.album.name || String(this.$page.options?.name || '专辑'),
                cover: this.album.picUrl || '',
                count: this.songs.length
            };
            const added = musicDownloader.enqueueAll(this.songs.map((song: Song) => ({
                mid: song.mid,
                name: song.name,
                singer: song.singer,
                quality,
                cover: song.albumImg,
                album: song.album,
                albumId: song.albumId,
                collection
            })));
            this.showStatus(added ? `已加入 ${added} 首到下载队列` : '这些歌曲已在队列或已下载');
        },
        goBack() {
            $falcon.back();
        }
    }
});
