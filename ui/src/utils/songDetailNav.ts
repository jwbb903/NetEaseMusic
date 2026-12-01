/**
 * Pending song-detail navigation payload.
 *
 * [PENMUSIC-PORT] Fix for "opening another song still shows the old song":
 * Falcon reuses an existing page instance on `navTo` and does NOT reliably
 * update `$page.options` for the re-entry, so `neteaseSongDetail.onShow()`
 * could keep reading the FIRST navigation's id forever. Instead of depending
 * on framework internals, every caller now deposits the payload here BEFORE
 * navigating; the page reads this store first in `onShow` and falls back to
 * options. A module singleton travels across pages in the same QuickJS
 * runtime (same mechanism as `musicPlayer`).
 *
 * Also carries `autoPlay` (PenMusic behaviour: tapping a song in a list opens
 * its detail page AND starts playback — no second tap on 播放).
 */
export interface PendingSongDetail {
    id?: string | number;
    mid?: string | number;
    name?: string;
    singer?: string;
    album?: string;
    cover?: string;
    duration?: number | string;
    fee?: number;
    contextType?: string;
    contextId?: string | number;
    contextName?: string;
    contextKeyword?: string;
    contextSongs?: any[];
    autoPlay?: boolean;
}

let pending: PendingSongDetail | null = null;

/** Deposited by a caller right before `$falcon.navTo('neteaseSongDetail', …)`. */
export function setPendingSongDetail(payload: PendingSongDetail): void {
    pending = payload || null;
}

/** Consumed by the detail page. Returns and CLEARS the deposit (one-shot). */
export function takePendingSongDetail(): PendingSongDetail | null {
    const value = pending;
    pending = null;
    return value;
}
