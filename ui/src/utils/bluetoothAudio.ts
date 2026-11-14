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
export const BLUETOOTH_AUDIO_POLICY_KEY = 'bluetooth_audio_policy';

const shellInstance = (sixi as any).Shell;
const audioBridgeInstance = (sixi as any).AudioBridge;
const BLUEALSA_START_CMD = 'ps | grep bluealsa | grep -v grep >/dev/null || (/usr/bin/bluealsa --profile=a2dp-source --sbc-quality=0 >/tmp/pulsebox-bluealsa.log 2>&1 &)';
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
    const devices: BluetoothAudioDevice[] = [{ name: 'default', description: '系统默认', isBluetooth: false }];
    const bt = await detectBluetoothAudioDevice();
    if (bt) {
        devices.push(bt);
    }
    return devices;
}

export async function applyAudioDevice(deviceName: string): Promise<boolean> {
    const device = deviceName || 'default';
    try {
        // [RECOVERED] The bytecode dynamically loads musicPlayer so that the
        // active pipeline is switched before persisting the preference.
        const { musicPlayer } = await import('./musicPlayer');
        const changed = await musicPlayer.switchAudioDevice(device);
        if (changed) {
            await storage.set(AUDIO_OUTPUT_DEVICE_KEY, device);
            return true;
        }
        return false;
    } catch (e) {
        console.log('[bluetoothAudio] apply error:', e);
        return false;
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

// [INFERRED] The v1.6.56 index bytecode calls a one-argument synchronous
// predicate before resetting an unavailable output device. The argument is the
// current device name; Bluetooth device names are the persisted bluealsa form.
export function shouldRestoreSavedAudioDevice(currentDevice: string): boolean {
    // [RECOVERED] `String(...).trim().toLowerCase().startsWith('bluealsa:')`.
    return String(currentDevice || '').trim().toLowerCase().startsWith('bluealsa:');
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
