#pragma once

#include "Shell.hpp"
#include "JSShellHttp.hpp"
#include <jqutil_v2/jqutil.h>
#include <httplib.h>
#include <memory>
#include <mutex>
#include <string>
#include <atomic>
#include <thread>

using namespace JQUTIL_NS;

struct FileWriteOptions {
    std::string path;
    std::string content;
};

class JSShell : public JQPublishObject
{
private:
    std::unique_ptr<Shell> shell;
    std::mutex mutex;
    std::mutex httpServerMutex;
    std::unique_ptr<std::thread> httpServerThread;
    std::atomic<bool> httpServerRunning { false };
    std::unique_ptr<httplib::Server> httpServer;
    // [RECOVERED] listening socket fd of the hand-rolled httpServerThread loop.
    // v1.6.56 keeps the accept loop's fd on the instance so stopLocalHttpServer()
    // can shut it down; the v1.6.39 header has no such member. Member variables
    // emit no ELF symbols, so the symbol-based native delta cannot see this and
    // it has to be read out of the disassembly instead (funcs/0625_*, 0x52d0a).
    int httpServerFd = -1;
    int httpServerPort = 18080;
    std::string httpServerHost = "0.0.0.0";
    std::string httpServerRoot = "/";

public:
    JSShell();
    ~JSShell();

    void initialize(JQFunctionInfo& info);
    void exec(JQAsyncInfo& info);
    void httpGet(JQAsyncInfo& info);
    void httpRequest(JQAsyncInfo& info);
    void httpDownload(JQAsyncInfo& info);
    void cancelDownload(JQAsyncInfo& info);
    void httpStream(JQAsyncInfo& info);
    void readFile(JQAsyncInfo& info);
    void writeFile(JQAsyncInfo& info);
    void fileExists(JQAsyncInfo& info);
    void removeFile(JQAsyncInfo& info);
    void makeDirs(JQAsyncInfo& info);
    void getMusicLibrary(JQAsyncInfo& info);
    void parseLyrics(JQAsyncInfo& info);
    void getDeviceInfo(JQAsyncInfo& info);
    void readConversationIndex(JQAsyncInfo& info);
    void scanMusicLibrary(JQAsyncInfo& info);
    void listDirectory(JQAsyncInfo& info);
    void startLocalHttpServer(JQAsyncInfo& info);
    void stopLocalHttpServer(JQAsyncInfo& info);
    void getLocalHttpServerInfo(JQAsyncInfo& info);
    void getLocalFileUrl(JQAsyncInfo& info);
    void getAbsoluteFileUrl(JQAsyncInfo& info);

    static void registerHttpMethods(JQFunctionTemplateRef& tpl);
    static void registerFSMethods(JQFunctionTemplateRef& tpl);
    static void registerProcessMethods(JQFunctionTemplateRef& tpl);
    static void registerServerMethods(JQFunctionTemplateRef& tpl);
};

JSValue createShell(JQModuleEnv* env);
