// [RECOVERED] Update metadata module
// Exports app ID, current version, and update log array

export const APP_ID = '8001749691786668';
export const CURRENT_VERSION = '1.0.3';
export const UPDATE_LOG = [
    '1.0.3: 逐字歌词标点跟随前字一起抬升（零长时长的字不再卡住不抬）；网易云官方深色+红配色换肤；设置页移除鸣谢名单；无声播放守护。',
    '1.0.2: 登录态可从 PulseBox 迁移（netease_session）；设置页移除鸣谢名单；播放增加无声守护（探测播放头不动时重开输出并给出提示）；逐字歌词改为按量化步骤渲染（抬字按整像素、只在视觉真变化时刷新），修复抬字/滚动掉帧；关于页改为独立版说明并移除失效的在线更新入口。',
    '1.0.0: 网易云音乐独立版。直连网易云官方 eapi 接口（搜索、歌单、歌手、歌曲详情、评论、推荐、逐字歌词均由本机直接请求 interfacepc.music.163.com，不再依赖中转服务器）；保留逐字歌词+翻译+全屏播放器+后台播放+蓝牙输出；移除哔哩哔哩、AI 助手、本地文件管理。'
];
