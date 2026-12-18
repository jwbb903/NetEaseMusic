// [PENMUSIC-PORT 2.1.44] Ported from PenMusic
// https://github.com/yuzechen45/PenMusic @ 3ed2c89 (v1.9.5, MIT License).
// JS bridge for the ported ffmpeg|aplay engine (exported as `sixi.PenAudio`).
// Media-key methods are dropped: this app already exposes the identical
// evdev monitor through its own AudioBridge (see src/Media/MediaKeyMonitor.cpp).

#ifndef _GNU_SOURCE
#define _GNU_SOURCE
#endif

#include "PenAudio/JSPenAudioBridge.hpp"

#include <cstdlib>
#include <string>

#include "Exceptions/AssertFailed.hpp"

namespace
{
    /** 取第 index 个字符串参数，缺省时返回 fallback。 */
    std::string argString(const JQAsyncInfo &info, int index, const std::string &fallback)
    {
        if (info.Length() <= index)
            return fallback;
        if (!info[index].is_string())
            return fallback;
        return info[index].string_value();
    }

    double argNumber(const JQAsyncInfo &info, int index, double fallback)
    {
        std::string text = argString(info, index, "");
        if (text.empty())
            return fallback;
        return std::atof(text.c_str());
    }
}

JSPenAudioBridge::JSPenAudioBridge() : BridgeObject(std::make_unique<PenAudioBridge>()) {}
JSPenAudioBridge::~JSPenAudioBridge() {}

void JSPenAudioBridge::play(JQAsyncInfo &info)
{
    try
    {
        ASSERT(BridgeObject != nullptr);
        ASSERT(info.Length() >= 1);
        ASSERT(info[0].is_string());
        std::string path = info[0].string_value();
        double start = argNumber(info, 1, 0.0);
        double rate = argNumber(info, 2, 1.0);

        info.post(BridgeObject->play(path, start, rate));
    }
    catch (const std::exception &e)
    {
        info.postError(e.what());
    }
}

void JSPenAudioBridge::pause(JQAsyncInfo &info)
{
    try
    {
        ASSERT(BridgeObject != nullptr);
        BridgeObject->pause();
        info.post(true);
    }
    catch (const std::exception &e)
    {
        info.postError(e.what());
    }
}

void JSPenAudioBridge::resume(JQAsyncInfo &info)
{
    try
    {
        ASSERT(BridgeObject != nullptr);
        BridgeObject->resume();
        info.post(BridgeObject->isPlaying());
    }
    catch (const std::exception &e)
    {
        info.postError(e.what());
    }
}

void JSPenAudioBridge::stop(JQAsyncInfo &info)
{
    try
    {
        ASSERT(BridgeObject != nullptr);
        BridgeObject->stop();
        info.post(true);
    }
    catch (const std::exception &e)
    {
        info.postError(e.what());
    }
}

void JSPenAudioBridge::seek(JQAsyncInfo &info)
{
    try
    {
        ASSERT(BridgeObject != nullptr);
        ASSERT(info.Length() >= 1);
        double seconds = argNumber(info, 0, 0.0);
        info.post(BridgeObject->seek(seconds));
    }
    catch (const std::exception &e)
    {
        info.postError(e.what());
    }
}

void JSPenAudioBridge::setRate(JQAsyncInfo &info)
{
    try
    {
        ASSERT(BridgeObject != nullptr);
        ASSERT(info.Length() >= 1);
        double rate = argNumber(info, 0, 1.0);
        info.post(BridgeObject->setRate(rate));
    }
    catch (const std::exception &e)
    {
        info.postError(e.what());
    }
}

void JSPenAudioBridge::setOutputDevice(JQAsyncInfo &info)
{
    try
    {
        ASSERT(BridgeObject != nullptr);
        std::string device = argString(info, 0, "");
        BridgeObject->setOutputDevice(device);
        info.post(BridgeObject->currentOutputDevice());
    }
    catch (const std::exception &e)
    {
        info.postError(e.what());
    }
}

void JSPenAudioBridge::getState(JQAsyncInfo &info)
{
    try
    {
        ASSERT(BridgeObject != nullptr);
        info.post(Bson::object{
            {"playing", BridgeObject->isPlaying()},
            {"paused", BridgeObject->isPaused()},
            {"position", BridgeObject->position()},
            {"duration", BridgeObject->duration()},
            {"rate", BridgeObject->currentRate()},
            {"rateMode", BridgeObject->currentRateMode()},
            {"path", BridgeObject->currentPath()},
            {"error", BridgeObject->lastError()},
            {"output", BridgeObject->currentOutputDevice()},
            {"endReason", BridgeObject->currentEndReason()},
            {"endOutput", BridgeObject->currentEndOutput()},
            {"endWasBluetooth", BridgeObject->currentEndWasBluetooth()},
            {"command", BridgeObject->currentCommand()}});
    }
    catch (const std::exception &e)
    {
        info.postError(e.what());
    }
}

void JSPenAudioBridge::readTags(JQAsyncInfo &info)
{
    try
    {
        ASSERT(info.Length() >= 1);
        ASSERT(info[0].is_string());
        std::string path = info[0].string_value();
        std::string coverDir = argString(info, 1, "");

        TagResult result = PenAudioBridge::readTags(path, coverDir);
        info.post(Bson::object{
            {"title", result.title},
            {"artist", result.artist},
            {"album", result.album},
            {"coverPath", result.coverPath},
            {"source", result.source},
            {"error", result.error},
            {"duration", result.duration}});
    }
    catch (const std::exception &e)
    {
        info.postError(e.what());
    }
}

JSValue createPenAudioBridge(JQModuleEnv *env)
{
    JQFunctionTemplateRef tpl = JQFunctionTemplate::New(env, "PenAudio");
    tpl->InstanceTemplate()->setObjectCreator([]()
                                              { return new JSPenAudioBridge(); });

    tpl->SetProtoMethodPromise("play", &JSPenAudioBridge::play);
    tpl->SetProtoMethodPromise("pause", &JSPenAudioBridge::pause);
    tpl->SetProtoMethodPromise("resume", &JSPenAudioBridge::resume);
    tpl->SetProtoMethodPromise("stop", &JSPenAudioBridge::stop);
    tpl->SetProtoMethodPromise("seek", &JSPenAudioBridge::seek);
    tpl->SetProtoMethodPromise("setRate", &JSPenAudioBridge::setRate);
    tpl->SetProtoMethodPromise("setOutputDevice", &JSPenAudioBridge::setOutputDevice);
    tpl->SetProtoMethodPromise("getState", &JSPenAudioBridge::getState);
    tpl->SetProtoMethodPromise("readTags", &JSPenAudioBridge::readTags);

    JSPenAudioBridge::InitTpl(tpl);
    return tpl->CallConstructor();
}
