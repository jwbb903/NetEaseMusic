#!/usr/bin/env node
/**
 * [NetEaseMusic] Offline preview — renders a page's real `.vue` template with its
 * real `.less` styles at the device's logical size, then screenshots it with
 * headless Chromium.
 *
 * Why this exists: on this project the authoritative renderer is the pen itself
 * (`miniapp_cli capture`), but Falcon only mounts pages when the launcher opens
 * them, so a CLI round-trip cannot self-verify a UI change. Chromium is *not*
 * faithful for Falcon quirks (no flex `gap`, `translateY` becomes
 * `position:relative`, `border-radius` takes the min of a multi-value) — treat
 * this as a fast check for type scale, spacing, overflow and contrast, then
 * confirm on the device.
 *
 * Usage:
 *   node tools/preview.mjs onlineMusic --tab daily
 *   node tools/preview.mjs neteaseSongDetail
 *   node tools/preview.mjs onlineMusic --tab playlists --out /tmp/p.png
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const UI = path.join(HERE, '..', 'ui');
const PAGES = path.join(UI, 'src', 'pages');
const IMAGES = path.join(UI, 'src', 'images');

const argv = process.argv.slice(2);
const page = argv.find((a) => !a.startsWith('-')) || 'onlineMusic';
const argOf = (name, fallback) => {
    const i = argv.indexOf('--' + name);
    return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const tab = argOf('tab', '');
const out = argOf('out', `/tmp/preview-${page}${tab ? '-' + tab : ''}.png`);

const vuePath = path.join(PAGES, `${page}.vue`);
if (!fs.existsSync(vuePath)) {
    console.error('no such page:', vuePath);
    process.exit(1);
}
const vue = fs.readFileSync(vuePath, 'utf8');

/* ---------- styles: compile every less file the page imports ---------- */

const styleBlock = (vue.match(/<style[^>]*>([\s\S]*?)<\/style>/) || [])[1] || '';
const imported = [...styleBlock.matchAll(/@import\s+url\(['"]?([^'")]+)['"]?\)/g)].map((m) => m[1]);
const lessFiles = imported.length ? imported : [`${page}.less`];

let css = '';
for (const rel of lessFiles) {
    const abs = path.join(PAGES, rel);
    if (!fs.existsSync(abs)) continue;
    css += execFileSync(path.join(UI, 'node_modules', '.bin', 'lessc'), [abs], { encoding: 'utf8' });
}

// Falcon supports `max-lines`; browsers need the -webkit- clamp pair.
css = css.replace(/([^{}]+)\{([^{}]*max-lines:\s*(\d+)[^{}]*)\}/g, (m, sel, body, n) =>
    `${sel}{${body};-webkit-line-clamp:${n};display:-webkit-box;-webkit-box-orient:vertical;overflow:hidden}`);

/* ---------- template ---------- */

const rawTemplate = (vue.match(/<template>([\s\S]*)<\/template>/) || [])[1] || '';
let tpl = rawTemplate;

/** Expand `v-for="x in EXPR"` elements into N copies (N = 6) so rails and lists
 *  have enough children to show overflow/scrolling behaviour. */
function expandFor(src, times = 6) {
    for (;;) {
        const m = src.match(/<([a-zA-Z][\w-]*)((?:[^>"]|"[^"]*")*?)\sv-for="[^"]*"((?:[^>"]|"[^"]*")*?)>/);
        if (!m) return src;
        const [full, tag, pre, post] = m;
        const openEnd = m.index + full.length;
        // walk to the matching close tag, tracking nesting of the same tag
        let depth = 1;
        let i = openEnd;
        const openRe = new RegExp(`<${tag}\\b`, 'g');
        const closeRe = new RegExp(`</${tag}>`, 'g');
        let closeEnd = -1;
        while (depth > 0) {
            openRe.lastIndex = i;
            closeRe.lastIndex = i;
            const o = openRe.exec(src);
            const c = closeRe.exec(src);
            if (!c) return src;
            if (o && o.index < c.index) {
                depth++;
                i = o.index + 1;
            } else {
                depth--;
                i = c.index + c[0].length;
                if (depth === 0) closeEnd = i;
            }
        }
        const body = src.slice(openEnd, closeEnd - (tag.length + 3));
        const attrs = (pre + ' ' + post).replace(/\s+/g, ' ').trim();
        const one = `<${tag} ${attrs}>${body}</${tag}>`;
        src = src.slice(0, m.index) + one.repeat(times) + src.slice(closeEnd);
    }
}

/** Keep one branch of each `activeTab === '...'` chain (or all when --tab is
 *  unknown, which stacks the branches so every panel can be inspected). */
function selectTabBranches(src) {
    if (!tab) return src;
    const tagRe = /<([a-zA-Z][\w-]*)((?:[^>"]|"[^"]*")*?)v-(if|else-if)="([^"]*)"((?:[^>"]|"[^"]*")*)>/g;
    let outSrc = '';
    let cursor = 0;
    let m;
    while ((m = tagRe.exec(src))) {
        const cond = m[4];
        const want = (cond.match(/activeTab\s*===\s*'([^']+)'/) || [])[1];
        if (!want) continue;
        const start = m.index;
        const tag = m[1];
        const openEnd = m.index + m[0].length;
        // find matching close tag
        let depth = 1;
        let i = openEnd;
        let closeEnd = -1;
        const openRe = new RegExp(`<${tag}\\b`, 'g');
        const closeRe = new RegExp(`</${tag}>`, 'g');
        while (depth > 0) {
            openRe.lastIndex = i;
            closeRe.lastIndex = i;
            const o = openRe.exec(src);
            const c = closeRe.exec(src);
            if (!c) { depth = -1; break; }
            if (o && o.index < c.index) { depth++; i = o.index + 1; }
            else { depth--; i = c.index + c[0].length; if (depth === 0) closeEnd = i; }
        }
        if (closeEnd < 0) break;
        outSrc += src.slice(cursor, start);
        if (want === tab) outSrc += src.slice(start, closeEnd);
        cursor = closeEnd;
        tagRe.lastIndex = closeEnd;
    }
    outSrc += src.slice(cursor);
    return outSrc;
}

