/**
 * neteaseCrypto.ts — minimal MD5 + AES-128-ECB, pure TypeScript.
 *
 * Why hand-rolled: the miniapp runs on QuickJS 2020-07-05 inside the Pen and
 * has NO `crypto` / `crypto.subtle` / `createCipheriv`, and we refuse to ship a
 * gateway dependency just to encrypt two payloads. NetEase's `eapi` scheme only
 * needs:
 *
 *   digest  = md5(`nobody${uri}use${json}md5forencrypt`)        // lowercase hex
 *   payload = `${uri}-36cd479b6b5-${json}-36cd479b6b5-${digest}`
 *   params  = AES-128-ECB(PKCS7(payload), 'e82ckenh8dichen8')   // UPPERCASE hex
 *
 * Both primitives are implemented from the specifications (RFC 1321, FIPS-197)
 * and are verified byte-for-byte against Node's `crypto` in
 * `tools/verify_netease_crypto.mjs`.
 *
 * Only encryption is needed: eapi responses come back as plain JSON unless the
 * caller opts into `e_r` compressed responses, which this app never does.
 */

// ---------------------------------------------------------------------------
// MD5 (RFC 1321)
// ---------------------------------------------------------------------------

const MD5_S = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21
];

// K[i] = floor(abs(sin(i + 1)) * 2^32)
const MD5_K = [
    0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
    0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
    0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
    0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
    0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
    0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
    0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
    0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391
];

/** UTF-8 encode without relying on TextEncoder (QuickJS lacks it). */
export function utf8Bytes(text: string): Uint8Array {
    const out: number[] = [];
    for (let i = 0; i < text.length; i++) {
        let code = text.charCodeAt(i);
        // Lone surrogates (歌词里偶尔出现) collapse to U+FFFD, matching Node.
        if (code >= 0xd800 && code <= 0xdbff) {
            const next = text.charCodeAt(i + 1);
            if (next >= 0xdc00 && next <= 0xdfff) {
                code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
                i++;
            } else {
                code = 0xfffd;
            }
        } else if (code >= 0xdc00 && code <= 0xdfff) {
            code = 0xfffd;
        }
        if (code < 0x80) {
            out.push(code);
        } else if (code < 0x800) {
            out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
        } else if (code < 0x10000) {
            out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
        } else {
            out.push(
                0xf0 | (code >> 18),
                0x80 | ((code >> 12) & 0x3f),
                0x80 | ((code >> 6) & 0x3f),
                0x80 | (code & 0x3f)
            );
        }
    }
    return Uint8Array.from(out);
}

/** MD5 digest as lowercase hex (NetEase requires lowercase for the digest). */
export function md5Hex(text: string): string {
    const input = utf8Bytes(text);
    const bitLength = input.length * 8;
    // Pad to 64-byte blocks: 0x80, zeros, then 64-bit little-endian length.
    const paddedLength = (((input.length + 8) >> 6) + 1) << 6;
    const buffer = new Uint8Array(paddedLength);
    buffer.set(input);
    buffer[input.length] = 0x80;
    // Length is written as two little-endian 32-bit words. `bitLength` stays well
    // under 2^53 in practice (lyric payloads are < 100 KB), so the high word is
    // computed by division instead of bit shifting.
    const low = bitLength >>> 0;
    const high = Math.floor(bitLength / 0x100000000) >>> 0;
    buffer[paddedLength - 8] = low & 0xff;
    buffer[paddedLength - 7] = (low >>> 8) & 0xff;
    buffer[paddedLength - 6] = (low >>> 16) & 0xff;
    buffer[paddedLength - 5] = (low >>> 24) & 0xff;
    buffer[paddedLength - 4] = high & 0xff;
    buffer[paddedLength - 3] = (high >>> 8) & 0xff;
    buffer[paddedLength - 2] = (high >>> 16) & 0xff;
    buffer[paddedLength - 1] = (high >>> 24) & 0xff;

    let a0 = 0x67452301;
    let b0 = 0xefcdab89;
    let c0 = 0x98badcfe;
    let d0 = 0x10325476;

    const M = new Array<number>(16);
    for (let offset = 0; offset < paddedLength; offset += 64) {
        for (let i = 0; i < 16; i++) {
            const p = offset + i * 4;
            M[i] = buffer[p] | (buffer[p + 1] << 8) | (buffer[p + 2] << 16) | (buffer[p + 3] << 24);
        }
        let A = a0;
        let B = b0;
        let C = c0;
        let D = d0;
        for (let i = 0; i < 64; i++) {
            let F: number;
            let g: number;
            if (i < 16) {
                F = (B & C) | (~B & D);
                g = i;
            } else if (i < 32) {
                F = (D & B) | (~D & C);
                g = (5 * i + 1) & 15;
            } else if (i < 48) {
                F = B ^ C ^ D;
                g = (3 * i + 5) & 15;
            } else {
                F = C ^ (B | ~D);
                g = (7 * i) & 15;
            }
            F = (F + A + MD5_K[i] + M[g]) | 0;
            A = D;
            D = C;
            C = B;
            const shift = MD5_S[i];
            B = (B + ((F << shift) | (F >>> (32 - shift)))) | 0;
        }
        a0 = (a0 + A) | 0;
        b0 = (b0 + B) | 0;
        c0 = (c0 + C) | 0;
        d0 = (d0 + D) | 0;
    }

    const toHexLE = (word: number) => {
        let out = '';
        for (let i = 0; i < 4; i++) {
            const byte = (word >>> (i * 8)) & 0xff;
            out += (byte < 16 ? '0' : '') + byte.toString(16);
        }
        return out;
    };
    return toHexLE(a0) + toHexLE(b0) + toHexLE(c0) + toHexLE(d0);
}

