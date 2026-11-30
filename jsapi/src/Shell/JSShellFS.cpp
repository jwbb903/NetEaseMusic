#include "JSShell.hpp"
#include "JSShellUtils.hpp"
#include <Exceptions/AssertFailed.hpp>
#include <fstream>
#include <limits.h>
#include <regex>
#include <sstream>
#include <stdexcept>
#include <string>
#include <sys/stat.h>
#include <thread>
#include <vector>

namespace {
// Filesystem-related helper functions will go here
}

void JSShell::readFile(JQAsyncInfo& info)
{
    try {
        ASSERT(info.Length() == 1);
        ASSERT(info[0].is_string());
        std::string path = info[0].string_value();

        std::thread([info, path]() mutable {
            try {
                info.post(readTextFile(path));
            } catch (const std::exception& e) {
                info.postError(e.what());
            }
        }).detach();
    } catch (const std::exception& e) {
        info.postError(e.what());
    }
}

void JSShell::writeFile(JQAsyncInfo& info)
{
    try {
        ASSERT(info.Length() == 1);
        FileWriteOptions options = parseWriteOptions(info[0]);

        std::thread([info, options]() mutable {
            try {
                writeTextFile(options.path, options.content);
                Bson::object result;
                result["path"] = options.path;
                result["bytes"] = static_cast<int>(options.content.size());
                info.post(result);
            } catch (const std::exception& e) {
                info.postError(e.what());
            }
        }).detach();
    } catch (const std::exception& e) {
        info.postError(e.what());
    }
}

void JSShell::fileExists(JQAsyncInfo& info)
{
    try {
        ASSERT(info.Length() == 1);
        ASSERT(info[0].is_string());
        std::string path = info[0].string_value();

        std::thread([info, path]() mutable {
            try {
                info.post(fileExistsAtPath(path));
            } catch (const std::exception& e) {
                info.postError(e.what());
            }
        }).detach();
    } catch (const std::exception& e) {
        info.postError(e.what());
    }
}

void JSShell::removeFile(JQAsyncInfo& info)
{
    try {
        ASSERT(info.Length() == 1);
        ASSERT(info[0].is_string());
        std::string path = info[0].string_value();

        std::thread([info, path]() mutable {
            try {
                removeFileAtPath(path);
                info.post(true);
            } catch (const std::exception& e) {
                info.postError(e.what());
            }
        }).detach();
    } catch (const std::exception& e) {
        info.postError(e.what());
    }
}

void JSShell::makeDirs(JQAsyncInfo& info)
{
    try {
        ASSERT(info.Length() == 1);
        ASSERT(info[0].is_string());
        std::string path = info[0].string_value();

        std::thread([info, path]() mutable {
            try {
                if (!ensureDirectoryExists(path)) {
                    throw std::runtime_error("failed to create directory");
                }
                info.post(true);
            } catch (const std::exception& e) {
                info.postError(e.what());
            }
        }).detach();
    } catch (const std::exception& e) {
        info.postError(e.what());
    }
}

void JSShell::getMusicLibrary(JQAsyncInfo& info)
{
    try {
        ASSERT(info.Length() == 1);
        ASSERT(info[0].is_string());
        std::string dirPath = info[0].string_value();

        std::thread([info, dirPath]() mutable {
            try {
                info.post(listMusicFiles(dirPath));
            } catch (const std::exception& e) {
                info.postError(e.what());
            }
        }).detach();
    } catch (const std::exception& e) {
        info.postError(e.what());
    }
}

void JSShell::readConversationIndex(JQAsyncInfo& info)
{
    try {
        ASSERT(info.Length() == 1);
        ASSERT(info[0].is_string());
        std::string path = info[0].string_value();

        std::thread([info, path]() mutable {
            try {
                if (!fileExistsAtPath(path)) {
                    info.post(Bson::array());
                    return;
                }
                std::string content = readTextFile(path);
                if (trim(content).empty()) {
                    info.post(Bson::array());
                    return;
                }
                std::string err;
                Bson parsed = Bson::parse(content, err);
                if (!err.empty() || !parsed.is_array()) {
                    throw std::runtime_error("invalid conversation index");
                }
                info.post(parsed);
            } catch (const std::exception& e) {
                info.postError(e.what());
            }
        }).detach();
    } catch (const std::exception& e) {
        info.postError(e.what());
    }
}

void JSShell::listDirectory(JQAsyncInfo& info)
{
    try {
        ASSERT(info.Length() == 1);
        ASSERT(info[0].is_string());
        std::string path = info[0].string_value();

        std::thread([info, path]() mutable {
            try {
                info.post(listDirectoryEntries(path));
            } catch (const std::exception& e) {
                info.postError(e.what());
            }
        }).detach();
    } catch (const std::exception& e) {
        info.postError(e.what());
    }
}

void JSShell::registerFSMethods(JQFunctionTemplateRef& tpl)
{
    tpl->SetProtoMethodPromise("readFile", &JSShell::readFile);
    tpl->SetProtoMethodPromise("writeFile", &JSShell::writeFile);
    tpl->SetProtoMethodPromise("fileExists", &JSShell::fileExists);
    tpl->SetProtoMethodPromise("removeFile", &JSShell::removeFile);
    tpl->SetProtoMethodPromise("makeDirs", &JSShell::makeDirs);
    tpl->SetProtoMethodPromise("getMusicLibrary", &JSShell::getMusicLibrary);
    tpl->SetProtoMethodPromise("readConversationIndex", &JSShell::readConversationIndex);
    tpl->SetProtoMethodPromise("listDirectory", &JSShell::listDirectory);
}
