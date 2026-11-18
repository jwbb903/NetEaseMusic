/**
 * [NetEaseMusic] Shared list layout helpers.
 *
 * Falcon's `<scroller>` has no `display:grid` and no `flex-wrap`, so a card grid
 * has to be built as explicit rows. `chunkRows()` does the grouping and the
 * templates render `v-for` rows of `v-for` cells — that keeps the home feed's
 * card style (big cover + two title lines) while the page scrolls vertically.
 */

/** Cards per row. 8 * 84 + 7 * 12 + 2 * 16 padding = 788 <= 840 design px.
 *
 * Six 124px cards were 836px wide, which forced a 122px cover: with the 38px
 * title bar and a 48px tab bar only ~186px of height is left, so a row of
 * 122px covers pushed the title and play-count completely under the tab bar.
 * 84px covers fit a full row (cover + title + count = 124px) in that band. */
export const GRID_COLUMNS = 8;

/** Columns for the **album/playlist/artist** lists, whose cells are 118–128px
 *  wide (cover + two text lines), not the home feed's 84px cards.
 *
 *  `chunkRows()` defaults to `GRID_COLUMNS`, and reusing that default on these
 *  pages put 8 × ~134px = 1072px of cells into an 840px canvas: every row ran
 *  off the right edge and the page looked like it "overflowed the screen".
 *  6 × 134 + 2 × 16 padding = 836 <= 840. */
export const LIST_COLUMNS = 6;

export function chunkRowsFor<T>(items: T[]): T[][] {
    return chunkRows(items, LIST_COLUMNS);
}

export function chunkRows<T>(items: T[], columns: number = GRID_COLUMNS): T[][] {
    const rows: T[][] = [];
    if (!Array.isArray(items) || items.length === 0) {
        return rows;
    }
    const width = columns > 0 ? columns : GRID_COLUMNS;
    for (let index = 0; index < items.length; index += width) {
        rows.push(items.slice(index, index + width));
    }
    return rows;
}

/**
 * "Has the user scrolled close enough to the bottom to load more?"
 *
 * The official Falcon docs (`docs/falcon/official/app/ui/scroller.md`) define the
 * `scroll` event as carrying only `contentSize` and `contentOffset` — there is no
 * `layoutMeasurement` and no `height`, so a distance-to-bottom test MUST be given
 * the viewport height from the page layout instead of reading it off the event.
 * Passing `0` for `viewportHeight` only makes the check stricter, which is why
 * every caller supplies the real band height.
 */
export function reachedListEnd(
    event: any,
    viewportSize: number,
    threshold: number = 160,
    axis: 'y' | 'x' = 'y'
): boolean {
    const horizontal = axis === 'x';
    const offset = horizontal
        ? Number(event?.contentOffset?.x || event?.offsetX || 0)
        : Number(event?.contentOffset?.y || event?.offsetY || 0);
    const contentSize = horizontal
        ? Number(event?.contentSize?.width || event?.contentWidth || 0)
        : Number(event?.contentSize?.height || event?.contentHeight || 0);
    const fromEvent = horizontal
        ? Number(event?.layoutMeasurement?.width || event?.width || 0)
        : Number(event?.layoutMeasurement?.height || event?.height || 0);
    const view = fromEvent > 0 ? fromEvent : Number(viewportSize || 0);
    if (!contentSize || !view) {
        return false;
    }
    return contentSize - (offset + view) <= threshold;
}
