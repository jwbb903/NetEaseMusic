import { ParsedLyricLine } from './musicPlayer';

function trimText(value: string): string {
    return String(value || '').replace(/^\s+|\s+$/g, '');
}

function parseTime(raw: string): number {
    const match = raw.match(/^(\d{2}):(\d{2})(?:\.(\d{1,3}))?$/);
    if (!match) return 0;
    let ms = match[3] || '0';
    while (ms.length < 3) ms += '0';
    if (ms.length > 3) ms = ms.substring(0, 3);
    return Number(match[1]) * 60 + Number(match[2]) + Number(ms) / 1000;
}

function stripTags(line: string): string {
    return trimText(line.replace(/\[\d{2}:\d{2}(?:\.\d{1,3})?\]/g, '').replace(/<[^>]+>/g, ''));
}

function isMetaLine(line: string): boolean {
    return /^\[(ti|ar|al|by|offset):/i.test(line);
}

export function parseLyricsContent(content: string): ParsedLyricLine[] {
    if (!content) return [];
    const parsed: { time: number; text: string }[] = [];
    const timePattern = /\[(\d{2}:\d{2}(?:\.\d{1,3})?)\]/g;
    content.split('\n').forEach((rawLine) => {
        const line = String(rawLine || '');
        if (!trimText(line) || isMetaLine(line)) return;
        const text = stripTags(line) || '...';
        const matches = Array.from(line.matchAll(timePattern));
        matches.forEach((match) => {
            parsed.push({ time: parseTime(match[1]), text });
        });
    });

    if (!parsed.length) {
        let index = 0;
        content.split('\n').forEach((rawLine) => {
            const text = trimText(rawLine);
            if (!text) return;
            parsed.push({ time: index * 3, text });
            index += 1;
        });
    }

    parsed.sort((left, right) => left.time - right.time);
    const merged: ParsedLyricLine[] = [];
    parsed.forEach((item) => {
        const previous = merged[merged.length - 1];
        if (previous && Math.abs(previous.time - item.time) < 0.001) {
            if (item.text !== previous.text && !previous.translation) {
                previous.translation = item.text;
            }
            return;
        }
        merged.push({ time: item.time, text: item.text });
    });
    return merged;
}