/** Sample text so `{{ }}` bindings do not collapse the layout. */
function sampleFor(expr) {
    const e = expr.trim();
    if (/trackCount/.test(e)) return '42';
    if (/singer|artist/.test(e)) return '周杰伦 / 示例歌手';
    if (/name$|title/.test(e)) return '夜曲 Nocturne 示例标题';
    if (/DisplayName/.test(e)) return '示例用户';
    if (/activeDownloadCount/.test(e)) return '3';
    if (/tabTitle/.test(e)) return '推荐';
    if (/searchLoading/.test(e)) return '搜索中...';
    return '示例';
}

/** Drop every `v-else` fallback branch: sample data always satisfies the
 *  `v-if`, so keeping both would stack the empty-state box under the real one
 *  and push the card title out of the 118px content region. */
function dropElse(src) {
    for (;;) {
        const m = src.match(/<([a-zA-Z][\w-]*)((?:[^>"]|"[^"]*")*?)\sv-else((?:[^>"]|"[^"]*")*?)>/);
        if (!m) return src;
        const tag = m[1];
        const openEnd = m.index + m[0].length;
        let depth = 1;
        let i = openEnd;
        let closeEnd = -1;
        const openRe = new RegExp(`<${tag}\\b`, 'g');
        const closeRe = new RegExp(`</${tag}>`, 'g');
        while (depth > 0) {
            openRe.lastIndex = i;
            closeRe.lastIndex = i;
            const o = openRe.exec(src);
            const c = closeRe.exec(src);
            if (!c) return src;
            if (o && o.index < c.index) { depth++; i = o.index + 1; }
            else { depth--; i = c.index + c[0].length; if (depth === 0) closeEnd = i; }
        }
        src = src.slice(0, m.index) + src.slice(closeEnd);
    }
}

tpl = expandFor(tpl);
tpl = dropElse(tpl);
tpl = selectTabBranches(tpl);

// element mapping: Falcon tag -> HTML tag
tpl = tpl
    .replace(/<scroller\b([^>]*)>/g, '<div$1>')
    .replace(/<\/scroller>/g, '</div>')
    .replace(/<text\b([^>]*)>/g, '<span$1>')
    .replace(/<\/text>/g, '</span>')
    .replace(/<hole\b([^>]*)>/g, '<div$1>')
    .replace(/<\/hole>/g, '</div>');

// remote / bound image sources -> neutral placeholder so boxes keep their size
const PLACEHOLDER =
    "data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='80' height='80'%3E%3Crect width='80' height='80' fill='%234a4a4a'/%3E%3C/svg%3E";
// require() paths are relative to the page directory (src/pages)
tpl = tpl.replace(/:src="require\('([^']+)'\)"/g, (_, p) => `src="file://${path.resolve(PAGES, p)}"`);
tpl = tpl.replace(/:src="[^"]*"/g, `src="${PLACEHOLDER}"`);

/** `:class` drives active/selected styling, so keep a best-effort class:
 *  `fooClass(x)` -> `foo`, quoted literals become extra classes. */
function classFromExpr(expr) {
    const literals = [...expr.matchAll(/'([\w-]+)'/g)].map((m) => m[1]);
    const call = expr.match(/([A-Za-z_$][\w$]*)\s*\(/);
    const base = call ? call[1].replace(/Class$/, '').replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()).replace(/^-/, '') : '';
    return [base, ...literals].filter(Boolean).join(' ');
}
tpl = tpl.replace(/:class="([^"]*)"/g, (m, expr) => {
    const cls = classFromExpr(expr);
    return cls ? `class="${cls}"` : '';
});

// bindings and control attributes that the browser does not understand
tpl = tpl
    .replace(/\{\{([^}]*)\}\}/g, (_, e) => sampleFor(e))
    .replace(/\s(v-if|v-else-if|v-else|v-for|:key|@click|@longpress|resize|scroll-direction|scrollbar|:style|scoped)="[^"]*"/g, '')
    .replace(/\sv-if(?![\w-])/g, '')
    .replace(/\sv-else(?![\w-])/g, '')
    .replace(/\sscroll-direction(?![\w-])/g, '');

const html = `<!doctype html>
<html><head><meta charset="utf-8">
<style>
  /* Falcon/HaaS approximations: views are column flex containers by default,
     text is a block, and there is no CSS reset supplied by the runtime. */
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: 840px; height: 234px; overflow: hidden; background: #000; }
  /* Falcon text defaults to white; mirror that so a missing class shows up as
     "wrong size" rather than "invisible". */
  body { color: #f2f2f2; font-family: "Noto Sans CJK SC", "WenQuanYi Zen Hei", sans-serif; }
  div { display: flex; flex-direction: column; }
  span { display: block; }
  img { display: block; }
  ${css}
</style></head>
<body>${tpl}</body></html>`;

const htmlPath = `/tmp/preview-${page}${tab ? '-' + tab : ''}.html`;
fs.writeFileSync(htmlPath, html);

execFileSync('chromium', [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--hide-scrollbars',
    '--force-device-scale-factor=2',
    '--window-size=840,234',
    `--screenshot=${out}`,
    `file://${htmlPath}`
], { stdio: 'ignore' });

console.log(`${out}  (${htmlPath}, ${lessFiles.join(', ')})`);
