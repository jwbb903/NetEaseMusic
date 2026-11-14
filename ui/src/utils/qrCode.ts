/**
 * qrCode.ts — minimal QR Code encoder (byte mode, versions 1–10, ECC L/M).
 *
 * Why hand-rolled: the standalone build talks to the official eapi gateway,
 * which (unlike api-enhanced's `/login/qr/create?qrimg=true`) never returns a
 * ready-made QR *image* — only the login URL. The pen runtime ships no QR
 * generator and `<image src>` accepts a Base64 data URI directly, so the matrix
 * is produced here and rasterised by `utils/qrPng.ts`.
 *
 * Scope is deliberate: the only payload is
 * `https://music.163.com/login?codekey=<36-char uuid>` (≈76 bytes), which fits
 * version 4-M (64 data bytes) / version 5-L. Versions 1–10 with levels L and M
 * are implemented — enough headroom for any NetEase login URL and nothing more.
 *
 * Implementation follows the standard (ISO/IEC 18004): byte-mode segments,
 * Reed–Solomon over GF(256)/0x11d, block interleaving, BCH format/version
 * information, and the eight data masks scored by the four penalty rules.
 */

export type QrEccLevel = 'L' | 'M';

/** [count, totalCodewords, dataCodewords] triples per block group. */
type RsSpec = number[];

/**
 * RS block layout for versions 1–10, indexed [version][0 = L, 1 = M].
 * Values match the spec tables (also used verbatim by Nayuki's / Arase's
 * reference encoders).
 */
const RS_BLOCKS: RsSpec[][] = [
    /* 1  */ [[1, 26, 19], [1, 26, 16]],
    /* 2  */ [[1, 44, 34], [1, 44, 28]],
    /* 3  */ [[1, 70, 55], [1, 70, 44]],
    /* 4  */ [[1, 100, 80], [2, 50, 32]],
    /* 5  */ [[1, 134, 108], [2, 67, 43]],
    /* 6  */ [[2, 86, 68], [4, 43, 27]],
    /* 7  */ [[2, 98, 78], [4, 49, 31]],
    /* 8  */ [[2, 121, 97], [2, 60, 38, 2, 61, 39]],
    /* 9  */ [[2, 146, 116], [3, 58, 36, 2, 59, 37]],
    /* 10 */ [[2, 86, 68, 2, 87, 69], [4, 69, 43, 1, 70, 44]]
];

/** Alignment-pattern centre coordinates per version (empty for version 1). */
const ALIGNMENT: number[][] = [
    [],
    [6, 18],
    [6, 22],
    [6, 26],
    [6, 30],
    [6, 34],
    [6, 22, 38],
    [6, 24, 42],
    [6, 26, 46],
    [6, 28, 50]
];

/** Format-information bits per ECC level (spec table 12). */
const ECC_FORMAT_BITS: Record<QrEccLevel, number> = { L: 1, M: 0 };

interface RsBlock {
    totalCount: number;
    dataCount: number;
}

function expandBlocks(version: number, level: QrEccLevel): RsBlock[] {
    const spec = RS_BLOCKS[version - 1][level === 'L' ? 0 : 1];
    const blocks: RsBlock[] = [];
    for (let i = 0; i < spec.length; i += 3) {
        const count = spec[i];
        const totalCount = spec[i + 1];
        const dataCount = spec[i + 2];
        for (let n = 0; n < count; n++) {
            blocks.push({ totalCount, dataCount });
        }
    }
    return blocks;
}

function totalDataCount(version: number, level: QrEccLevel): number {
    return expandBlocks(version, level).reduce((sum, block) => sum + block.dataCount, 0);
}

function rawDataModules(version: number): number {
    let result = (16 * version + 128) * version + 64;
    if (version >= 2) {
        const numAlign = Math.floor(version / 7) + 2;
        result -= (25 * numAlign - 10) * numAlign - 55;
        if (version >= 7) result -= 36;
    }
    return result;
}

