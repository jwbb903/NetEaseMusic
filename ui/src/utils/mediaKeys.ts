/**
 * [PENMUSIC-PORT 1.0.95] 蓝牙耳机按键桥。
 * 移植自 PenMusic（https://github.com/yuzechen45/PenMusic, MIT），适配本项目
 * 的 AudioBridge（sixi 模块）与 MusicPlayerService 单例。
 *
 * 原生层：AudioBridge::startMediaKeys 只读监听 /dev/input 下的 AVRCP 设备，
 * 把 play/pause/toggle 通过 "mediaKey" publish 事件推上来；这里订阅并排队
 * 派发给播放器，连按严格串行、上一条失败不阻塞后续命令。
 *
 * 用法（应用启动时执行一次）：
 *   mediaKeys.bind(AudioBridge, (command) => musicPlayer.mediaKeyCommand(command));
 *   // 退出时：mediaKeys.dispose();
 */

interface MediaKeyRawBridge {
    on(event: string, cb: (payload: any) => void): number | string;
    off(event: string, token: any): void;
    startMediaKeys(): Promise<boolean> | boolean;
    stopMediaKeys(): Promise<boolean> | boolean;
    getMediaKeyState?(): Promise<any> | any;
}

export interface MediaKeyStatus {
    supported: boolean;
    running: boolean;
    devices: number;
    denied?: number;
    events?: number;
    names?: string[];
    error?: string;
    lastCommand?: string;
    lastDevice?: string;
}

export function createMediaKeyController(applyCommand: (command: string, event: any) => Promise<boolean> | boolean) {
    let bridge: MediaKeyRawBridge | null = null;
    let token: any = null;
    let generation = 0;
    let tail: Promise<any> = Promise.resolve();
    let lifecycle: Promise<any> = Promise.resolve();
    let requested: MediaKeyRawBridge | null = null;
    let binding: Promise<boolean> | null = null;
    let disposed = false;

    function queueLifecycle<T>(operation: () => T | Promise<T>): Promise<T> {
        const result = lifecycle.then(operation as any);
        lifecycle = result.catch(() => false as any);
        return result;
    }

    function invalidate() {
        generation += 1;
        if (bridge && token !== null) {
            try { bridge.off('mediaKey', token); } catch (err) { /* 退出时忽略 */ }
        }
        token = null;
    }

    async function detach(): Promise<boolean> {
        const old = bridge;
        invalidate();
        bridge = null;
        if (!old) return false;
        try { await old.stopMediaKeys(); } catch (err) { /* 退出时忽略 */ }
        return false;
    }

    return {
        /** 绑定并启动监听；返回是否真正启动。重复绑定同一实例安全。 */
        bind(raw: MediaKeyRawBridge): Promise<boolean> {
            if (disposed || !raw || typeof raw.on !== 'function' || typeof raw.off !== 'function'
                || typeof raw.startMediaKeys !== 'function' || typeof raw.stopMediaKeys !== 'function') {
                return Promise.resolve(false);
            }
            if (requested === raw && binding) return binding;
            const result = queueLifecycle(async () => {
                if (disposed) return false;
                if (bridge === raw && token !== null) return true;
                await detach();
                if (disposed) return false;
                bridge = raw;
                const at = generation;
                try {
                    token = raw.on('mediaKey', (payload: any) => {
                        if (disposed || at !== generation) return;
                        let event = payload;
                        if (typeof event === 'string') {
                            try { event = JSON.parse(event); } catch (err) { return; }
                        }
                        const command = event && event.command;
                        if (command !== 'play' && command !== 'pause' && command !== 'toggle') return;
                        tail = tail.then(() => {
                            if (disposed || at !== generation) return false;
                            return applyCommand(command, event);
                        }).catch((err) => {
                            console.warn('[mediaKeys] command failed:', String(err));
                            return false;
                        });
                    });
                    const started = await raw.startMediaKeys();
                    if (started === false) {
                        await detach();
                        return false;
                    }
                    return !disposed && bridge === raw && at === generation;
                } catch (err) {
                    console.warn('[mediaKeys] bind failed:', String(err));
                    await detach();
                    return false;
                }
            }) as Promise<boolean>;
            requested = raw;
            binding = result;
            result.then((ok) => {
                if (!ok && binding === result) { requested = null; binding = null; }
            });
            return result;
        },

        /** 原生监听状态（设置页诊断用）。 */
        async status(): Promise<MediaKeyStatus> {
            await lifecycle;
            if (disposed || !bridge || typeof bridge.getMediaKeyState !== 'function') {
                return { supported: false, running: false, devices: 0, error: '当前音频模块无耳机按键监听' };
            }
            try {
                const state = await bridge.getMediaKeyState();
                return { supported: true, running: !!state.running, devices: state.devices || 0,
                         denied: state.denied, events: state.events, names: state.names,
                         error: state.error, lastCommand: state.lastCommand, lastDevice: state.lastDevice };
            } catch (err) {
                return { supported: true, running: false, devices: 0, error: String(err) };
            }
        },

        dispose(): Promise<any> {
            if (disposed) return lifecycle;
            disposed = true;
            invalidate();
            requested = null;
            binding = null;
            return queueLifecycle(detach);
        }
    };
}
