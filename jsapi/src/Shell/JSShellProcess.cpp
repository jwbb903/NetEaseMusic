#include "JSShell.hpp"
#include "JSShellUtils.hpp"
#include <Exceptions/AssertFailed.hpp>
#include <thread>

namespace {
// Process-related helper functions will go here
}

void JSShell::exec(JQAsyncInfo& info)
{
    try {
        ASSERT(shell != nullptr);
        ASSERT(info.Length() == 1);
        ASSERT(info[0].is_string());

        std::string cmd = info[0].string_value();
        std::thread([this, info, cmd]() mutable {
            try {
                std::string output;
                {
                    std::lock_guard<std::mutex> lock(mutex);
                    output = shell->exec(cmd);
                }
                info.post(output);
            } catch (const std::exception& e) {
                info.postError(e.what());
            }
        }).detach();
    } catch (const std::exception& e) {
        info.postError(e.what());
    }
}

void JSShell::parseLyrics(JQAsyncInfo& info)
{
    try {
        ASSERT(info.Length() == 1);
        ASSERT(info[0].is_string());
        std::string content = info[0].string_value();

        std::thread([info, content]() mutable {
            try {
                info.post(parseLyricsContent(content));
            } catch (const std::exception& e) {
                info.postError(e.what());
            }
        }).detach();
    } catch (const std::exception& e) {
        info.postError(e.what());
    }
}

void JSShell::getDeviceInfo(JQAsyncInfo& info)
{
    try {
        ASSERT(info.Length() == 0);
        std::thread([info]() mutable {
            try {
                info.post(getDeviceInfoSnapshot());
            } catch (const std::exception& e) {
                info.postError(e.what());
            }
        }).detach();
    } catch (const std::exception& e) {
        info.postError(e.what());
    }
}

void JSShell::getDeviceId(JQAsyncInfo& info)
{
    try {
        ASSERT(info.Length() == 0);
        std::thread([info]() mutable {
            try {
                info.post(getDeviceHardwareIds());
            } catch (const std::exception& e) {
                info.postError(e.what());
            }
        }).detach();
    } catch (const std::exception& e) {
        info.postError(e.what());
    }
}

void JSShell::registerProcessMethods(JQFunctionTemplateRef& tpl)
{
    tpl->SetProtoMethodPromise("exec", &JSShell::exec);
    tpl->SetProtoMethodPromise("parseLyrics", &JSShell::parseLyrics);
    tpl->SetProtoMethodPromise("getDeviceInfo", &JSShell::getDeviceInfo);
    tpl->SetProtoMethodPromise("getDeviceId", &JSShell::getDeviceId);
}