// ---------------------------------------------------------------------------
// AES-128-ECB (FIPS-197)
// ---------------------------------------------------------------------------

const SBOX = Uint8Array.from([
    0x63, 0x7c, 0x77, 0x7b, 0xf2, 0x6b, 0x6f, 0xc5, 0x30, 0x01, 0x67, 0x2b, 0xfe, 0xd7, 0xab, 0x76,
    0xca, 0x82, 0xc9, 0x7d, 0xfa, 0x59, 0x47, 0xf0, 0xad, 0xd4, 0xa2, 0xaf, 0x9c, 0xa4, 0x72, 0xc0,
    0xb7, 0xfd, 0x93, 0x26, 0x36, 0x3f, 0xf7, 0xcc, 0x34, 0xa5, 0xe5, 0xf1, 0x71, 0xd8, 0x31, 0x15,
    0x04, 0xc7, 0x23, 0xc3, 0x18, 0x96, 0x05, 0x9a, 0x07, 0x12, 0x80, 0xe2, 0xeb, 0x27, 0xb2, 0x75,
    0x09, 0x83, 0x2c, 0x1a, 0x1b, 0x6e, 0x5a, 0xa0, 0x52, 0x3b, 0xd6, 0xb3, 0x29, 0xe3, 0x2f, 0x84,
    0x53, 0xd1, 0x00, 0xed, 0x20, 0xfc, 0xb1, 0x5b, 0x6a, 0xcb, 0xbe, 0x39, 0x4a, 0x4c, 0x58, 0xcf,
    0xd0, 0xef, 0xaa, 0xfb, 0x43, 0x4d, 0x33, 0x85, 0x45, 0xf9, 0x02, 0x7f, 0x50, 0x3c, 0x9f, 0xa8,
    0x51, 0xa3, 0x40, 0x8f, 0x92, 0x9d, 0x38, 0xf5, 0xbc, 0xb6, 0xda, 0x21, 0x10, 0xff, 0xf3, 0xd2,
    0xcd, 0x0c, 0x13, 0xec, 0x5f, 0x97, 0x44, 0x17, 0xc4, 0xa7, 0x7e, 0x3d, 0x64, 0x5d, 0x19, 0x73,
    0x60, 0x81, 0x4f, 0xdc, 0x22, 0x2a, 0x90, 0x88, 0x46, 0xee, 0xb8, 0x14, 0xde, 0x5e, 0x0b, 0xdb,
    0xe0, 0x32, 0x3a, 0x0a, 0x49, 0x06, 0x24, 0x5c, 0xc2, 0xd3, 0xac, 0x62, 0x91, 0x95, 0xe4, 0x79,
    0xe7, 0xc8, 0x37, 0x6d, 0x8d, 0xd5, 0x4e, 0xa9, 0x6c, 0x56, 0xf4, 0xea, 0x65, 0x7a, 0xae, 0x08,
    0xba, 0x78, 0x25, 0x2e, 0x1c, 0xa6, 0xb4, 0xc6, 0xe8, 0xdd, 0x74, 0x1f, 0x4b, 0xbd, 0x8b, 0x8a,
    0x70, 0x3e, 0xb5, 0x66, 0x48, 0x03, 0xf6, 0x0e, 0x61, 0x35, 0x57, 0xb9, 0x86, 0xc1, 0x1d, 0x9e,
    0xe1, 0xf8, 0x98, 0x11, 0x69, 0xd9, 0x8e, 0x94, 0x9b, 0x1e, 0x87, 0xe9, 0xce, 0x55, 0x28, 0xdf,
    0x8c, 0xa1, 0x89, 0x0d, 0xbf, 0xe6, 0x42, 0x68, 0x41, 0x99, 0x2d, 0x0f, 0xb0, 0x54, 0xbb, 0x16
]);

