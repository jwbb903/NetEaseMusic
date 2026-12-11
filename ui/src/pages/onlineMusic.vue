<template>
    <div class="container">
        <!-- Side navigation rail. The bottom bar cost 44 of 233 design px (19%)
             on every screen. PenMusic's rail is icon-only (no labels, no trailing
             button) and scrolls — the 4th tile peeks out, which is the affordance. -->
        <scroller class="rail" scroll-direction="vertical" show-scrollbar="false">
            <div class="rail-item" :class="activeTab === tab.tab ? 'rail-item-active' : ''" v-for="tab in hubTabs" :key="'rail' + tab.tab" @click="selectTab(tab.tab)">
                <image v-if="tab.tab === 'daily'" class="rail-icon" :src="require('../images/icons/music.png')" resize="contain" />
                <image v-else-if="tab.tab === 'playlists'" class="rail-icon" :src="require('../images/icons/queue_music.png')" resize="contain" />
                <image v-else-if="tab.tab === 'search'" class="rail-icon" :src="require('../images/icons/search.png')" resize="contain" />
                <image v-else class="rail-icon" :src="require('../images/icons/account_circle.png')" resize="contain" />
            </div>
        </scroller>
        <div class="main-col">
        <div class="feed-bar">
            <!-- [NetEaseMusic] The home top bar is a feed switcher instead of a
                 static title: 每日推荐 / 推荐歌单 / 私人FM all render in the same
                 158px card band, so switching costs no extra chrome. -->
            <!-- Search tab keeps the same head as the others (PenMusic's online
                 mode: head-title + filler + count), so search is a tab beside
                 the rail rather than a full-screen takeover. -->
            <!-- [FIX 2.1.4] Search tab: the search box and the three type
                 pills live IN the head row, exactly like BetterPenNcm's
                 `page-topbar` on its search page (title on the left, the
                 query affordance in the bar). The old separate `.srcbar` row
                 under a 28.6vh head cost another 24vh of a 266px-tall
                 screen, leaving ~126px for the list — one row of chips and
                 then the fold, which is what "can't scroll / proportions
                 are wrong" described. -->
            <div class="feed-switch" v-if="activeTab === 'daily'">
                <text v-for="opt in feedModes" :key="opt.mode" :class="feedModeClass(opt.mode)" @click="setFeedMode(opt.mode)">{{ opt.label }}</text>
            </div>
            <!-- Search tab: title on the left, then the inline search bar. -->
            <text class="feed-title" v-else>{{ tabTitle }}</text>
            <div class="srcbar-inline" v-if="activeTab === 'search'">
                <div class="src-input" @click="openSearchKeyboard">
                    <text class="src-input-text">{{ searchKeyword || '搜索歌曲、歌手、专辑' }}</text>
                </div>
                <div :class="searchModeClass('song')" @click="setSearchMode('song')"><text class="search-mode-text">歌曲</text></div>
                <div :class="searchModeClass('artist')" @click="setSearchMode('artist')"><text class="search-mode-text">歌手</text></div>
                <div :class="searchModeClass('album')" @click="setSearchMode('album')"><text class="search-mode-text">专辑</text></div>
            </div>
            <!-- Now-playing entry. The rail's play tile is gone (PenMusic's rail
                 is icon-only and has no trailing button), so the player is
                 reached from here: shows the current song while one plays. -->
            <div class="now-pill" v-if="nowPlayingLabel && activeTab !== 'search'" @click="openFullscreenPlayer" :style="{ opacity: fabPulse }">
                <image class="now-pill-icon" :src="require('../images/icons/play.png')" resize="contain" />
                <!-- [2.1.6] The whole pill is the tap target (not just the icon).
                     The branch is chosen by ONE flag `pillMode` so it never flips
                     between the lyric and the song name mid-line (the old
                     `v-if="pillWords.length"` / `v-else-if="pillText"` pair
                     flickered whenever the state handler blanked pillText). -->
                <!-- Word-timed line: fullscreen-page karaoke — each word carries
                     the same class (grey → white sweep) and the same per-word
                     opacity/lift style as fullscreenPlayer.vue, via the shared
                     utils/lyricAnim.ts maths and the lyric-motion setting. -->
                <div v-if="pillMode === 'words'" class="pill-words" ref="pillFrame">
                    <div class="pill-words-row" :style="{ marginLeft: (-pillShift) + 'px' }">
                        <!-- [2.1.41] The class must be ONE plain string, not an
                             array with a possibly-empty element. With
                             `[cls, cond ? 'lyric-word-tight' : '']` the runtime
                             produced a class attribute the style engine did
                             not match, so the element fell back to the default
                             text colour — the word being sung rendered BLACK on
                             the black pill (user report). Concatenating the
                             optional class keeps the attribute well-formed in
                             both cases. -->
                        <text v-for="(w, wi) in pillWords" :key="'pw' + wi" :class="pillWordClass(w) + (pillLatinTight(w, wi) ? ' lyric-word-tight' : '')" :style="pillWordStyle(w)">{{ w.text }}</text>
                    </div>
                    <text v-if="pillTranslation" class="pill-translation">{{ pillTranslation }}</text>
                </div>
                <!-- [2.1.21] Line-level lyric: the SAME scrolling row, driven by
                     play progress, so a long line no longer ends in an
                     ellipsis. -->
                <div v-else-if="pillMode === 'text'" class="pill-words">
                    <div class="pill-words-row" :style="{ marginLeft: (-pillShift) + 'px' }">
                        <text class="now-pill-text now-pill-text-row">{{ pillText }}</text>
                    </div>
                </div>
                <text v-else class="now-pill-text">{{ nowPlayingLabel }}</text>
            </div>
            <image v-if="activeTab === 'search'" class="feed-icon" :src="require('../images/icons/close.png')" resize="contain" @click="clearSearch" />
            <image v-else class="feed-icon" :src="require('../images/icons/search.png')" resize="contain" @click="selectTab('search')" />
            <image class="feed-icon" :src="require('../images/icons/refresh.png')" resize="contain" @click="refreshFeed" />
        </div>

        <!-- Content band fades in on tab switch (`panelFade`); one node, opacity
             only, so no layout work happens per frame. -->
        <div :class="feedBodyClass()" :style="{ opacity: panelFade }" :key="'band' + tabEpoch">
            <!-- 推荐：每日推荐歌曲 — PenMusic's vertical song list. Each row is a
                 24vh tile (40px cover, 20px bold title, artist below, order on
                 the right); the currently-playing one is filled @accent-deep. -->
            <scroller class="row-scroller" scroll-direction="vertical" v-if="activeTab === 'daily' && feedMode === 'songs'">
                <div class="list-inner">
                    <!-- Editorial lead: the day's count, then the list. -->
                    <div class="hero" @click="playAllRecommended()">
                        <!-- PenMusic `.mf-card-head`: text column, then the action
                             pushed to the trailing edge with margin-left:auto. The
                             play button was absolutely positioned before, which the
                             runtime laid out in-flow and it grew to the card's full
                             height, pushing every song off screen. -->
                        <div class="hero-copy">
                            <text class="hero-kicker">TODAY</text>
                            <text class="hero-number">{{ recommendSongs.length }}</text>
                            <text class="hero-sub">首为你挑选</text>
                        </div>
                        <div class="hero-cta">
                            <image class="hero-cta-icon" :src="require('../images/icons/play.png')" resize="contain" />
                        </div>
                    </div>
                    <div class="srow" v-for="(song, index) in recommendSongs" :key="song.mid"
                         :class="isCurrent(song) ? 'srow-current' : ''"
                         @click="cardTap(song)" @longpress="cardHold(song)">
                        <image v-if="song.albumImg" class="song-cover" :src="song.albumImg" resize="cover" />
                        <div v-else class="song-cover song-cover-empty">
                            <image class="song-cover-icon" :src="require('../images/icons/music.png')" resize="contain" />
                        </div>
                        <div class="song-copy">
                            <text class="song-title" :class="isCurrent(song) ? 'song-title-current' : ''">{{ song.name }}</text>
                            <text class="song-artist">{{ song.singer }}</text>
                        </div>
                        <text class="song-order" :class="isCurrent(song) ? 'song-order-current' : ''">{{ isCurrent(song) ? '♪' : index + 1 }}</text>
                    </div>
                    <text class="feed-empty" v-if="recommendSongs.length === 0">{{ isLoading ? '正在加载...' : '暂无推荐歌曲' }}</text>
                    <div class="bottom-gap"></div>
                </div>
            </scroller>

            <!-- 推荐：个性化推荐歌单 — horizontal tiles (a collection is a cover,
                 so a wide card reads better than a list row here). -->
            <scroller class="tile-scroller" scroll-direction="horizontal" v-else-if="activeTab === 'daily' && feedMode === 'playlists'">
                <div class="tile" v-for="playlist in feedPlaylists" :key="'fp' + playlist.id" @click="openPlaylistPage(playlist)">
                    <image v-if="playlist.coverImgUrl" class="tile-cover" :src="playlist.coverImgUrl" resize="cover" />
                    <div v-else class="tile-cover tile-cover-empty">
                        <image class="tile-cover-icon" :src="require('../images/icons/queue_music.png')" resize="contain" />
                    </div>
                    <text class="tile-title">{{ playlist.name }}</text>
                    <text class="tile-sub">{{ playlist.trackCount }} 首</text>
                </div>
                <text class="feed-empty" v-if="feedPlaylists.length === 0">{{ isLoading ? '正在加载...' : '暂无推荐歌单' }}</text>
            </scroller>

            <!-- 推荐：私人 FM — the same PenMusic song rows as 每日推荐; the
                 scroll handler is what fetches more when the list runs out. -->
            <scroller class="row-scroller" scroll-direction="vertical" @scroll="handleFmScroll" v-else-if="activeTab === 'daily' && feedMode === 'fm'">
                <div class="list-inner">
                    <div class="srow" v-for="(song, index) in fmSongs" :key="'fm' + song.mid"
                         :class="isCurrent(song) ? 'srow-current' : ''" @click="openFmSong(song)">
                        <image v-if="song.albumImg" class="song-cover" :src="song.albumImg" resize="cover" />
                        <div v-else class="song-cover song-cover-empty">
                            <image class="song-cover-icon" :src="require('../images/icons/music.png')" resize="contain" />
                        </div>
                        <div class="song-copy">
                            <text class="song-title" :class="isCurrent(song) ? 'song-title-current' : ''">{{ song.name }}</text>
                            <text class="song-artist">{{ song.singer }}</text>
                        </div>
                        <text class="song-order" :class="isCurrent(song) ? 'song-order-current' : ''">{{ isCurrent(song) ? '♪' : index + 1 }}</text>
                    </div>
                    <text class="feed-empty" v-if="fmSongs.length === 0">正在加载私人 FM...</text>
                    <div class="bottom-gap"></div>
                </div>
            </scroller>

            <!-- 歌单：我的歌单 + 推荐歌单，都在本页 -->
            <scroller class="feed-scroller" scroll-direction="vertical" @scroll="handlePlaylistScroll" @loadmore="onPlaylistLoadMore" v-else-if="activeTab === 'playlists'">
                <div class="section-label-row">
                    <text class="section-label" v-if="userPlaylists.length > 0">我的歌单</text>
                    <div class="section-label-action" @click="openCreatePlaylist">
                        <text class="section-label-action-text">＋新建歌单</text>
                    </div>
                </div>
                <!-- Same card grid as the song lists, so every catalog page looks alike. -->
                <div class="song-row" v-for="(row, rowIndex) in userPlaylistRows()" :key="'upr' + rowIndex">
                    <div class="song-cell" v-for="playlist in row" :key="playlist.id" @click="playlistTap(playlist)" @longpress="playlistHold(playlist)">
                        <image v-if="playlist.coverImgUrl" class="song-cell-cover" :src="playlist.coverImgUrl" resize="cover" />
                        <div v-else class="song-cell-cover-empty">
                            <image class="song-cell-cover-icon" :src="require('../images/icons/queue_music.png')" resize="contain" />
                        </div>
                        <text class="song-cell-title">{{ playlist.name }}</text>
                        <text class="song-cell-sub">{{ playlist.trackCount }} 首</text>
                    </div>
                </div>
                <text class="section-label">推荐歌单</text>
                <div class="song-row" v-for="(row, rowIndex) in recommendPlaylistRows()" :key="'rpr' + rowIndex">
                    <div class="song-cell" v-for="playlist in row" :key="'r' + playlist.id" @click="playlistTap(playlist)" @longpress="playlistHold(playlist)">
                        <image v-if="playlist.coverImgUrl" class="song-cell-cover" :src="playlist.coverImgUrl" resize="cover" />
                        <div v-else class="song-cell-cover-empty">
                            <image class="song-cell-cover-icon" :src="require('../images/icons/queue_music.png')" resize="contain" />
                        </div>
                        <text class="song-cell-title">{{ playlist.name }}</text>
                        <text class="song-cell-sub">{{ playlist.trackCount }} 首</text>
                    </div>
                </div>
                <!-- Paging footer: `/personalized` keeps serving new blocks as the
                     list is scrolled, so the tab no longer dead-ends at a dozen cards. -->
                <text class="feed-empty" v-if="playlistLoadingMore">正在加载更多歌单...</text>
                <div class="bottom-gap"></div>
            </scroller>

            <!-- 搜索：same tab as the others. PenMusic online mode layout:
                 head (title) → .srcbar (input pill + type pills, the
                 `mf-srcbar` row) → results in the content band. -->
            <div class="search-panel" v-else-if="activeTab === 'search'">
                <!-- [FIX 2.1.4] The srcbar moved into the head row (see
                     `.srcbar-inline` above); the panel is now just the list. -->
                <!-- Idle (no keyword yet): one list of recent + hot keywords.
                     PenMusic shows the same thing for an empty filter — a single
                     column, nothing else. Each chip is tappable, so a search
                     needs no keyboard. -->
                <scroller class="search-list" scroll-direction="vertical" v-if="!searchKeyword">
                    <div class="hot-block" v-if="searchHistory.length">
                        <text class="hot-label">最近搜索</text>
                        <div class="hot-chips">
                            <div class="history-chip" v-for="kw in searchHistory" :key="'hs' + kw" @click="pickHistory(kw)"><text class="history-chip-text">{{ kw }}</text></div>
                            <div class="history-chip history-chip-clear" @click="clearSearchHistory"><text class="history-chip-text history-chip-text-dim">清除记录</text></div>
                        </div>
                    </div>
                    <!-- [FIXED] 1.0.85 — no v-if on this block. It was mounted
                         AFTER first paint (hotKeywords arrives async), and the
                         Falcon scroller's patch of a v-for inside a
                         conditionally-mounted block rendered the label but an
                         empty chip list. Always-mounted + data-driven instead. -->
                    <div class="hot-block" :class="hotKeywords.length ? '' : 'hot-block-empty'">
                        <text class="hot-label">热门搜索</text>
                        <div class="hot-chips">
                            <div class="history-chip" v-for="kw in hotKeywords" :key="'hot' + kw" @click="pickHistory(kw)"><text class="history-chip-text">{{ kw }}</text></div>
                        </div>
                    </div>
                    <div class="bottom-gap"></div>
                </scroller>
                <scroller class="search-list" scroll-direction="vertical" @scroll="handleSearchScroll" @loadmore="onSearchLoadMore" v-else-if="searchMode === 'song'">
                    <!-- [UI] Hint and history come FIRST. They used to sit after the
                         result rows, i.e. past the fold on an empty search, so the
                         page opened on a blank sheet with no visible way forward. -->
                    <!-- Only shown once a search came back empty: the idle page is
                         just the input row plus the 热门搜索 chips. -->
                    <div class="search-hint" v-if="searchKeyword && searchSongs.length === 0">
                        <text class="search-hint-title">{{ searchLoading ? '搜索中…' : '没有找到歌曲' }}</text>
                        <text class="search-hint-sub" v-if="!searchLoading">换个关键词试试，或点上方历史记录</text>
                    </div>
                    <!-- Home-feed style card grid: rows of 6, page scrolls down. -->
                    <div class="song-row" v-for="(row, rowIndex) in searchSongRows()" :key="'sr' + rowIndex">
                        <div class="song-cell" v-for="song in row" :key="'s' + song.mid" @click="cardTap(song)" @longpress="cardHold(song)">
                            <image v-if="song.albumImg" class="song-cell-cover" :src="song.albumImg" resize="cover" />
                            <div v-else class="song-cell-cover-empty">
                                <image class="song-cell-cover-icon" :src="require('../images/icons/music.png')" resize="contain" />
                            </div>
                            <text class="song-cell-title">{{ song.name }}</text>
                            <text class="song-cell-sub">{{ song.singer }}</text>
                        </div>
                    </div>
                    <text class="feed-empty" v-if="searchLoadingMore">加载中...</text>
                    <div class="bottom-gap"></div>
                </scroller>
                <scroller class="search-list" scroll-direction="vertical" @scroll="handleSearchScroll" @loadmore="onSearchLoadMore" v-else-if="searchMode === 'artist'">
                    <div class="search-hint" v-if="searchKeyword && searchArtists.length === 0">
                        <text class="search-hint-title">{{ searchLoading ? '搜索中…' : '没有找到歌手' }}</text>
                        <text class="search-hint-sub" v-if="!searchLoading">换个关键词试试</text>
                    </div>
                    <div class="row-item" v-for="artist in searchArtists" :key="'a' + artist.id" @click="openArtistPage(artist)">
                        <image v-if="artist.picUrl" class="row-cover row-cover-round" :src="artist.picUrl" resize="cover" />
                        <div v-else class="row-cover-empty row-cover-round">
                            <image class="row-cover-icon" :src="require('../images/icons/account_circle.png')" resize="contain" />
                        </div>
                        <div class="row-meta">
                            <text class="row-title">{{ artist.name }}</text>
                            <text class="row-desc">歌曲 {{ artist.musicSize }} · 专辑 {{ artist.albumSize }}</text>
                        </div>
                    </div>
                    <text class="feed-empty" v-if="searchLoadingMore">加载中...</text>
                    <div class="bottom-gap"></div>
                </scroller>
                <!-- 专辑: same 6-card grid as the other lists, so a searched
                     album opens the album page straight from the hub tab. -->
                <scroller class="search-list" scroll-direction="vertical" @scroll="handleSearchScroll" @loadmore="onSearchLoadMore" v-else>
                    <div class="search-hint" v-if="searchKeyword && searchAlbumList.length === 0">
                        <text class="search-hint-title">{{ searchLoading ? '搜索中…' : '没有找到专辑' }}</text>
                        <text class="search-hint-sub" v-if="!searchLoading">换个关键词试试</text>
                    </div>
                    <div class="song-row" v-for="(row, rowIndex) in searchAlbumRows()" :key="'al' + rowIndex">
                        <div class="song-cell" v-for="album in row" :key="'al' + album.id" @click="openAlbumPage(album)">
                            <image v-if="album.picUrl" class="song-cell-cover" :src="album.picUrl" resize="cover" />
                            <div v-else class="song-cell-cover-empty">
                                <image class="song-cell-cover-icon" :src="require('../images/icons/music.png')" resize="contain" />
                            </div>
                            <text class="song-cell-title">{{ album.name }}</text>
                            <text class="song-cell-sub">{{ album.artistName || '专辑' }}</text>
                        </div>
                    </div>
                    <text class="feed-empty" v-if="searchLoadingMore">加载中...</text>
                    <div class="bottom-gap"></div>
                </scroller>
            </div>

            <!-- 我的 — a scrollable page. It used to be a fixed, non-scrolling
                 panel holding one identity card and one row, so it was cramped
                 by construction and could not grow. -->
            <scroller class="mine-scroll" v-else scroll-direction="vertical">
                <div class="mine-inner">
                    <div class="mine-hero">
                        <image class="mine-avatar" :src="avatarUrl || require('../images/icons/account_circle.png')" resize="cover" />
                        <div class="mine-hero-text">
                            <text class="mine-name">{{ userDisplayName }}</text>
                            <text class="mine-hero-sub">{{ accountMeta }}</text>
                        </div>
                        <div class="mine-hero-btn" @click="openLoginPage"><text class="mine-hero-btn-text">{{ isLoggedIn ? '账号' : '登录' }}</text></div>
                    </div>

                    <div class="mine-stats">
                        <div class="mine-stat" @click="openLocalMusicPage">
                            <text class="mine-stat-num">{{ localSongs.length }}</text>
                            <text class="mine-stat-label">本地音乐</text>
                        </div>
                        <div class="mine-stat" @click="selectTab('playlists')">
                            <text class="mine-stat-num">{{ userPlaylists.length }}</text>
                            <text class="mine-stat-label">我的歌单</text>
                        </div>
                        <div class="mine-stat" @click="openFullscreenPlayer">
                            <text class="mine-stat-num">{{ queueLength }}</text>
                            <text class="mine-stat-label">播放队列</text>
                        </div>
                    </div>

                    <div class="mine-menu">
                        <div class="mine-row" @click="openLocalMusicPage">
                            <image class="mine-row-icon" :src="require('../images/icons/music.png')" resize="contain" />
                            <text class="mine-row-title">本地音乐</text>
                            <text class="mine-row-sub">{{ localSongs.length }} 首</text>
                            <text class="mine-row-go">›</text>
                        </div>
                        <!-- Listening history straight from the account, so it is
                             the same list the phone app shows. Only meaningful when
                             logged in: the record lives on the server. -->
                        <div class="mine-row" v-if="isLoggedIn" @click="openRecentPage">
                            <image class="mine-row-icon" :src="require('../images/icons/history.png')" resize="contain" />
                            <text class="mine-row-title">最近播放</text>
                            <text class="mine-row-sub">听歌历史</text>
                            <text class="mine-row-go">›</text>
                        </div>
                        <div class="mine-row" v-if="isLoggedIn" @click="openCloudPage">
                            <image class="mine-row-icon" :src="require('../images/icons/cloud.png')" resize="contain" />
                            <text class="mine-row-title">音乐云盘</text>
                            <text class="mine-row-sub">我的上传</text>
                            <text class="mine-row-go">›</text>
                        </div>
                        <div class="mine-row" @click="openDownloadsPage">
                            <image class="mine-row-icon" :src="require('../images/icons/queue_music.png')" resize="contain" />
                            <text class="mine-row-title">下载管理</text>
                            <text class="mine-row-sub">{{ downloadSummary }}</text>
                            <text class="mine-row-go">›</text>
                        </div>
                        <div class="mine-row" @click="openFullscreenPlayer">
                            <image class="mine-row-icon" :src="require('../images/icons/queue_music.png')" resize="contain" />
                            <text class="mine-row-title">播放队列</text>
                            <text class="mine-row-sub">{{ queueLength }} 首</text>
                            <text class="mine-row-go">›</text>
                        </div>
                        <div class="mine-row" @click="openSettingsPage">
                            <image class="mine-row-icon" :src="require('../images/icons/settings.png')" resize="contain" />
                            <text class="mine-row-title">设置</text>
                            <text class="mine-row-go">›</text>
                        </div>
                        <div class="mine-row" v-if="isLoggedIn" @click="logoutCurrent">
                            <image class="mine-row-icon" :src="require('../images/icons/account_circle.png')" resize="contain" />
                            <text class="mine-row-title">退出登录</text>
                            <text class="mine-row-go">›</text>
                        </div>
                        <div class="mine-row" v-else @click="askGuestMode">
                            <image class="mine-row-icon" :src="require('../images/icons/account_circle.png')" resize="contain" />
                            <text class="mine-row-title">游客模式</text>
                            <text class="mine-row-go">›</text>
                        </div>
                    </div>
                    <div class="bottom-gap"></div>
                </div>
            </scroller>
        </div>

        <!-- Logout confirmation. Rendered last so it sits above the tab bar
             (z-index in this runtime only orders absolutely positioned
             siblings that come after their background). -->
        <!-- Guest mode also overwrites the stored session. -->
        <div class="modal-mask" v-if="confirmGuest" @click="cancelGuestMode">
            <div class="modal-card" @click.stop="">
                <text class="modal-title">进入游客模式</text>
                <text class="modal-body">游客模式会替换当前登录状态，之后需要重新扫码登录。确定继续？</text>
                <div class="modal-actions">
                    <div class="modal-btn modal-cancel" @click="cancelGuestMode">
                        <text class="modal-btn-text">取消</text>
                    </div>
                    <div class="modal-btn modal-ok" @click="loginGuest">
                        <text class="modal-btn-text modal-ok-text">继续</text>
                    </div>
                </div>
            </div>
        </div>

        <div class="modal-mask" v-if="manageModalVisible" @click="closeManageModal">
            <div class="modal-card" @click.stop="">
                <text class="modal-title">{{ managePlaylist ? managePlaylist.name : '' }}</text>
                <div class="modal-actions" v-if="managePlaylist && isOwnPlaylist(managePlaylist)">
                    <div class="modal-btn modal-cancel" @click="closeManageModal">
                        <text class="modal-btn-text">取消</text>
                    </div>
                    <div class="modal-btn modal-ok" @click="renameFromManageModal">
                        <text class="modal-btn-text modal-ok-text">重命名</text>
                    </div>
                </div>
                <div class="modal-actions" v-if="managePlaylist && isOwnPlaylist(managePlaylist)">
                    <div :class="manageConfirmDelete ? 'modal-btn modal-ok' : 'modal-btn modal-cancel'" @click="confirmManageAction">
                        <text class="modal-btn-text">{{ manageConfirmDelete ? '再点确认删除' : '删除歌单' }}</text>
                    </div>
                </div>
                <div class="modal-actions" v-if="managePlaylist && !isOwnPlaylist(managePlaylist)">
                    <div class="modal-btn modal-cancel" @click="closeManageModal">
                        <text class="modal-btn-text">取消</text>
                    </div>
                    <div class="modal-btn modal-ok" @click="subscribeFromManageModal">
                        <text class="modal-btn-text modal-ok-text">收藏到我的歌单</text>
                    </div>
                </div>
            </div>
        </div>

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
    <!-- [1.0.98] OOBE：first-launch guided tour. Page-root overlay so it
         sits above everything (zIndex 10002 > play bar). -->
    <div class="oobe-mask" v-if="oobeStep >= 0" style="z-index: 10002">
        <div class="oobe-card">
            <text class="oobe-title">{{ oobeSteps[oobeStep].title }}</text>
            <text class="oobe-body">{{ oobeSteps[oobeStep].body }}</text>
            <!-- [1.0.101] OOBE carries real settings: tap-to-pick download
                 quality, and the current download directory shown read-only. -->
            <div class="oobe-opts" v-if="oobeSteps[oobeStep].kind === 'quality'">
                <div class="oobe-opt" v-for="q in oobeQualityOptions" :key="q.code"
                     :class="oobeQuality === q.code ? 'oobe-opt-on' : ''"
                     @click="pickOobeQuality(q)">
                    <text class="oobe-opt-name">{{ q.name }}</text>
                    <text class="oobe-opt-size">{{ q.size }}</text>
                </div>
            </div>
            <text class="oobe-dir" v-if="oobeSteps[oobeStep].kind === 'dir'">{{ oobeDir }}</text>
            <text class="oobe-step-ind">{{ (oobeStep + 1) + ' / ' + oobeSteps.length }}</text>
            <div class="oobe-actions">
                <text class="oobe-btn oobe-skip" @click="finishOobe()">跳过</text>
                <text class="oobe-btn oobe-next" @click="oobeNext()">{{ oobeStep === oobeSteps.length - 1 ? '开始使用' : '下一步' }}</text>
            </div>
        </div>
    </div>

    </div>
