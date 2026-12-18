// [PENMUSIC-PORT 2.1.44] Ported from PenMusic
// https://github.com/yuzechen45/PenMusic @ 3ed2c89 (v1.9.5, MIT License).
// This is the JS bridge for the ported ffmpeg|aplay audio engine, exported as
// the `PenAudio` member of this app's `sixi` module so it can live beside the
// original `AudioBridge` (gst pipeline) without a symbol clash.
#pragma once

#include <jqutil_v2/jqutil.h>
#include <memory>

#include "PenAudio/PenAudioBridge.hpp"

using namespace JQUTIL_NS;

/**
 * PenAudio 的 JS 桥接对象，导出为私有 jsapi 模块 `sixi` 的具名导出 `PenAudio`：
 *
 *   import sixi from 'sixi'
 *   await sixi.PenAudio.play('/userdisk/Music/a.mp3', '0', '1')
 *
 * 数值参数一律以字符串传入（规避不同固件 Bson 数值类型差异），
 * 返回值中的位置 / 时长是数字。
 */
class JSPenAudioBridge : public JQPublishObject
{
private:
    std::unique_ptr<PenAudioBridge> BridgeObject;

public:
    JSPenAudioBridge();
    ~JSPenAudioBridge();

    /** play(path, startSecondsText?, rateText?) -> Boolean */
    void play(JQAsyncInfo &info);

    /** pause() -> Boolean */
    void pause(JQAsyncInfo &info);

    /** resume() -> Boolean */
    void resume(JQAsyncInfo &info);

    /** stop() -> Boolean */
    void stop(JQAsyncInfo &info);

    /** seek(secondsText) -> Boolean */
    void seek(JQAsyncInfo &info);

    /** setRate(rateText) -> Boolean */
    void setRate(JQAsyncInfo &info);

    /**
     * setOutputDevice(deviceText) -> String
     * 指定 ALSA 输出设备（如 `bluealsa`）；传空串 = 自动（有蓝牙就连蓝牙）。
     * 返回设置后实际生效的设备名（空串表示系统默认设备）。
     */
    void setOutputDevice(JQAsyncInfo &info);

    /** getState() -> { playing, paused, position, duration, rate, path, error, command, output, endReason, endOutput, endWasBluetooth, rateMode } */
    void getState(JQAsyncInfo &info);

    /**
     * readTags(path, coverDir?) -> { title, artist, album, coverPath, source, duration }
     * 读取 ID3 标签并把内嵌封面写到 coverDir 下（传空则不抽封面）。
     */
    void readTags(JQAsyncInfo &info);
};

extern JSValue createPenAudioBridge(JQModuleEnv *env);
