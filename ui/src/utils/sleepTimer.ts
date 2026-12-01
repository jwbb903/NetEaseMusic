/**
 * [PENMUSIC-PORT 1.0.95] 定时播放 / 睡眠定时器。
 * PenMusic 有、本项目缺失的功能之一（用户 m18142 指定移植清单）。
 *
 * 行为：设定 N 分钟后自动暂停播放（倒计时期间每秒走 tick 回调供 UI 显示
 * 剩余时间）。到点调用提供的 onFire 回调（由 MusicPlayerService 接管暂停）。
 * 重复 set 会覆盖旧的计时器；cancel 清除。
 */

export interface SleepTimerState {
    active: boolean;
    /** Unix ms when the timer will fire. */
    endsAt: number;
    /** Total duration in ms (for progress ring), 0 when not active. */
    durationMs: number;
}

export function createSleepTimer(onFire: () => void) {
    let endsAt = 0;
    let durationMs = 0;
    let handle: any = null;
    let ticker: any = null;
    let onTick: ((remainingMs: number) => void) | null = null;

    function stopTimers() {
        if (handle) { clearTimeout(handle); handle = null; }
        if (ticker) { clearInterval(ticker); ticker = null; }
    }

    return {
        /** minutes <= 0 cancels. Returns the state after the change. */
        set(minutes: number, tick?: (remainingMs: number) => void): SleepTimerState {
            stopTimers();
            onTick = tick || null;
            if (!minutes || minutes <= 0) {
                endsAt = 0;
                durationMs = 0;
                return this.state();
            }
            durationMs = Math.round(minutes * 60 * 1000);
            endsAt = Date.now() + durationMs;
            if (onTick) {
                ticker = setInterval(() => {
                    const remaining = Math.max(0, endsAt - Date.now());
                    if (onTick) onTick(remaining);
                }, 1000);
            }
            handle = setTimeout(() => {
                endsAt = 0;
                durationMs = 0;
                stopTimers();
                try { onFire(); } catch (err) { console.warn('[sleepTimer] fire error:', String(err)); }
            }, durationMs);
            return this.state();
        },

        /** Add minutes to a running timer (PenMusic「再睡 10 分钟」). */
        extend(minutes: number): SleepTimerState {
            if (!endsAt) return this.state();
            return this.set((endsAt - Date.now()) / 60000 + minutes);
        },

        cancel(): SleepTimerState {
            stopTimers();
            endsAt = 0;
            durationMs = 0;
            onTick = null;
            return this.state();
        },

        remainingMs(): number {
            return endsAt ? Math.max(0, endsAt - Date.now()) : 0;
        },

        state(): SleepTimerState {
            const active = endsAt > Date.now();
            return {
                active,
                endsAt: active ? endsAt : 0,
                durationMs: active ? durationMs : 0
            };
        }
    };
}
