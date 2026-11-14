import { Shell } from 'sixi';
import { CURRENT_VERSION } from '../pages/update/update';
import { PULSEBOX_DIR } from './paths';

// [NetEaseMusic] This build has no release server of its own, so the recovered
// PulseBox contract is neutralised: an empty base URL makes `checkForUpdate`
// return a local "nothing to do" record instead of fetching PulseBox packages
// (which, if downloaded and installed, would replace this app outright).
export const BUILD_VARIANT = 'netease-aarch64';
const UPDATE_BASE_URL = '';
const UPDATE_JSON_URL = '';
const UPDATE_DOWNLOAD_PATH = `${PULSEBOX_DIR}/netease-update-${BUILD_VARIANT}.amr`;

/** What the update UI shows when no release server is configured. */
function buildLocalUpdateInfo(): UpdateInfo {
    return {
        enabled: false,
        available: false,
        force: false,
        version: CURRENT_VERSION,
        current_version: CURRENT_VERSION,
        min_version: '',
        release_url: '',
        download_url: '',
        sha256: '',
        size: 0,
        notes: '网易云音乐独立版：未配置更新服务器，升级请重新安装安装包。'
    };
}

export interface UpdateInfo {
    enabled: boolean;
    available: boolean;
    force: boolean;
    version: string;
    current_version: string;
    min_version: string;
    release_url: string;
    download_url: string;
    sha256: string;
    size: number;
    notes: string;
    device?: string;
}

export interface DownloadProgress {
    percent: number;
    downloaded: number;
    total: number;
}