// ---------------------------------------------------------------------------
// GF(256) arithmetic for Reed–Solomon
// ---------------------------------------------------------------------------

const GF_EXP: number[] = new Array(512);
const GF_LOG: number[] = new Array(256);

(function initGaloisField() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
        GF_EXP[i] = x;
        GF_LOG[x] = i;
        x <<= 1;
        if (x & 0x100) x ^= 0x11d; // primitive polynomial x^8+x^4+x^3+x^2+1
    }
    for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

/** Generator polynomial for `degree` EC codewords, highest power first. */
function rsGeneratorPoly(degree: number): number[] {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
        const next = new Array(poly.length + 1).fill(0);
        for (let j = 0; j < poly.length; j++) {
            next[j] ^= poly[j];
            next[j + 1] ^= gfMul(poly[j], GF_EXP[i]);
        }
        poly = next;
    }
    return poly;
}

function rsEncode(data: number[], eccCount: number): number[] {
    const generator = rsGeneratorPoly(eccCount);
    const remainder = new Array(eccCount).fill(0);
    for (const byte of data) {
        const factor = byte ^ remainder[0];
        remainder.shift();
        remainder.push(0);
        for (let i = 0; i < eccCount; i++) {
            remainder[i] ^= gfMul(generator[i + 1], factor);
        }
    }
    return remainder;
}

// ---------------------------------------------------------------------------
// Bit buffer
// ---------------------------------------------------------------------------

class BitBuffer {
    private bits: number[] = [];

    get length(): number {
        return this.bits.length;
    }

    append(value: number, count: number): void {
        for (let i = count - 1; i >= 0; i--) {
            this.bits.push((value >>> i) & 1);
        }
    }

    toBytes(): number[] {
        const bytes: number[] = [];
        for (let i = 0; i < this.bits.length; i += 8) {
            let byte = 0;
            for (let j = 0; j < 8; j++) {
                byte = (byte << 1) | (this.bits[i + j] || 0);
            }
            bytes.push(byte);
        }
        return bytes;
    }
}

/** Encode `text` as UTF-8 bytes (no TextEncoder in the pen runtime). */
function utf8Bytes(text: string): number[] {
    const bytes: number[] = [];
    for (let i = 0; i < text.length; i++) {
        let code = text.charCodeAt(i);
        if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
            const next = text.charCodeAt(i + 1);
            if (next >= 0xdc00 && next <= 0xdfff) {
                code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
                i++;
            }
        }
        if (code < 0x80) {
            bytes.push(code);
        } else if (code < 0x800) {
            bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
        } else if (code < 0x10000) {
            bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
        } else {
            bytes.push(
                0xf0 | (code >> 18),
                0x80 | ((code >> 12) & 0x3f),
                0x80 | ((code >> 6) & 0x3f),
                0x80 | (code & 0x3f)
            );
        }
    }
    return bytes;
}

function pickVersion(byteLength: number, level: QrEccLevel): number | null {
    for (let version = 1; version <= RS_BLOCKS.length; version++) {
        const countBits = version < 10 ? 8 : 16;
        const needed = Math.ceil((4 + countBits + byteLength * 8) / 8);
        if (needed <= totalDataCount(version, level)) return version;
    }
    return null;
}

