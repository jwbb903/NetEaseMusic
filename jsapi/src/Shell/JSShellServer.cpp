#include "JSShell.hpp"
#include "JSShellUtils.hpp"
#include <Exceptions/AssertFailed.hpp>
#include <sys/socket.h>
#include <netinet/in.h>
#include <arpa/inet.h>
#include <unistd.h>
#include <thread>

namespace {
// HTTP server-related helper functions will go here
}

void JSShell::startLocalHttpServer(JQAsyncInfo& info)
{
    try {
        ASSERT(info.Length() == 1);
        ASSERT(info[0].is_object());
        const auto& obj = info[0].object_items();
        const auto rootIter = obj.find("rootPath");
        ASSERT(rootIter != obj.end());
        ASSERT(rootIter->second.is_string());
        const auto portIter = obj.find("port");
        const auto hostIter = obj.find("host");
        const std::string rootPath = rootIter->second.string_value();
        const int port = (portIter != obj.end() && portIter->second.is_number()) ? portIter->second.int_value() : 18080;
        const std::string host = (hostIter != obj.end() && hostIter->second.is_string() && !hostIter->second.string_value().empty()) ? hostIter->second.string_value() : this->httpServerHost;

        std::thread([this, info, rootPath, port, host]() mutable {
            try {
                std::lock_guard<std::mutex> lock(this->httpServerMutex);
                this->httpServerRoot = rootPath;
                this->httpServerPort = port;
                this->httpServerHost = host;
                if (this->httpServerRunning) {
                    Bson::object result;
                    result["running"] = true;
                    result["port"] = this->httpServerPort;
                    result["host"] = this->httpServerHost;
                    result["rootPath"] = this->httpServerRoot;
                    result["baseUrl"] = getHttpServerBaseUrl(this->httpServerPort);
                    info.post(result);
                    return;
                }

                this->httpServerRunning = true;
                this->httpServerThread.reset(new std::thread([this]() {
                    // ... http server loop implementation ...
                }));
                this->httpServerThread->detach();

                Bson::object result;
                result["running"] = true;
                result["port"] = this->httpServerPort;
                result["host"] = this->httpServerHost;
                result["rootPath"] = this->httpServerRoot;
                result["baseUrl"] = getHttpServerBaseUrl(this->httpServerPort);
                info.post(result);
            } catch (const std::exception& e) {
                info.postError(e.what());
            }
        }).detach();
    } catch (const std::exception& e) {
        info.postError(e.what());
    }
}

void JSShell::stopLocalHttpServer(JQAsyncInfo& info)
{
    try {
        ASSERT(info.Length() == 0);
        std::thread([this, info]() mutable {
            try {
                this->httpServerRunning = false;
                if (this->httpServerFd >= 0) {
                    shutdown(this->httpServerFd, SHUT_RDWR);
                }
                Bson::object result;
                result["running"] = false;
                result["port"] = this->httpServerPort;
                result["host"] = this->httpServerHost;
                result["rootPath"] = this->httpServerRoot;
                result["baseUrl"] = getHttpServerBaseUrl(this->httpServerPort);
                info.post(result);
            } catch (const std::exception& e) {
                info.postError(e.what());
            }
        }).detach();
    } catch (const std::exception& e) {
        info.postError(e.what());
    }
}

void JSShell::getLocalHttpServerInfo(JQAsyncInfo& info)
{
    try {
        ASSERT(info.Length() == 0);
        Bson::object result;
        result["running"] = static_cast<bool>(this->httpServerRunning);
        result["port"] = this->httpServerPort;
        result["host"] = this->httpServerHost;
        result["rootPath"] = this->httpServerRoot;
        result["baseUrl"] = getHttpServerBaseUrl(this->httpServerPort);
        info.post(result);
    } catch (const std::exception& e) {
        info.postError(e.what());
    }
}

void JSShell::getLocalFileUrl(JQAsyncInfo& info)
{
    try {
        ASSERT(info.Length() == 1);
        ASSERT(info[0].is_string());
        const std::string filePath = info[0].string_value();
        std::string relativePath = filePath;
        if (relativePath.find(this->httpServerRoot) == 0) {
            relativePath = relativePath.substr(this->httpServerRoot.size());
        }
        if (relativePath.empty() || relativePath[0] != '/') {
            relativePath = "/" + relativePath;
        }
        info.post(getHttpServerBaseUrl(this->httpServerPort) + urlEncodePath(relativePath));
    } catch (const std::exception& e) {
        info.postError(e.what());
    }
}

void JSShell::getAbsoluteFileUrl(JQAsyncInfo& info)
{
    try {
        ASSERT(info.Length() == 1);
        ASSERT(info[0].is_string());
        const std::string filePath = info[0].string_value();
        ASSERT(!filePath.empty() && filePath[0] == '/');
        info.post(getHttpServerBaseUrl(this->httpServerPort) + std::string("/@file") + urlEncodePath(filePath));
    } catch (const std::exception& e) {
        info.postError(e.what());
    }
}

void JSShell::registerServerMethods(JQFunctionTemplateRef& tpl)
{
    tpl->SetProtoMethodPromise("startLocalHttpServer", &JSShell::startLocalHttpServer);
    tpl->SetProtoMethodPromise("stopLocalHttpServer", &JSShell::stopLocalHttpServer);
    tpl->SetProtoMethodPromise("getLocalHttpServerInfo", &JSShell::getLocalHttpServerInfo);
    tpl->SetProtoMethodPromise("getLocalFileUrl", &JSShell::getLocalFileUrl);
    tpl->SetProtoMethodPromise("getAbsoluteFileUrl", &JSShell::getAbsoluteFileUrl);
}
