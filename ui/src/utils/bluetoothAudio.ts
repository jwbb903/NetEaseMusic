import sixi from 'sixi';
import { storage } from './musicService';

export interface BluetoothAudioDevice {
    name: string;
    description: string;
    isBluetooth: boolean;
    mac?: string;
}

export type BluetoothAudioPolicy = 'ask' | 'always' | 'never';

export const AUDIO_OUTPUT_DEVICE_KEY = 'audio_output_device';
const BLUETOOTH_AUDIO_POLICY_KEY = 'bluetooth_audio_policy';

const shellInstance = (sixi as any).Shell;
const audioBridgeInstance = (sixi as any).AudioBridge;
// [FIX 2.1.37] Was `/tmp/pulsebox-bluealsa.log`. POSC's must-read forbids writing
// `/tmp` (cleared on reboot / session change, so the log we would want to read
// after a failure is already gone) and the name still carried the app we forked
// from. bluealsa only needs somewhere writable for its stderr; the app's log
// tree is already created by `initializePaths()` and survives upgrades.
const BLUEALSA_START_CMD = 'ps | grep bluealsa | grep -v grep >/dev/null || (/usr/bin/bluealsa --profile=a2dp-source --sbc-quality=0 >/userdisk/Favorite/logs/netease/bluealsa.log 2>&1 &)';
// [RECOVERED] exact shell command from the v1.6.56 bytecode.
const BT_MAC_CMD = String.raw`dbus-send --system --dest=org.bluealsa --print-reply /org/bluealsa org.bluealsa.Manager1.GetPCMs 2>/dev/null | grep -o 'dev_[0-9A-F_]*' | head -1 | sed 's/dev_//;s/_/./g;s/\./:/g'`;

function normalizeMac(raw: string): string {
    return String(raw || '').trim().replace(/\./g, ':').toUpperCase();
}

function toDeviceName(mac: string): string {
    return `bluealsa:DEV=${mac},PROFILE=a2dp`;
}

export async function ensureBluealsaRunning(): Promise<void> {
    if (!shellInstance) return;
    try {
        await shellInstance.initialize?.();
        await shellInstance.exec(BLUEALSA_START_CMD);
    } catch (e) {
        console.log('[bluetoothAudio] ensureBluealsaRunning error:', e);
    }
}

/** [FIX 2.0.2] ACTUALLY connect the headset.
 *
 *  Nothing in the app ever initiated the ACL/A2DP connection before: we only
 *  DETECTED already-connected devices through bluealsa's GetPCMs. The rescue
 *  (AudioBridge.ensureBluetoothTransport) brings hci0 up, but a freshly
 *  attached controller has no connections — so detection found nothing and
 *  bluetooth stayed unusable. This connects a paired headset:
 *  1. `mac` given -> connect it; otherwise use the FIRST paired device
 *     (`bluetoothctl devices Paired`, same order BlueZ keeps).
 *  2. Poll `bluetoothctl info` up to ~8s for `Connected: yes`.
 *  Returns the connected MAC, or '' on failure. */
export async function connectBluetoothHeadset(mac?: string): Promise<string> {
    if (!shellInstance) return '';
    try {
        await shellInstance.initialize?.();
        let target = normalizeMac(mac || '');
        if (!target) {
            const paired = String(await shellInstance.exec(
                "bluetoothctl devices Paired 2>/dev/null | head -3 | awk '{print $2}'"
            ) || '').trim();
            target = normalizeMac(paired.split('\n')[0]);
        }
        if (!target || !/([0-9A-F]{2}:){5}[0-9A-F]{2}/i.test(target)) {
            console.log('[bluetoothAudio] no paired headset to connect');
            return '';
        }
        await shellInstance.exec(`bluetoothctl connect ${target} >/dev/null 2>&1`);
        for (let i = 0; i < 8; i++) {
            await new Promise<void>(resolve => setTimeout(resolve, 1000));
            const info = String(await shellInstance.exec(
                `bluetoothctl info ${target} 2>/dev/null`
            ) || '');
            if (info.indexOf('Connected: yes') >= 0) {
                console.log('[bluetoothAudio] headset connected:', target);
                return target;
            }
            if (i === 2) {
                // First connect attempt often races the hci0 UP transition;
                // retry twice more before giving up.
                await shellInstance.exec(`bluetoothctl connect ${target} >/dev/null 2>&1`);
            }
        }
        console.log('[bluetoothAudio] headset connect timed out:', target);
        return '';
    } catch (e) {
        console.log('[bluetoothAudio] connectBluetoothHeadset error:', e);
        return '';
    }
}

export async function detectBluetoothAudioDevice(): Promise<BluetoothAudioDevice | null> {
    if (!shellInstance) return null;
    try {
        await shellInstance.initialize?.();
        const btRunning = String(await shellInstance.exec("ps | grep bluetoothd | grep -v grep | awk '{print $1}'") || '').trim();
        if (!btRunning) {
            return null;
        }
        await ensureBluealsaRunning();
        const mac = normalizeMac(await shellInstance.exec(BT_MAC_CMD));
        if (!mac) {
            return null;
        }
        return {
            name: toDeviceName(mac),
            description: `蓝牙音频 ${mac}`,
            isBluetooth: true,
            mac
        };
    } catch (e) {
        console.log('[bluetoothAudio] detect error:', e);
        return null;
    }
}