/** Build the interleaved codeword stream (data + EC) for one version/level. */
function buildCodewords(bytes: number[], version: number, level: QrEccLevel): number[] {
    const blocks = expandBlocks(version, level);
    const buffer = new BitBuffer();
    buffer.append(0b0100, 4); // byte mode
    buffer.append(bytes.length, version < 10 ? 8 : 16);
    for (const byte of bytes) buffer.append(byte, 8);

    const capacityBits = totalDataCount(version, level) * 8;
    // Terminator: up to four 0 bits.
    const terminator = Math.min(4, capacityBits - buffer.length);
    buffer.append(0, terminator);
    // Pad to a byte boundary.
    if (buffer.length % 8 !== 0) buffer.append(0, 8 - (buffer.length % 8));

    const dataBytes = buffer.toBytes();
    // Pad bytes alternate 0xEC / 0x11.
    let pad = 0;
    const maxData = totalDataCount(version, level);
    while (dataBytes.length < maxData) {
        dataBytes.push(pad % 2 === 0 ? 0xec : 0x11);
        pad++;
    }

    // Split into blocks, compute EC per block, then interleave.
    const dataBlocks: number[][] = [];
    const ecBlocks: number[][] = [];
    let offset = 0;
    for (const block of blocks) {
        const slice = dataBytes.slice(offset, offset + block.dataCount);
        offset += block.dataCount;
        dataBlocks.push(slice);
        ecBlocks.push(rsEncode(slice, block.totalCount - block.dataCount));
    }

    const result: number[] = [];
    const maxDataCount = Math.max(...blocks.map((b) => b.dataCount));
    for (let i = 0; i < maxDataCount; i++) {
        for (const block of dataBlocks) {
            if (i < block.length) result.push(block[i]);
        }
    }
    const maxEcCount = Math.max(...blocks.map((b) => b.totalCount - b.dataCount));
    for (let i = 0; i < maxEcCount; i++) {
        for (const block of ecBlocks) {
            if (i < block.length) result.push(block[i]);
        }
    }
    return result;
}

// ---------------------------------------------------------------------------
// Matrix construction
// ---------------------------------------------------------------------------

class QrMatrix {
    readonly size: number;
    readonly modules: boolean[][];
    private readonly isFunction: boolean[][];
    readonly version: number;

    constructor(version: number) {
        this.version = version;
        this.size = version * 4 + 17;
        this.modules = [];
        this.isFunction = [];
        for (let y = 0; y < this.size; y++) {
            this.modules.push(new Array(this.size).fill(false));
            this.isFunction.push(new Array(this.size).fill(false));
        }
    }

    setFunction(x: number, y: number, dark: boolean): void {
        if (x < 0 || y < 0 || x >= this.size || y >= this.size) return;
        this.modules[y][x] = dark;
        this.isFunction[y][x] = true;
    }

    /** Finder pattern plus its separator, centred at (cx, cy). */
    drawFinder(cx: number, cy: number): void {
        for (let dy = -4; dy <= 4; dy++) {
            for (let dx = -4; dx <= 4; dx++) {
                const dist = Math.max(Math.abs(dx), Math.abs(dy));
                const x = cx + dx;
                const y = cy + dy;
                this.setFunction(x, y, dist !== 2 && dist !== 4);
            }
        }
    }

