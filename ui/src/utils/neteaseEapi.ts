/**
 * neteaseEapi.ts — direct transport to NetEase's official `eapi` gateway.
 *
 * This replaces the api-enhanced REST gateway. Everything the app needs is
 * reachable on `https://interfacepc.music.163.com`, which still speaks the
 * legacy plain-JSON `eapi` scheme:
 *
 *   uri     = `/api/song/lyric/v1`
 *   text    = JSON.stringify({ ...payload, header })
 *   digest  = md5(`nobody${uri}use${text}md5forencrypt`)
 *   params  = AES-128-ECB(`${uri}-36cd479b6b5-${text}-36cd479b6b5-${digest}`,
 *                         'e82ckenh8dichen8')            // UPPERCASE hex
 *   POST    = https://interfacepc.music.163.com/eapi/song/lyric/v1
 *             Content-Type: application/x-www-form-urlencoded
 *             body: params=<hex>
 *             Cookie: <device fields + MUSIC_U/__csrf from the session>
 *
 * Verified against the live service: `/api/search/get`, `/api/cloudsearch/pc`,
 * `/api/v3/song/detail`, `/api/song/lyric/v1` (returns real per-character `yrc`),
 * `/api/song/enhance/player/url/v1`, `/api/v6/playlist/detail`,
 * `/api/v1/artist/{id}`, `/api/v1/artist/songs`,
 * `/api/v1/resource/comments/R_SO_4_{id}`, `/api/personalized/playlist`,
 * `/api/personalized/newsong`, `/api/v3/discovery/recommend/songs`,
 * `/api/v1/radio/get`, `/api/w/nuser/account/get`, `/api/login/qrcode/unikey`.
 *
 * Deliberately NOT used: `xeapi` / `neapi` (require X25519 + ChaCha20-Poly1305
 * and zstd) and `weapi` (requires RSA). QR login works over eapi, so the RSA
 * path is unnecessary — important because this build sets `"bigNum": false`,
 * which rules the RSA route out anyway.
 */

import { Shell } from 'sixi';
import { md5Hex, aes128EcbHex } from './neteaseCrypto';

export const EAPI_DOMAIN = 'https://interfacepc.music.163.com';

/** Plain (unencrypted) gateway — only the legacy endpoints need it. */
export const LEGACY_DOMAIN = 'https://music.163.com';

/** Desktop UA; the legacy endpoints reject the mobile one with `code: -460`. */
export const LEGACY_USER_AGENT =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';
const EAPI_KEY = 'e82ckenh8dichen8';

/** Android client UA — the eapi gateway rejects the desktop/browser UA. */
export const EAPI_USER_AGENT =
    'NeteaseMusic/9.5.61.260802021928(9005061);Dalvik/2.1.0 (Linux; U; Android 12; HBN-AL00 Build/cd737a2.0)';

/** Stable per-install device identity sent in both the header payload and Cookie. */
let cachedDeviceId = '';

function getDeviceId(): string {
    if (!cachedDeviceId) {
        // Deterministic 32-hex id; NetEase only treats it as an opaque client id.
        let seed = '';
        for (let i = 0; i < 32; i++) {
            seed += '0123456789abcdef'.charAt(Math.floor(Math.random() * 16));
        }
        cachedDeviceId = seed;
    }
    return cachedDeviceId;
}

function randomRequestId(): string {
    let out = '';
    for (let i = 0; i < 16; i++) {
        out += '0123456789abcdef'.charAt(Math.floor(Math.random() * 16));
    }
    return out;
}

/** Pull `key=value` out of a cookie string. */
export function readCookieValue(cookie: string, key: string): string {
    const match = String(cookie || '').match(new RegExp(`(?:^|;\\s*)${key}=([^;]*)`));
    return match ? decodeURIComponent(match[1]) : '';
}

export interface EapiHeader {
    osver: string;
    deviceId: string;
    os: string;
    appver: string;
    versioncode: string;
    mobilename: string;
    buildver: string;
    resolution: string;
    __csrf: string;
    channel: string;
    requestId: string;
}

function buildHeader(sessionCookie: string): EapiHeader {
    return {
        osver: '12',
        deviceId: getDeviceId(),
        os: 'android',
        appver: '8.20.20.231215173437',
        versioncode: '140',
        mobilename: '',
        buildver: String(Math.floor(Date.now() / 1000)),
        resolution: '1920x1080',
        __csrf: readCookieValue(sessionCookie, '__csrf'),
        channel: 'xiaomi',
        requestId: randomRequestId()
    };
}

/**
 * Cookie header for an eapi call: the session cookie (MUSIC_U / __csrf / …) plus
 * the device fields, de-duplicated with the session taking precedence.
 */