export async function listAudioDevices(): Promise<BluetoothAudioDevice[]> {
    // Prefer the native enumerator: it starts bluealsa itself and reports the
    // REAL sink names. The JS-side `detectBluetoothAudioDevice()` above is kept
    // as a fallback for the case where the bridge is unavailable.
    if (audioBridgeInstance?.listAudioDevices) {
        try {
            const list = audioBridgeInstance.listAudioDevices();
            if (Array.isArray(list) && list.length) {
                return list.map((item: any) => ({
                    name: String(item && item.name ? item.name : 'default'),
                    description: String(item && item.description ? item.description : ''),
                    isBluetooth: !!(item && item.isBluetooth),
                    mac: item && item.mac ? String(item.mac) : undefined
                }));
            }
        } catch (e) {
            console.log('[bluetoothAudio] native listAudioDevices error:', e);
        }
    }
    const devices: BluetoothAudioDevice[] = [{ name: 'default', description: '系统默认', isBluetooth: false }];
    const bt = await detectBluetoothAudioDevice();
    if (bt) {
        devices.push(bt);
    }
    return devices;
}

export type AudioRouteEvent =
    | { kind: 'bt-connected'; device: BluetoothAudioDevice }
    | { kind: 'bt-disconnected'; device: BluetoothAudioDevice };

let routeMonitorTimer: any = 0;
let routeMonitorBusy = false;
let routeMonitorKnown = '';

/** Poll the Bluetooth sink and report transitions.
 *
 *  This is what makes switching automatic: nothing watched the headset before,
 *  so audio only ever moved when the user opened settings, and unplugging left
 *  the pipeline writing into a sink that no longer existed (the UI kept showing
 *  "playing" while the speaker stayed silent).
 *
 *  Polling rather than a system event is deliberate: the pen exposes no
 *  BlueZ/DBus signal to the miniapp runtime, and two short shell commands every
 *  few seconds cost far less than a stuck audio route. */
export function startAudioRouteMonitor(onChange: (event: AudioRouteEvent) => void, intervalMs: number = 6000): void {
    if (routeMonitorTimer) return;
    const tick = async () => {
        if (routeMonitorBusy) return;
        routeMonitorBusy = true;
        try {
            const bt = await detectBluetoothAudioDevice();
            const current = bt ? bt.name : '';
            if (current && !routeMonitorKnown) {
                routeMonitorKnown = current;
                onChange({ kind: 'bt-connected', device: bt as BluetoothAudioDevice });
            } else if (!current && routeMonitorKnown) {
                const lost = routeMonitorKnown;
                routeMonitorKnown = '';
                onChange({
                    kind: 'bt-disconnected',
                    device: { name: lost, description: '蓝牙音频', isBluetooth: true }
                });
            } else if (current) {
                routeMonitorKnown = current;
            }
        } catch (e) {
            console.log('[bluetoothAudio] route monitor error:', e);
        } finally {
            routeMonitorBusy = false;
        }
    };
    void tick();
    routeMonitorTimer = setInterval(tick, intervalMs);
}

export function isBluetoothDeviceName(name: string): boolean {
    return String(name || '').trim().toLowerCase().indexOf('bluealsa') >= 0;
}

export async function applyAudioDevice(deviceName: string): Promise<boolean> {
    // [2.1.0 REWRITE] Output routing is the system's job now (PenMusic model,
    // ENGINE_CAPABILITIES.route === 'none'): playback runs on the platform's
    // own soundPlayer, so a plugged-in headset or a paired Bluetooth sink is
    // routed by the firmware exactly like the pen's built-in music app. There
    // is no pipeline of ours to switch. The preference is still persisted so
    // the (dormant) prompt page can show the remembered choice.
    const device = deviceName || 'default';
    try {
        await storage.set(AUDIO_OUTPUT_DEVICE_KEY, device);
        return true;
    } catch (e) {
        console.log('[bluetoothAudio] apply error:', e);
        return false;
    }
}

export async function getBluetoothAudioPolicy(): Promise<BluetoothAudioPolicy> {
    const saved = await storage.get(BLUETOOTH_AUDIO_POLICY_KEY);
    return saved === 'always' || saved === 'never' ? saved : 'ask';
}

export async function setBluetoothAudioPolicy(policy: BluetoothAudioPolicy): Promise<void> {
    await storage.set(BLUETOOTH_AUDIO_POLICY_KEY, policy);
}

export async function getCurrentAudioDevice(): Promise<string> {
    if (audioBridgeInstance?.getAudioDevice) {
        try {
            return audioBridgeInstance.getAudioDevice() || 'default';
        } catch (_) {}
    }
    return await storage.get(AUDIO_OUTPUT_DEVICE_KEY) || 'default';
}

export async function ensureValidAudioDevice(): Promise<void> {
    try {
        const currentDevice = await getCurrentAudioDevice();
        if (!currentDevice || currentDevice === 'default') {
            return;
        }
        console.log('[bluetoothAudio] checking device availability:', currentDevice);
        // 非 default 设备：检查是否还可用
        let available = false;
        try {
            const bt = await detectBluetoothAudioDevice();
            if (bt && bt.name === currentDevice) {
                available = true;
            }
        } catch (_) {}
        if (!available) {
            console.log('[bluetoothAudio] device not available, switching to default');
            await applyAudioDevice('default');
        }
    } catch (e) {
        console.log('[bluetoothAudio] ensureValidAudioDevice error:', e);
    }
}

export async function restoreSavedAudioDevice(): Promise<string | null> {
    const saved = await storage.get(AUDIO_OUTPUT_DEVICE_KEY);
    if (!saved || !audioBridgeInstance?.setAudioDevice) return null;
    // [RECOVERED] strict comparison is intentional: `true` means the bridge
    // consumed the route change, while any other return value leaves `saved`
    // available to the caller as a fallback route identifier.
    return audioBridgeInstance.setAudioDevice(saved) === true ? null : saved;
}