    drawAlignment(cx: number, cy: number): void {
        for (let dy = -2; dy <= 2; dy++) {
            for (let dx = -2; dx <= 2; dx++) {
                this.setFunction(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
            }
        }
    }

    drawFunctionPatterns(level: QrEccLevel): void {
        // Timing patterns.
        for (let i = 0; i < this.size; i++) {
            this.setFunction(6, i, i % 2 === 0);
            this.setFunction(i, 6, i % 2 === 0);
        }
        // Finders + separators.
        this.drawFinder(3, 3);
        this.drawFinder(this.size - 4, 3);
        this.drawFinder(3, this.size - 4);
        // Alignment patterns (skip the three finder corners).
        const positions = ALIGNMENT[this.version - 1];
        for (let i = 0; i < positions.length; i++) {
            for (let j = 0; j < positions.length; j++) {
                const isCorner =
                    (i === 0 && j === 0) ||
                    (i === 0 && j === positions.length - 1) ||
                    (i === positions.length - 1 && j === 0);
                if (!isCorner) this.drawAlignment(positions[i], positions[j]);
            }
        }
        // Reserve format areas (drawn later with the real bits).
        this.drawFormatBits(level, 0);
        // Version information for version >= 7.
        if (this.version >= 7) this.drawVersionBits();
    }

    drawFormatBits(level: QrEccLevel, mask: number): void {
        const data = (ECC_FORMAT_BITS[level] << 3) | mask;
        let rem = data;
        for (let i = 0; i < 10; i++) {
            rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
        }
        const bits = ((data << 10) | rem) ^ 0x5412;

        // Around the top-left finder.
        for (let i = 0; i <= 5; i++) this.setFunction(8, i, ((bits >>> i) & 1) !== 0);
        this.setFunction(8, 7, ((bits >>> 6) & 1) !== 0);
        this.setFunction(8, 8, ((bits >>> 7) & 1) !== 0);
        this.setFunction(7, 8, ((bits >>> 8) & 1) !== 0);
        for (let i = 9; i < 15; i++) this.setFunction(14 - i, 8, ((bits >>> i) & 1) !== 0);

        // Mirrored copy along the top-right / bottom-left edges.
        for (let i = 0; i < 8; i++) {
            this.setFunction(this.size - 1 - i, 8, ((bits >>> i) & 1) !== 0);
        }
        for (let i = 8; i < 15; i++) {
            this.setFunction(8, this.size - 15 + i, ((bits >>> i) & 1) !== 0);
        }
        // Fixed dark module.
        this.setFunction(8, this.size - 8, true);
    }

    drawVersionBits(): void {
        let rem = this.version;
        for (let i = 0; i < 12; i++) {
            rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
        }
        const bits = (this.version << 12) | rem;
        for (let i = 0; i < 18; i++) {
            const bit = ((bits >>> i) & 1) !== 0;
            const a = this.size - 11 + (i % 3);
            const b = Math.floor(i / 3);
            this.setFunction(a, b, bit);
            this.setFunction(b, a, bit);
        }
    }

    /** Place the codeword bits in the zig-zag order, skipping function modules. */
    drawCodewords(codewords: number[]): void {
        let bitIndex = 0;
        const totalBits = codewords.length * 8;
        for (let right = this.size - 1; right >= 1; right -= 2) {
            if (right === 6) right = 5; // skip the vertical timing column
            const upward = ((right + 1) & 2) === 0;
            for (let vert = 0; vert < this.size; vert++) {
                const y = upward ? this.size - 1 - vert : vert;
                for (let j = 0; j < 2; j++) {
                    const x = right - j;
                    if (this.isFunction[y][x]) continue;
                    if (bitIndex < totalBits) {
                        const byte = codewords[bitIndex >>> 3];
                        this.modules[y][x] = ((byte >>> (7 - (bitIndex & 7))) & 1) !== 0;
                        bitIndex++;
                    }
                }
            }
        }
    }

    applyMask(mask: number): void {
        for (let y = 0; y < this.size; y++) {
            for (let x = 0; x < this.size; x++) {
                if (this.isFunction[y][x]) continue;
                let invert = false;
                switch (mask) {
                    case 0: invert = (x + y) % 2 === 0; break;
                    case 1: invert = y % 2 === 0; break;
                    case 2: invert = x % 3 === 0; break;
                    case 3: invert = (x + y) % 3 === 0; break;
                    case 4: invert = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
                    case 5: invert = ((x * y) % 2) + ((x * y) % 3) === 0; break;
                    case 6: invert = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0; break;
                    case 7: invert = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0; break;
                }
                if (invert) this.modules[y][x] = !this.modules[y][x];
            }
        }
    }

    /** Four penalty rules from the spec, used to pick the best mask. */
    penalty(): number {
        const size = this.size;
        let score = 0;

        // Rule 1: runs of five or more same-coloured modules.
        for (let y = 0; y < size; y++) {
            let runColor = this.modules[y][0];
            let runLength = 1;
            for (let x = 1; x < size; x++) {
                if (this.modules[y][x] === runColor) {
                    runLength++;
                } else {
                    if (runLength >= 5) score += runLength - 2;
                    runColor = this.modules[y][x];
                    runLength = 1;
                }
            }
            if (runLength >= 5) score += runLength - 2;
        }
        for (let x = 0; x < size; x++) {
            let runColor = this.modules[0][x];
            let runLength = 1;
            for (let y = 1; y < size; y++) {
                if (this.modules[y][x] === runColor) {
                    runLength++;
                } else {
                    if (runLength >= 5) score += runLength - 2;
                    runColor = this.modules[y][x];
                    runLength = 1;
                }
            }
            if (runLength >= 5) score += runLength - 2;
        }

        // Rule 2: 2x2 blocks of one colour.
        for (let y = 0; y < size - 1; y++) {
            for (let x = 0; x < size - 1; x++) {
                const c = this.modules[y][x];
                if (
                    c === this.modules[y][x + 1] &&
                    c === this.modules[y + 1][x] &&
                    c === this.modules[y + 1][x + 1]
                ) {
                    score += 3;
                }
            }
        }

        // Rule 3: finder-like 1:1:3:1:1 patterns with four light modules.
        const finderLike = [true, false, true, true, true, false, true];
        const matches = (get: (i: number) => boolean, start: number): boolean => {
            for (let i = 0; i < 7; i++) {
                if (get(start + i) !== finderLike[i]) return false;
            }
            let before = true;
            for (let i = 1; i <= 4; i++) {
                if (start - i >= 0 && get(start - i)) before = false;
            }
            let after = true;
            for (let i = 7; i <= 10; i++) {
                if (start + i < size && get(start + i)) after = false;
            }
            return before || after;
        };
        for (let y = 0; y < size; y++) {
            for (let x = 0; x + 7 <= size; x++) {
                if (matches((i) => this.modules[y][i], x)) score += 40;
            }
        }
        for (let x = 0; x < size; x++) {
            for (let y = 0; y + 7 <= size; y++) {
                if (matches((i) => this.modules[i][x], y)) score += 40;
            }
        }

        // Rule 4: deviation of the dark-module ratio from 50%.
        let dark = 0;
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                if (this.modules[y][x]) dark++;
            }
        }
        const total = size * size;
        const k = Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1;
        score += Math.max(0, k) * 10;
        return score;
    }
}

