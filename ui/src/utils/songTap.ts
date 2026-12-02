/**
 * [2.0.0] 点击歌曲的两种操控方式（设置页「点击歌曲」）：
 *
 *   - 'play'（默认）：点击 = 直接播放。队列 = 当前页面列表，URL 不预取 ——
 *     `netease:<mid>` 路径由播放器在真正播放时解析（与「最近播放」页相同的
 *     机制），所以点击到出声之间没有多余的网络往返。
 *
 *   - 'detail'：点击 = 打开歌曲详情页（autoPlay: false），由用户在详情页
 *     选播放。长按在任何模式下都打开详情页。
 *
 * 开关本体在 musicService（SONG_TAP_ACTION）；本模块只提供各列表页共用的
 * 「从列表直接播放」和「进详情页」两个动作，保证所有页面行为一致。
 */
import { musicPlayer } from './musicPlayer';
import { setPendingSongDetail } from './songDetailNav';
import { getSongTapAction } from './musicService';

export interface TapSong {
    mid: string;
    name: string;
    singer?: string;
    album?: string;
    albumImg?: string;
    duration?: number;
    fee?: number;
    [key: string]: any;
}

/** Song -> 播放队列条目，与「最近播放」页 toPlayableTrack 同形，让队列面板
 *  在任何入口都显示同样的字段。 */
export function songToPlayable(song: TapSong) {
    return {
        name: song.name,
        path: `netease:${song.mid}`,
        size: 0,
        artist: song.singer,
        cover: song.albumImg,
        sourceType: 'stream' as const
    };
}

/** 从列表直接播放一首歌（整个列表入队）。返回是否成功启动播放。 */
export async function playSongFromList(songs: TapSong[], song: TapSong): Promise<boolean> {
    if (!song || !song.mid) return false;
    const withMid = songs.filter((item) => !!(item && item.mid));
    const tracks = withMid.map(songToPlayable);
    const index = withMid.findIndex((item) => item.mid === song.mid);
    if (index < 0 || !tracks[index]) return false;
    musicPlayer.setPlaylist(tracks, `netease:${song.mid}`);
    try {
        return await musicPlayer.play(tracks[index] as any, { playlistIndex: index });
    } catch (error) {
        console.warn('[songTap] play failed:', String(error));
        return false;
    }
}

/** 构建详情页 payload 并跳转。`autoPlay: false` = 详情模式（用户自己按播放）。 */
export function openDetailForSong(song: TapSong, options: {
    contextType: string;
    contextId?: string;
    contextName?: string;
    contextKeyword?: string;
    contextSongs: TapSong[];
} = { contextType: '', contextSongs: [] }) {
    const payload = {
        id: song.mid,
        name: song.name,
        singer: song.singer,
        album: song.album,
        cover: song.albumImg,
        duration: song.duration,
        fee: song.fee || 0,
        contextType: options.contextType,
        contextId: options.contextId,
        contextName: options.contextName,
        contextKeyword: options.contextKeyword,
        contextSongs: options.contextSongs,
        autoPlay: false
    };
    setPendingSongDetail(payload);
    $falcon.navTo('neteaseSongDetail', payload);
}
