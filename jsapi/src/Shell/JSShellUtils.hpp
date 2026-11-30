#pragma once
#include <string>
#include <jqutil_v2/jqutil.h>

using namespace JQUTIL_NS;

struct FileWriteOptions {
    std::string path;
    std::string content;
};

// Function declarations
std::string trim(const std::string& value);
std::string toUpper(std::string value);
std::string toLower(std::string value);
FileWriteOptions parseWriteOptions(const Bson& value);
std::string parentPathOf(const std::string& path);
bool ensureDirectoryExists(const std::string& path);
std::string readTextFile(const std::string& path);
void writeTextFile(const std::string& path, const std::string& content);
bool fileExistsAtPath(const std::string& path);
void removeFileAtPath(const std::string& path);
void appendDirectoryLog(const std::string& source, const std::string& dirPath, const std::string& output);
void appendHttpServerLog(const std::string& message);
std::string urlEncodePath(const std::string& path);
std::string guessMimeType(const std::string& path);
std::string decodeUrlPath(const std::string& path);
bool isDirectoryAtPath(const std::string& path);
std::string escapeHtml(const std::string& value);
std::string buildDirectoryListingHtml(const std::string& requestPath, const Bson::array& entries);
bool parseRangeHeader(const std::string& rangeHeader, long long fileSize, long long& start, long long& end);
std::string getHttpServerBaseUrl(int port);
bool resolveRequestedLocalPath(const std::string& rootPath, const std::string& requestPath, std::string& localPath, bool& bypassRoot);
Bson::object buildMusicFileInfo(const std::string& path, long long size);
Bson::array listMusicFiles(const std::string& dirPath);
Bson::array listDirectoryEntries(const std::string& dirPath);
Bson parseLyricsContent(const std::string& content);
Bson::object getDeviceInfoSnapshot();
Bson::object getDeviceHardwareIds();