export interface QrCode {
    /** Module matrix; `true` = dark. Excludes the quiet zone. */
    modules: boolean[][];
    version: number;
    size: number;
}

/**
 * Encode `text` into a QR module matrix.
 * Returns null when the payload exceeds version 10 at the requested ECC level.
 */
export function encodeQr(text: string, level: QrEccLevel = 'M', forceMask?: number): QrCode | null {
    const bytes = utf8Bytes(text);
    const version = pickVersion(bytes.length, level);
    if (version === null) return null;

    const codewords = buildCodewords(bytes, version, level);
    const matrix = new QrMatrix(version);
    matrix.drawFunctionPatterns(level);
    matrix.drawCodewords(codewords);

    // Choose the mask with the lowest penalty (or honour an explicit one, which
    // the offline conformance test uses to diff against a reference encoder).
    let bestMask = 0;
    let bestScore = Number.MAX_SAFE_INTEGER;
    const maskRange = forceMask === undefined ? 8 : 1;
    for (let k = 0; k < maskRange; k++) {
        const mask = forceMask === undefined ? k : forceMask;
        matrix.applyMask(mask);
        matrix.drawFormatBits(level, mask);
        const score = matrix.penalty();
        if (score < bestScore) {
            bestScore = score;
            bestMask = mask;
        }
        matrix.applyMask(mask); // XOR again to undo
        if (forceMask !== undefined) bestMask = mask;
    }
    matrix.applyMask(bestMask);
    matrix.drawFormatBits(level, bestMask);

    return { modules: matrix.modules, version, size: matrix.size };
}

/** Hex sanity dump — used by the offline unit test, never at runtime. */
export function qrToRows(code: QrCode): string[] {
    return code.modules.map((row) => row.map((dark) => (dark ? '1' : '0')).join(''));
}

export { rawDataModules };
