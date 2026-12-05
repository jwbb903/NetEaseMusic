/**
 * Nearby Wi-Fi scanner (settings → 信息与工具 → 附近 WiFi).
 *
 * [2.1.24] The pen has `wpa_cli` (wpa_supplicant control socket) on wlan0.
 * `scan` triggers a sweep and `scan_results` dumps the cache as TAB-separated
 * rows: `bssid / frequency(MHz) / signal(dBm) / flags / ssid`. SSIDs come
 * out as native UTF-8 (Chinese names included) — `iw scan` escapes them as
 * \xNN, which is why wpa_cli is the one used here.
 *
 * Results are also written to `<musicDir>/wifi_scan_<timestamp>.txt` so the
 * list survives leaving the page and can be copied off the pen.
 */
import { Shell } from 'sixi';
import { getMusicDir } from './musicService';

export interface WifiEntry {
    ssid: string;
    bssid: string;
    /** MHz, e.g. 2437 (2.4 GHz) or 5180 (5 GHz). */
    frequency: number;
    /** dBm, negative; closer to 0 = stronger. */
    signal: number;
    /** e.g. [WPA2-PSK-CCMP][ESS]; empty for open networks. */
    security: string;
}

/** Splits one `scan_results` line; null for header/blank/malformed lines. */
export function parseScanLine(line: string): WifiEntry | null {
    const row = line.replace(/\r/g, '');
    if (!row || row.startsWith('bssid')) return null;
    const parts = row.split('\t');
    if (parts.length < 5) return null;
    const bssid = parts[0].trim();
    if (!/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(bssid)) return null;
    return {
        ssid: parts.slice(4).join('\t').trim(),
        bssid,
        frequency: parseInt(parts[1], 10) || 0,
        signal: parseInt(parts[2], 10) || 0,
        security: parts[3].trim()
    };
}

/**
 * Runs the sweep and returns the entries sorted strongest-first. Hidden
 * networks (empty SSID) are kept — they still have a BSSID, which is what the
 * user asked to see ("名字和 ID").
 */
export async function scanNearbyWifi(): Promise<{ entries: WifiEntry[]; raw: string; savedPath: string }> {
    await Shell.initialize();
    await Shell.exec('wpa_cli -i wlan0 scan >/dev/null 2>&1');
    // The sweep takes ~3-4 s on this chip; polling lets a fast sweep return early.
    let raw = '';
    for (let i = 0; i < 8; i++) {
        await new Promise((r) => setTimeout(r, 800));
        raw = String(await Shell.exec('wpa_cli -i wlan0 scan_results 2>/dev/null'));
        if (raw.indexOf('\n') >= 0 && raw.trim().split('\n').length > 1) break;
    }
    const entries = raw
        .split('\n')
        .map(parseScanLine)
        .filter((e): e is WifiEntry => !!e)
        .sort((a, b) => b.signal - a.signal);
    const savedPath = await saveWifiScan(entries, raw);
    return { entries, raw, savedPath };
}

export function formatWifiScan(entries: WifiEntry[]): string {
    const lines = entries.map((e) => {
        const band = e.frequency >= 4000 ? '5G' : e.frequency >= 2000 ? '2.4G' : `${e.frequency}MHz`;
        return `${e.ssid || '(隐藏)'}\t${e.bssid}\t${band}\t${e.signal}dBm\t${e.security}`;
    });
    return `附近 WiFi\t${new Date().toLocaleString()}\n名字\tID(MAC)\t频段\t信号\t加密\n${lines.join('\n')}\n`;
}

async function saveWifiScan(entries: WifiEntry[], raw: string): Promise<string> {
    const dir = String((await getMusicDir()) || '/userdisk/Music');
    const name = `wifi_scan_${new Date().toISOString().replace(/[:.]/g, '-')}.txt`;
    const path = `${dir}/${name}`;
    try {
        await Shell.makeDirs(dir);
        await Shell.writeFile({ path, content: formatWifiScan(entries) });
        return path;
    } catch (_) {
        return raw;
    }
}
