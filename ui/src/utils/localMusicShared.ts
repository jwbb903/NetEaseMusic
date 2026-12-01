/**
 * Shared helpers for local-music scanning. Used by `localMusicIndex.ts`
 * (startup scan) and the local-music page; kept here so both sides parse
 * paths and covers identically.
 */

export const AUDIO_EXT = /\.(mp3|flac|wav|m4a|aac|ogg|opus|ape)$/i;
export const IMAGE_EXT = /\.(jpg|jpeg|png|webp)$/i;
export const META_EXT = /\.json$/i;

export function stripExtension(path: string): string {
    const slash = path.lastIndexOf('/');
    const dot = path.lastIndexOf('.');
    return dot > slash ? path.substring(0, dot) : path;
}

/** `<image src>` needs a URL, not a bare path.
 *
 *  Falcon resolves `http(s)://`, `file://` and `data:`; a plain `/userdisk/...`
 *  string renders as an empty box with no error (LoliAPP's `qqbot.js` prefixes
 *  `file://` for exactly this reason). Sidecars may store a remote cover URL
 *  instead of a local file, so only bare paths get the prefix. */
export function imageSrc(raw: string): string {
    const value = String(raw || '').trim();
    if (!value) return '';
    if (/^(https?:\/\/|file:\/\/|data:|res:\/\/)/i.test(value)) return value;
    return 'file://' + value;
}