const RCON = [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36];

function xtime(value: number): number {
    return ((value << 1) ^ (value & 0x80 ? 0x1b : 0)) & 0xff;
}

/** AES-128 key schedule → 11 round keys of 16 bytes (state is column-major). */
function expandKey(key: Uint8Array): Uint8Array[] {
    const w = new Uint8Array(176);
    w.set(key.subarray(0, 16));
    let rconIndex = 0;
    for (let i = 16; i < 176; i += 4) {
        let t0 = w[i - 4];
        let t1 = w[i - 3];
        let t2 = w[i - 2];
        let t3 = w[i - 1];
        if (i % 16 === 0) {
            // RotWord + SubWord + Rcon
            const tmp = t0;
            t0 = SBOX[t1] ^ RCON[rconIndex++];
            t1 = SBOX[t2];
            t2 = SBOX[t3];
            t3 = SBOX[tmp];
        }
        w[i] = w[i - 16] ^ t0;
        w[i + 1] = w[i - 15] ^ t1;
        w[i + 2] = w[i - 14] ^ t2;
        w[i + 3] = w[i - 13] ^ t3;
    }
    const roundKeys: Uint8Array[] = [];
    for (let round = 0; round < 11; round++) {
        roundKeys.push(w.subarray(round * 16, round * 16 + 16));
    }
    return roundKeys;
}

function encryptBlock(block: Uint8Array, roundKeys: Uint8Array[]): Uint8Array {
    const state = Uint8Array.from(block);
    for (let i = 0; i < 16; i++) state[i] ^= roundKeys[0][i];

    for (let round = 1; round <= 10; round++) {
        // SubBytes
        for (let i = 0; i < 16; i++) state[i] = SBOX[state[i]];
        // ShiftRows — state index is column-major: state[row + 4 * col]
        let t: number;
        t = state[1]; state[1] = state[5]; state[5] = state[9]; state[9] = state[13]; state[13] = t;
        t = state[2]; state[2] = state[10]; state[10] = t;
        t = state[6]; state[6] = state[14]; state[14] = t;
        t = state[3]; state[3] = state[15]; state[15] = state[11]; state[11] = state[7]; state[7] = t;
        // MixColumns (skipped in the final round)
        if (round !== 10) {
            for (let c = 0; c < 4; c++) {
                const i = c * 4;
                const a0 = state[i];
                const a1 = state[i + 1];
                const a2 = state[i + 2];
                const a3 = state[i + 3];
                state[i] = xtime(a0) ^ (xtime(a1) ^ a1) ^ a2 ^ a3;
                state[i + 1] = a0 ^ xtime(a1) ^ (xtime(a2) ^ a2) ^ a3;
                state[i + 2] = a0 ^ a1 ^ xtime(a2) ^ (xtime(a3) ^ a3);
                state[i + 3] = (xtime(a0) ^ a0) ^ a1 ^ a2 ^ xtime(a3);
            }
        }
        for (let i = 0; i < 16; i++) state[i] ^= roundKeys[round][i];
    }
    return state;
}

/**
 * AES-128-ECB with PKCS#7 padding, returned as UPPERCASE hex.
 *
 * NetEase's `aesEncrypt(..., 'hex')` uses `ciphertext.toString()` from CryptoJS
 * which is uppercase — the server is case-sensitive here, so do not lowercase.
 */
// [2.1.34] The key schedule depends only on the key, and every EAPI request
// uses the same constant key — so the 44 round keys are computed once, not
// once per request.
let cachedKey: string | null = null;
let cachedRoundKeys: Uint8Array[] | null = null;

function roundKeysFor(keyBytes: Uint8Array, key: string): Uint8Array[] {
    if (cachedKey === key && cachedRoundKeys) {
        return cachedRoundKeys;
    }
    const roundKeys = expandKey(keyBytes);
    cachedKey = key;
    cachedRoundKeys = roundKeys;
    return roundKeys;
}

export function aes128EcbHex(plaintext: string, key: string): string {
    const keyBytes = utf8Bytes(key);
    if (keyBytes.length !== 16) {
        throw new Error(`AES-128 needs a 16-byte key, got ${keyBytes.length}`);
    }
    const data = utf8Bytes(plaintext);
    const padLength = 16 - (data.length % 16);
    const padded = new Uint8Array(data.length + padLength);
    padded.set(data);
    padded.fill(padLength, data.length);

    const roundKeys = roundKeysFor(keyBytes, key);
    let hex = '';
    for (let offset = 0; offset < padded.length; offset += 16) {
        const out = encryptBlock(padded.subarray(offset, offset + 16), roundKeys);
        for (let i = 0; i < 16; i++) {
            hex += (out[i] < 16 ? '0' : '') + out[i].toString(16).toUpperCase();
        }
    }
    return hex;
}
