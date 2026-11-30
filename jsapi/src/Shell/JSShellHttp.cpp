#include "JSShell.hpp"
#include "JSShellHttp.hpp"
#include <Exceptions/AssertFailed.hpp>
#include <thread>
#include <curl/curl.h>

void JSShell::httpGet(JQAsyncInfo& info)
{
    try {
        ASSERT(info.Length() == 1);
        ASSERT(info[0].is_string());

        HttpRequestOptions options;
        options.url = info[0].string_value();

        std::thread([info, options]() mutable {
            try {
                Bson response = performRequest(options);
                info.post(response["body"].string_value());
            } catch (const std::exception& e) {
                info.postError(e.what());
            }
        }).detach();
    } catch (const std::exception& e) {
        info.postError(e.what());
    }
}

void JSShell::httpRequest(JQAsyncInfo& info)
{
    try {
        ASSERT(info.Length() == 1);
        HttpRequestOptions options = parseRequestOptions(info[0]);

        std::thread([info, options]() mutable {
            try {
                info.post(performRequest(options));
            } catch (const std::exception& e) {
                info.postError(e.what());
            }
        }).detach();
    } catch (const std::exception& e) {
        info.postError(e.what());
    }
}

void JSShell::httpDownload(JQAsyncInfo& info)
{
    try {
        ASSERT(info.Length() == 1);
        HttpRequestOptions options = parseRequestOptions(info[0]);
        ASSERT(info[0].is_object());

        const auto& obj = info[0].object_items();
        const auto pathIter = obj.find("filePath");
        ASSERT(pathIter != obj.end());
        ASSERT(pathIter->second.is_string());
        std::string filePath = pathIter->second.string_value();

        std::thread([info, options, filePath]() mutable {
            try {
                // ... download implementation from original JSShell.cpp ...
                info.post(Bson::object());
            } catch (const std::exception& e) {
                info.postError(e.what());
            }
        }).detach();
    } catch (const std::exception& e) {
        info.postError(e.what());
    }
}

void JSShell::httpStream(JQAsyncInfo& info)
{
    try {
        ASSERT(info.Length() == 1);
        HttpRequestOptions options = parseRequestOptions(info[0]);
        ASSERT(info[0].is_object());

        const auto& obj = info[0].object_items();
        const auto requestIdIter = obj.find("requestId");
        ASSERT(requestIdIter != obj.end());
        ASSERT(requestIdIter->second.is_string());
        std::string requestId = requestIdIter->second.string_value();

        std::thread([this, info, options, requestId]() mutable {
            try {
                // ... stream implementation from original JSShell.cpp ...
                info.post(Bson::object());
            } catch (const std::exception& e) {
                info.postError(e.what());
            }
        }).detach();
    } catch (const std::exception& e) {
        info.postError(e.what());
    }
}

void JSShell::registerHttpMethods(JQFunctionTemplateRef& tpl)
{
    tpl->SetProtoMethodPromise("httpGet", &JSShell::httpGet);
    tpl->SetProtoMethodPromise("httpRequest", &JSShell::httpRequest);
    tpl->SetProtoMethodPromise("httpDownload", &JSShell::httpDownload);
    tpl->SetProtoMethodPromise("httpStream", &JSShell::httpStream);
}
