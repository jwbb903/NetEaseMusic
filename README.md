# NetEaseMusic — 网易云音乐独立 miniapp

从 PulseBox v1.6.56 恢复源码里裁出的**独立网易云音乐客户端**。只保留网易云相关功能，
网络层改为**直连网易官方 `eapi` 网关**（不再依赖任何 api-enhanced 中转服务器）。

| 项 | 值 |
|---|---|
| appid | `8001749691786668`（与 PulseBox 的 …666 / …667 三开共存） |
| appName | `NetEaseMusic` |
| version | `1.0.0` |
| 数据目录 | `/userdisk/Favorite/netease/` |
| 日志目录 | `/userdisk/Favorite/logs/netease/` |
| 原生库 | `libs/libjsapi_sixi.so`（与 PulseBox 同一份，模块名 `sixi`） |

## 为什么能直连官方

官方对浏览器 UA 暴露的旧版明文接口**已不可用**，但客户端协议 `eapi` 仍然工作：

```
uri    = /api/song/lyric/v1
text   = JSON.stringify({...payload, header})
digest = md5("nobody" + uri + "use" + text + "md5forencrypt")
params = AES-128-ECB(uri + "-36cd479b6b5-" + text + "-36cd479b6b5-" + digest,
                     key = "e82ckenh8dichen8")     // 大写 hex
POSThttps://interfacepc.music.163.com/eapi<suffix>
Content-Type: application/x-www-form-urlencoded
body: params=<hex>
Cookie: osver/deviceId/os/appver/... (+ MUSIC_U / __csrf 登录后)
```

实现在 `src/utils/neteaseCrypto.ts`（纯 JS MD5 + AES-128，无原生依赖、无 bigint——
`package.json` 里 `"bigNum": false`，所以 RSA/weapi 路线本来也走不通）与
`src/utils/neteaseEapi.ts`（签名 + 传输，走 `sixi.Shell.httpRequest`）。

## 兼容层：不用改 1300 行解析代码

`musicApi.ts` 的解析逻辑是按 api-enhanced 的 REST 路径写的（`/cloudsearch`、`/lyric/new`…）。
`src/utils/neteaseOfficial.ts` 把这些路径**逐条映射**到官方 eapi uri，并把响应规整回
api-enhanced 的形状，因此 `musicApi.ts` 的解析、`musicService.ts` 的播放、
`fullscreenPlayer.ts` 的逐字歌词全部原样复用。

已实测与 api-enhanced 响应**逐字节等价**（同一首歌 `yrc`/`lrc`/`tlyric`/`ytlrc` 长度完全一致）。
`yrc` 是混合格式：开头几行是 JSON 版权信息，歌词行是 `[startMs,dur](w,d,0)字…`，
现有 `parseKaraokeLine` 能直接吃。

## 目录

```
ui/src/utils/
  neteaseCrypto.ts    MD5 + AES-128-ECB（纯 JS，已对 node crypto 做差分测试）
  neteaseEapi.ts      eapi 签名 / 设备指纹 / 传输 / Set-Cookie 捕获
  neteaseOfficial.ts  api-enhanced 路径 → 官方 uri 路由表 + 响应规整
  musicApi.ts         业务 API（会话、搜索、歌单、歌词、评论…）
  musicService.ts     播放服务、队列、下载
  musicPlayer.ts      播放器状态机（含 audioBridge 分支）
  lyricConfig.ts      歌词显示配置
  db.ts               本地持久化
  paths.ts            APP_DIR / LOG_DIR
  updateService.ts    更新检查（独立版已禁用远端）
  bluetoothAudio.ts   蓝牙音频输出
ui/src/pages/         onlineMusic(首页) · neteaseLogin/Search/SearchHistory/
                      Playlist/PlaylistList/SongDetail/Artist/CommentFloor
                      fullscreenPlayer(逐字歌词) · settingsPage · aboutPage
                      updatePage · bluetoothAudioPrompt · softKeyboard
```

`app.json` 的 `index` 直接指向 `pages/onlineMusic.vue`，所以
`miniapp_cli start 8001749691786668 index` 就是音乐首页。

## 与原版的差异（有意为之）

- **存储隔离**：`APP_DIR` 从 `/userdisk/Favorite/pulsebox` 改为 `.../netease`，
  且删掉了 `initializePaths()` 里 `cp -f '/userdisk/Favorite'/* <dir>/` 这一步迁移。
  该迁移会把整个 Favorite 根目录拷进应用目录——在同时装着 PulseBox 的机器上
  会把别人的数据库覆盖进来。
- **更新检查禁用**：`updateService.ts` 的 `UPDATE_BASE_URL` 置空，
  `checkForUpdate()` 返回本地记录。否则会下载 PulseBox 的包并安装，等于把本应用顶掉。
- **bilibili / AI / 本地音乐 / 文件管理器** 相关页面与工具已裁剪。
- **移除**了 `pages/index`（PulseBox 启动台）与 `pages/page`（演示页）。

## 构建

必须 Node 18 + aiot-vue-cli 的 Vue 3 补丁（补丁已打在
`node_modules/aiot-vue-cli`，重装依赖后要重打）：

```sh
export PATH=/root/.nvm/versions/node/v18.20.8/bin:$PATH
cd ui
node node_modules/aiot-vue-cli/src/cli.js build -c -q -p
```

- **必须带 `-q`**：产出 `.js.bin` 字节码。漏掉会产出明文 `.js`，设备根本不执行。
- 内存：`--max-old-space-size=8192`，且需要 `vm.overcommit_memory=1` + 足够 swap
  （rollup+TS+qjsc 峰值约 6 GB，6144 会 OOM）。
- 产物：`ui/8001749691786668.1_0_0.amr`

## 装机

```sh
adb push 8001749691786668.1_0_0.amr /userdisk/Favorite/8001749691786668.amr
adb shell miniapp_cli install /userdisk/Favorite/8001749691786668.amr
adb shell miniapp_cli start 8001749691786668 index
```

装完重启运行时，不要 `adb reboot`。
