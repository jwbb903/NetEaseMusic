/**
 * qrPng.ts — rasterise a QR module matrix into a Base64 PNG data URI.
 *
 * `<image>` in Falcon accepts a Base64 `src` directly (see
 * `LoliAPP/docs/falcon/official/app/ui/image.md`), so the QR can be displayed
 * without touching the filesystem: no `busybox base64`, no temp files, no
 * external QR service.
 *
 * The encoder emits a greyscale (colour type 0) PNG whose IDAT is a **stored**
 * (uncompressed) deflate stream. A real Huffman/deflate pass would be smaller,
 * but a QR at 2 px per module is ~4 KB of raw scanlines — well under any
 * practical binding size — and stored blocks keep this module dependency-free
 * (no zlib in the pen runtime). CRCs and the Adler-32 trailer are computed here.
 */

import type { QrCode } from './qrCode';

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function base64Encode(bytes: number[]): string {
    let output = '';
    for (let i = 0; i < bytes.length; i += 3) {
        const b0 = bytes[i];
        const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
        const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
        output += BASE64_ALPHABET[b0 >> 2];
        output += BASE64_ALPHABET[((b0 & 0x03) << 4) | (b1 >> 4)];
        output += i + 1 < bytes.length ? BASE64_ALPHABET[((b1 & 0x0f) << 2) | (b2 >> 6)] : '=';
        output += i + 2 < bytes.length ? BASE64_ALPHABET[b2 & 0x3f] : '=';
    }
    return output;
}

const CRC_TABLE: number[] = (() => {
    const table: number[] = [];
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) {
            c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        }
        table.push(c >>> 0);
    }
    return table;
})();

function crc32(bytes: number[]): number {
    let crc = 0xffffffff;
    for (const byte of bytes) {
        crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
}

function adler32(bytes: number[]): number {
    let a = 1;
    let b = 0;
    for (const byte of bytes) {
        a = (a + byte) % 65521;
        b = (b + a) % 65521;
    }
    return ((b << 16) | a) >>> 0;
}

function u32(value: number): number[] {
    return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
}

function chunk(type: string, data: number[]): number[] {
    const typeBytes = [type.charCodeAt(0), type.charCodeAt(1), type.charCodeAt(2), type.charCodeAt(3)];
    const body = typeBytes.concat(data);
    return u32(data.length).concat(body, u32(crc32(body)));
}

/** Wrap raw bytes in a zlib container using stored deflate blocks. */
function zlibStore(raw: number[]): number[] {
    const out: number[] = [0x78, 0x01];
    let offset = 0;
    do {
        const length = Math.min(raw.length - offset, 65535);
        const final = offset + length >= raw.length ? 1 : 0;
        out.push(final);
        out.push(length & 0xff, (length >>> 8) & 0xff);
        const nlen = ~length & 0xffff;
        out.push(nlen & 0xff, (nlen >>> 8) & 0xff);
        for (let i = 0; i < length; i++) out.push(raw[offset + i]);
        offset += length;
    } while (offset < raw.length);
    out.push(...u32(adler32(raw)));
    return out;
}

/**
 * Build a Base64 `data:image/png;base64,…` URI for `code`.
 *
 * @param scale      pixels per module (2 keeps the string small and still sharp)
 * @param quietZone  light border in modules (spec requires >= 4)
 */
export function qrToDataUri(code: QrCode, scale = 2, quietZone = 4): string {
    const moduleCount = code.size + quietZone * 2;
    const dimension = moduleCount * scale;

    // Raw scanlines: one filter byte (0 = None) then one greyscale byte per pixel.
    const raw: number[] = [];
    for (let y = 0; y < dimension; y++) {
        raw.push(0);
        const moduleY = Math.floor(y / scale) - quietZone;
        for (let x = 0; x < dimension; x++) {
            const moduleX = Math.floor(x / scale) - quietZone;
            let dark = false;
            if (moduleY >= 0 && moduleY < code.size && moduleX >= 0 && moduleX < code.size) {
                dark = code.modules[moduleY][moduleX];
            }
            raw.push(dark ? 0x00 : 0xff);
        }
    }

    const ihdr = u32(dimension)
        .concat(u32(dimension))
        .concat([8, 0, 0, 0, 0]); // 8-bit greyscale, deflate, adaptive filter, no interlace

    const png: number[] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    png.push(...chunk('IHDR', ihdr));
    png.push(...chunk('IDAT', zlibStore(raw)));
    png.push(...chunk('IEND', []));

    return 'data:image/png;base64,' + base64Encode(png);
}