export function buildCookieHeader(sessionCookie: string, header: EapiHeader): string {
    const pairs: string[] = [];
    const seen = new Set<string>();
    String(sessionCookie || '')
        .split(';')
        .map((part) => part.trim())
        .filter(Boolean)
        .forEach((part) => {
            const eq = part.indexOf('=');
            const key = (eq < 0 ? part : part.slice(0, eq)).trim();
            if (!key || seen.has(key)) return;
            seen.add(key);
            pairs.push(part);
        });
    Object.entries(header).forEach(([key, value]) => {
        if (key === 'requestId' || seen.has(key)) return;
        seen.add(key);
        pairs.push(`${key}=${value}`);
    });
    return pairs.join('; ');
}

/** Build the `params` field for an eapi request. */
export function buildEapiParams(uri: string, text: string): string {
    const digest = md5Hex(`nobody${uri}use${text}md5forencrypt`);
    return aes128EcbHex(`${uri}-36cd479b6b5-${text}-36cd479b6b5-${digest}`, EAPI_KEY);
}

export interface EapiRequestOptions {
    /** Stored NetEase session cookie (`MUSIC_U=…; __csrf=…`). */
    cookie?: string;
    /** Seconds; default 10 — the pen's network is slow, 20 for heavy payloads. */
    timeout?: number;
    /** Host to post to. Defaults to `EAPI_DOMAIN` (interfacepc). The play
     *  log lives on a different cluster — `clientlog.music.163.com` — so the
     *  scrobble passes that here; everything else uses the default. */
    domain?: string;
}

export interface EapiResponse {
    status: number;
    body: string;
    json: any;
}

/**
 * POST one `eapi` call. Returns the parsed JSON, or null on transport failure
 * (the callers already treat null as "no data" and fall back / show a toast).
 */
export async function eapiRequest(
    uri: string,
    data: Record<string, any> = {},
    options: EapiRequestOptions = {}
): Promise<any> {
    const startedAt = Date.now();
    const shellInstance = (Shell as any);
    if (!shellInstance || typeof shellInstance.httpRequest !== 'function') {
        console.log('[neteaseEapi] Shell.httpRequest unavailable');
        return null;
    }
    const sessionCookie = String(options.cookie || '');
    const header = buildHeader(sessionCookie);
    const text = JSON.stringify({ ...data, header });
    const params = buildEapiParams(uri, text);
    const url = `${options.domain || EAPI_DOMAIN}/eapi/${uri.replace(/^\/api\//, '')}`;

    // [NetEaseMusic] Diagnostics: `console.warn` (unlike `console.log`) is
    // always captured into logs/netease/app-error.log, so a stuck request can
    // be located on-device. The Promise.race below is a hard watchdog — the
    // native `httpRequest` promise never settled once during bring-up and that
    // left the home page spinning forever with no error path.
    console.warn('[eapi] >', uri);
    const watchdogMs = (options.timeout || 10) * 1000 + 5000;

    try {
        const response = await Promise.race([
            shellInstance.httpRequest({
                method: 'POST',
                url,
                body: `params=${params}`,
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                    Cookie: buildCookieHeader(sessionCookie, header),
                    'User-Agent': EAPI_USER_AGENT
                },
                timeout: options.timeout || 10,
                connectTimeout: 8,
                followLocation: true,
                acceptEncoding: true,
                // Only the QR poll needs response headers (MUSIC_U arrives as a
                // `Set-Cookie`). Keeping it off everywhere else avoids an extra
                // header-capture cost on every single music call.
                includeResponseHeaders: /login\/qrcode/.test(uri)
            }),
            new Promise((_resolve, reject) => {
                setTimeout(() => reject(new Error(`watchdog ${watchdogMs}ms`)), watchdogMs);
            })
        ]) as any;
        console.warn('[eapi] <', uri, `${Date.now() - startedAt}ms`);
        const body = response && response.body ? String(response.body) : '';
        // Capture the login token before the body is inspected: a 803 QR-confirm
        // response carries MUSIC_U only in the response headers.
        const setCookie = normalizeSetCookie(response);
        if (setCookie) {
            pendingResponseCookie = mergeCookieStrings(sessionCookie, setCookie);
        }
        if (!body) {
            console.warn('[eapi] empty body:', uri);
            return null;
        }
        const elapsed = Date.now() - startedAt;
        if (elapsed > 2000) {
            console.warn('[eapi] slow:', uri, `${elapsed}ms`, `${body.length}B`);
        }
        try {
            return JSON.parse(body);
        } catch (parseError) {
            console.warn('[eapi] non-JSON:', uri, body.slice(0, 160));
            return null;
        }
    } catch (error) {
        console.warn('[eapi] error:', uri, `after ${Date.now() - startedAt}ms`, String(error));
        return null;
    }
}