</template>

<style lang="less" scoped>
@import url('onlineMusic.less');
.oobe-mask {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    width: 100%;
    height: 100%;
    background-color: rgba(4, 7, 10, 0.86);
    display: flex;
    align-items: center;
    justify-content: center;
}
.oobe-card {
    /* [1.0.101] The pen screen is 960x266 phys / 840x233 design px. The first
     * version used home-page-scale paddings/fonts and the card was TALLER
     * than the screen (title clipped off the top, buttons at the edge).
     * Everything below is sized so the card fits 233 design px even on the
     * quality step (chips in one row). */
    width: 600px;
    background-color: #1c1c1e;
    border-radius: 8px;
    padding: 16px 22px;
}
.oobe-title {
    font-size: 24px;
    color: #1ed760;
    font-weight: bold;
    margin-bottom: 8px;
}
.oobe-body {
    font-size: 18px;
    color: #e8e8e8;
    line-height: 26px;
    margin-bottom: 8px;
}
/* [1.0.101] quality-setting chips inside the OOBE (方格风格, same grammar as
 * .history-chip but bigger — these are the first thing a new user taps). */
.oobe-opts {
    display: flex;
    flex-direction: row;
    flex-wrap: wrap;
    justify-content: flex-start;
    margin-bottom: 20px;
}
.oobe-opt {
    width: 130px;
    background-color: #232428;
    border-radius: 8px;
    padding: 8px 10px;
    margin-right: 8px;
}
.oobe-opt-on {
    background-color: #1ed760;
}
.oobe-opt-name {
    font-size: 18px;
    color: #e8e8e8;
}
.oobe-opt-on .oobe-opt-name {
    color: #101010;
    font-weight: bold;
}
.oobe-opt-size {
    font-size: 14px;
    color: #8a8a8a;
    margin-top: 2px;
}
.oobe-opt-on .oobe-opt-size {
    color: #0a3d1c;
}
.oobe-dir {
    font-size: 15px;
    color: #8a8a8a;
    background-color: #232428;
    border-radius: 8px;
    padding: 8px 12px;
    margin-bottom: 8px;
}
.oobe-step-ind {
    font-size: 15px;
    color: #8a8a8a;
    margin-bottom: 10px;
}
.oobe-actions {
    display: flex;
    flex-direction: row;
    justify-content: flex-end;
}
.oobe-btn {
    font-size: 18px;
    padding: 10px 22px;
    border-radius: 8px;
    margin-left: 12px;
}
.oobe-skip {
    color: #8a8a8a;
}
.oobe-next {
    color: #101010;
    background-color: #1ed760;
}
</style>

<script>
import onlineMusic from './onlineMusic';
export default onlineMusic;
</script>
