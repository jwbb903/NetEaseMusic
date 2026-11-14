/**
 * [NetEaseMusic] Tiny cross-page UI intent store.
 *
 * The bottom tab bar lives on every page, but Falcon has no "pop to page"
 * primitive: returning to the hub always goes through `navTo('onlineMusic')`
 * (see LoliAPP/docs/falcon/bixia-qq/Falcon生命周期与路由.md — "页面返回桌面用
 * navTo('desktop')"). Passing the wanted tab through the page params works for
 * the first hop, but the hub is also reached by other paths, so the intent is
 * parked here and consumed once by the hub.
 */
export type HubTab = 'daily' | 'playlists' | 'search' | 'mine';

let pendingTab: HubTab | null = null;

export function setPendingTab(tab: HubTab) {
    pendingTab = tab;
}

export function takePendingTab(): HubTab | null {
    const tab = pendingTab;
    pendingTab = null;
    return tab;
}

/** Bottom-bar destinations, shared by every page that renders the bar. */
export const HUB_TABS: Array<{ tab: HubTab; label: string }> = [
    { tab: 'daily', label: '推荐' },
    { tab: 'playlists', label: '歌单' },
    { tab: 'search', label: '搜索' },
    { tab: 'mine', label: '我的' }
];

export function goHub(tab: HubTab) {
    $falcon.navTo('onlineMusic', { tab });
}