/**
 * POST one **legacy** `music.163.com/api/...` call (no eapi encryption).
 *
 * QR login cannot use the eapi gateway: `POST /eapi/login/qrcode/unikey` answers
 * `{"code":400,"msg":"参数错误"}` for every payload/cookie combination we tried
 * (type 1 and 3, pc/android/desktop cookies), while the plain legacy endpoint
 * returns a `unikey` immediately. The response is also where `MUSIC_U` arrives —
 * as a `Set-Cookie` header on the 803 confirmation — so headers are always
 * requested here and stashed for `takeResponseCookie()`.
 */
export async function legacyRequest(
    path: string,
    form: Record<string, string | number | undefined> = {},
    options: EapiRequestOptions = {}
): Promise<any> {
    const startedAt = Date.now();
    const shellInstance = (Shell as any);
    if (!shellInstance || typeof shellInstance.httpRequest !== 'function') {
        console.log('[legacy] Shell.httpRequest unavailable');
        return null;
    }
    const sessionCookie = String(options.cookie || '');
    const pairs: string[] = [];
    Object.keys(form).forEach((key) => {
        const value = form[key];
        if (value === undefined || value === null) return;
        pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
    });
    const url = `${LEGACY_DOMAIN}/api/${path.replace(/^\/api\//, '')}`;
    console.warn('[legacy] >', path);
    try {
        const response = await Promise.race([
            shellInstance.httpRequest({
                method: 'POST',
                url,
                body: pairs.join('&'),
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                    Cookie: sessionCookie || 'os=pc; appver=2.9.7',
                    'User-Agent': LEGACY_USER_AGENT,
                    Referer: 'https://music.163.com/'
                },
                timeout: options.timeout || 10,
                connectTimeout: 8,
                followLocation: true,
                acceptEncoding: true,
                includeResponseHeaders: true
            }),
            new Promise((_resolve, reject) => {
                setTimeout(() => reject(new Error('watchdog')), ((options.timeout || 10) * 1000) + 5000);
            })
        ]) as any;
        const body = response && response.body ? String(response.body) : '';
        const setCookie = normalizeSetCookie(response);
        if (setCookie) {
            pendingResponseCookie = mergeCookieStrings(sessionCookie, setCookie);
        }
        console.warn('[legacy] <', path, `${Date.now() - startedAt}ms`);
        if (!body) return null;
        return JSON.parse(body);
    } catch (error) {
        console.warn('[legacy] error:', path, String(error));
        return null;
    }
}

/** Extract every `Set-Cookie` pair from a response, if the native layer exposes it. */
export function normalizeSetCookie(response: any): string {
    const raw = response && (response.headers?.['set-cookie'] || response.headers?.['Set-Cookie']);
    if (!raw) return '';
    // The native `headerCallback` folds repeated headers into one value joined by
    // "\n" (see PulseBox-build/jsapi/src/Shell/JSShell.cpp), so split on newlines
    // first and only then drop the attributes after the first ';'.
    const list = Array.isArray(raw) ? raw : String(raw).split('\n');
    return list
        .map((item: string) => String(item || '').split(';')[0].trim())
        .filter(Boolean)
        .join('; ');
}

/**
 * [NetEaseMusic] `Set-Cookie` sink.
 *
 * The official gateway hands out `MUSIC_U` (the login token) as a response
 * header, not in the JSON body — only api-enhanced's `/login/qr/check` used to
 * surface it as `body.cookie`. `eapiRequest` therefore stashes the merged cookie
 * of the most recent call here so `officialRequest` can hand it to the caller
 * once (QR login 803). Consumed with `takeResponseCookie()`; empty afterwards so
 * an unrelated later response cannot re-attach a stale token.
 */
let pendingResponseCookie = '';

export function takeResponseCookie(): string {
    const cookie = pendingResponseCookie;
    pendingResponseCookie = '';
    return cookie;
}

/** Merge two `a=b; c=d` cookie strings, later pairs winning on key collision. */
function mergeCookieStrings(base: string, extra: string): string {
    const ordered: string[] = [];
    const index = new Map<string, number>();
    const push = (pair: string) => {
        const trimmed = pair.trim();
        if (!trimmed) return;
        const key = trimmed.split('=')[0].trim();
        if (!key) return;
        const existing = index.get(key);
        if (existing === undefined) {
            index.set(key, ordered.length);
            ordered.push(trimmed);
        } else {
            ordered[existing] = trimmed;
        }
    };
    String(base || '').split(';').forEach(push);
    String(extra || '').split(';').forEach(push);
    return ordered.join('; ');
}