function escapeShell(str: string): string {
    return str.replace(/'/g, String.raw`'\''`);
}

// [FIXED] An invented `formatSize(bytes)` used to sit here ('0 B', ' KB', ' MB',
// `toFixed`). None of those strings is an atom of updateService-ee456114, and
// the function was never called from anywhere in the overlay -- pure dead code
// added by the reconstruction. The module's 'B' atom is a minified local name,
// not a byte unit.

function compareVersion(left: string, right: string): number {
    const a = String(left || '').split('.');
    const b = String(right || '').split('.');
    const length = Math.max(a.length, b.length);
    for (let index = 0; index < length; index += 1) {
        const av = parseInt(a[index] || '0', 10) || 0;
        const bv = parseInt(b[index] || '0', 10) || 0;
        if (av !== bv) return av > bv ? 1 : -1;
    }
    return 0;
}

export async function checkForUpdate(): Promise<UpdateInfo | null> {
    if (!UPDATE_JSON_URL) return buildLocalUpdateInfo();
    if (!Shell || !Shell.httpRequest) return null;
    try {
        const response = await Shell.httpRequest({
            method: 'GET',
            url: UPDATE_JSON_URL,
            headers: { 'User-Agent': 'PulseBox-Updater' },
            timeout: 20,
            connectTimeout: 10,
            followLocation: true
        });
        if (!response || response.status < 200 || response.status >= 300 || !response.body) return null;
        const manifest = JSON.parse(String(response.body));
        const pkg = manifest?.packages?.[BUILD_VARIANT];
        if (!manifest?.version || !pkg?.file) {
            console.log('[updateService] update.json has no package for variant', BUILD_VARIANT);
            return null;
        }
        return {
            enabled: true,
            available: compareVersion(manifest.version, CURRENT_VERSION) > 0,
            force: !!manifest.min_version && compareVersion(manifest.min_version, CURRENT_VERSION) > 0,
            version: manifest.version,
            current_version: CURRENT_VERSION,
            min_version: manifest.min_version || '',
            release_url: manifest.release_url || UPDATE_BASE_URL,
            download_url: `${UPDATE_BASE_URL}/${pkg.file}`,
            sha256: pkg.sha256 || '',
            size: pkg.size || 0,
            notes: manifest.notes || '',
            device: BUILD_VARIANT
        };
    } catch (error) {
        console.log('[updateService] checkForUpdate error:', error);
        return null;
    }
}

export async function downloadUpdate(
    info: UpdateInfo,
    onProgress?: (p: DownloadProgress) => void
): Promise<boolean> {
    if (!Shell || !info.download_url) {
        return false;
    }
    try {
        await Shell.makeDirs('/userdisk/Favorite');
        await Shell.removeFile(UPDATE_DOWNLOAD_PATH).catch(() => {});

        const wgetCmd = `nohup wget -q -O '${escapeShell(UPDATE_DOWNLOAD_PATH)}' --header='User-Agent: PulseBox-Updater' '${escapeShell(info.download_url)}' > /dev/null 2>&1 &`;
        await Shell.exec(wgetCmd);

        const total = info.size || 0;
        let downloaded = 0;
        let lastReported = -1;

        // [FIXED] The loop's only exit was time-based (600 x 1s) plus a wget-exit
        // check. If the loop ran out with wget still alive (stalled Wi-Fi, a very
        // slow link), `return true` handed a half-written .amr to
        // `installUpdate()`, which runs `miniapp_cli install` on a truncated
        // package -- 下载完成 then a broken app after restart.
        let loopTimedOutWithWgetAlive = false;

        for (let i = 0; i < 600; i++) {
            await new Promise((resolve) => setTimeout(resolve, 1000));
            try {
                const sizeStr = await Shell.exec(`stat -c%s '${escapeShell(UPDATE_DOWNLOAD_PATH)}' 2>/dev/null || echo 0`);
                downloaded = parseInt(String(sizeStr || '0').trim(), 10) || 0;
            } catch (_) {
                downloaded = 0;
            }

            const percent = total > 0 ? Math.min(99, Math.floor((downloaded / total) * 100)) : 0;
            if (onProgress && percent !== lastReported) {
                lastReported = percent;
                onProgress({ percent, downloaded, total });
            }

            const wgetRunning = await Shell.exec(`pidof wget >/dev/null 2>&1 && echo y || echo n`);
            const wgetAlive = String(wgetRunning || '').trim() !== 'n';
            if (!wgetAlive && downloaded > 0) {
                break;
            }
            // [FIXED] A slow-but-healthy connection (DNS / TLS handshake) wrote 0
            // bytes, and `downloaded === 0 && i > 5` declared failure after ~6s
            // even though wget was alive and would have succeeded seconds later.
            // Only treat a long stretch of a live-but-progressless wget as failure.
            if (!wgetAlive && downloaded === 0 && i > 120) {
                return false;
            }
        }

        const wgetStillRunning = String(await Shell.exec(`pidof wget >/dev/null 2>&1 && echo y || echo n`) || '').trim();
        if (wgetStillRunning !== 'n') {
            loopTimedOutWithWgetAlive = true;
            await Shell.exec('killall wget 2>/dev/null');
            await Shell.removeFile(UPDATE_DOWNLOAD_PATH).catch(() => {});
        }

        // [FIXED] Percent 100 was emitted before any integrity check, so a
        // connection that dropped mid-download showed a full progress bar and only
        // then 校验失败. Move the completion report after verification.
        if (info.sha256) {
            const hash = await Shell.exec(`sha256sum '${escapeShell(UPDATE_DOWNLOAD_PATH)}' | awk '{print $1}'`);
            if (String(hash || '').trim().toLowerCase() !== info.sha256.toLowerCase()) {
                await Shell.removeFile(UPDATE_DOWNLOAD_PATH);
                return false;
            }
        } else if (total > 0) {
            // [FIXED] Integrity checking was opt-in (`if (info.sha256)`), so a
            // manifest without a checksum -- which is exactly what
            // `getReinstallInfo()` returns -- disabled it entirely. Fall back to a
            // size check so a truncated download is still caught.
            const actualSize = parseInt(String(await Shell.exec(`stat -c%s '${escapeShell(UPDATE_DOWNLOAD_PATH)}' 2>/dev/null || echo 0`) || '0').trim(), 10) || 0;
            if (actualSize !== total) {
                console.log(`[updateService] size mismatch: expected ${total}, got ${actualSize}`);
                await Shell.removeFile(UPDATE_DOWNLOAD_PATH);
                return false;
            }
        }

        if (loopTimedOutWithWgetAlive) {
            return false;
        }

        if (onProgress) {
            onProgress({ percent: 100, downloaded: total || downloaded, total: total || downloaded });
        }
        return true;
    } catch (error) {
        console.log('[updateService] downloadUpdate error:', error);
        return false;
    }
}

export interface InstallUpdateResult {
    ok: boolean;
    detail: string;
}

// [INFERRED] `aboutPage.reinstallCurrent` passes this directly to downloadUpdate.
export function getReinstallInfo(): UpdateInfo {
    return {
        enabled: true,
        available: true,
        force: false,
        version: CURRENT_VERSION,
        current_version: CURRENT_VERSION,
        min_version: '',
        release_url: UPDATE_JSON_URL,
        download_url: `${UPDATE_BASE_URL}/miniapp-${BUILD_VARIANT}.amr`,
        sha256: '',
        size: 0,
        notes: ''
    };
}

export async function installUpdate(): Promise<InstallUpdateResult> {
    try {
        const output = String(await Shell.exec(
            `miniapp_cli install '${escapeShell(UPDATE_DOWNLOAD_PATH)}' 2>&1; echo "PBEXIT=$?"`
        ) || '');
        const match = output.match(/PBEXIT=(\d+)/);
        const exitCode = match ? parseInt(match[1], 10) : -1;
        const detail = output.replace(/PBEXIT=\d+/, '').replace(/\s+/g, ' ').trim().slice(0, 180);
        if (exitCode === 0) return { ok: true, detail: detail || '安装命令执行成功' };
        if (exitCode < 0) return { ok: false, detail: '未获取到安装命令的退出码' };
        return { ok: false, detail: detail || `安装命令返回 ${exitCode}` };
    } catch (error) {
        console.log('[updateService] installUpdate error:', error);
        return { ok: false, detail: String(error) };
    }
}
