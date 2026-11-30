#include "JSShellUtils.hpp"
#include "JSShell.hpp"
#include <algorithm>
#include <cctype>
#include <cerrno>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <limits.h>
#include <map>
#include <regex>
#include <sstream>
#include <stdexcept>
#include <string>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <netinet/in.h>
#include <arpa/inet.h>
#include <unistd.h>
#include <vector>

namespace {

struct StreamCallbackContext {
    JSShell* shell = nullptr;
    std::string requestId;
    std::string buffer;
};

}

const std::string DIRECTORY_LOG_FILE = "/userdisk/Favorite/logs/directory-source.log";
const std::string HTTP_SERVER_LOG_FILE = "/userdisk/Favorite/logs/http-server.log";

std::string trim(const std::string& value)
{
    size_t start = 0;
    while (start < value.size() && std::isspace(static_cast<unsigned char>(value[start]))) {
        ++start;
    }
    size_t end = value.size();
    while (end > start && std::isspace(static_cast<unsigned char>(value[end - 1]))) {
        --end;
    }
    return value.substr(start, end - start);
}

std::string toUpper(std::string value)
{
    std::transform(value.begin(), value.end(), value.begin(), [](unsigned char c) {
        return static_cast<char>(std::toupper(c));
    });
    return value;
}

std::string toLower(std::string value)
{
    std::transform(value.begin(), value.end(), value.begin(), [](unsigned char c) {
        return static_cast<char>(std::tolower(c));
    });
    return value;
}

FileWriteOptions parseWriteOptions(const Bson& value)
{
    ASSERT(value.is_object());
    const auto& obj = value.object_items();

    const auto pathIter = obj.find("path");
    ASSERT(pathIter != obj.end());
    ASSERT(pathIter->second.is_string());

    const auto contentIter = obj.find("content");
    ASSERT(contentIter != obj.end());
    ASSERT(contentIter->second.is_string());

    FileWriteOptions options;
    options.path = pathIter->second.string_value();
    options.content = contentIter->second.string_value();
    return options;
}

std::string parentPathOf(const std::string& path)
{
    const size_t pos = path.find_last_of('/');
    if (pos == std::string::npos) {
        return "";
    }
    if (pos == 0) {
        return "/";
    }
    return path.substr(0, pos);
}

bool ensureDirectoryExists(const std::string& path)
{
    if (path.empty()) {
        return true;
    }

    struct stat st;
    if (stat(path.c_str(), &st) == 0) {
        return S_ISDIR(st.st_mode);
    }

    const std::string parent = parentPathOf(path);
    if (!parent.empty() && parent != path) {
        if (!ensureDirectoryExists(parent)) {
            return false;
        }
    }

    return mkdir(path.c_str(), 0755) == 0 || errno == EEXIST;
}

std::string readTextFile(const std::string& path)
{
    std::ifstream input(path, std::ios::binary);
    if (!input.is_open()) {
        throw std::runtime_error("failed to open file");
    }
    std::ostringstream buffer;
    buffer << input.rdbuf();
    return buffer.str();
}

void writeTextFile(const std::string& path, const std::string& content)
{
    const std::string parent = parentPathOf(path);
    if (!parent.empty() && !ensureDirectoryExists(parent)) {
        throw std::runtime_error("failed to create parent directory");
    }

    std::ofstream output(path, std::ios::binary | std::ios::trunc);
    if (!output.is_open()) {
        throw std::runtime_error("failed to open file for writing");
    }
    output.write(content.data(), static_cast<std::streamsize>(content.size()));
    if (!output.good()) {
        throw std::runtime_error("failed to write file");
    }
}

bool fileExistsAtPath(const std::string& path)
{
    struct stat st;
    return stat(path.c_str(), &st) == 0;
}

void removeFileAtPath(const std::string& path)
{
    if (std::remove(path.c_str()) != 0 && errno != ENOENT) {
        throw std::runtime_error("failed to remove file");
    }
}

static size_t streamWriteCallback(void* contents, size_t size, size_t nmemb, void* userp)
{
    StreamCallbackContext* ctx = static_cast<StreamCallbackContext*>(userp);
    const size_t totalSize = size * nmemb;
    ctx->buffer.append(static_cast<const char*>(contents), totalSize);

    size_t pos = 0;
    while (true) {
        size_t newlinePos = ctx->buffer.find('\n', pos);
        if (newlinePos == std::string::npos) {
            break;
        }
        std::string line = ctx->buffer.substr(pos, newlinePos - pos);
        if (!line.empty() && line.back() == '\r') {
            line.pop_back();
        }
        Bson::object payload;
        payload["requestId"] = ctx->requestId;
        payload["line"] = line;
        ctx->shell->publish("httpStreamData", payload, JQ_PUBLISH_TYPE_ASYNC);
        pos = newlinePos + 1;
    }

    if (pos > 0) {
        ctx->buffer.erase(0, pos);
    }

    return totalSize;
}

void appendDirectoryLog(const std::string& source, const std::string& dirPath, const std::string& output)
{
    const std::string parent = parentPathOf(DIRECTORY_LOG_FILE);
    if (!parent.empty()) {
        ensureDirectoryExists(parent);
    }

    std::ofstream logFile(DIRECTORY_LOG_FILE, std::ios::app);
    if (!logFile.is_open()) {
        return;
    }

    logFile << "[" << source << "] path=" << dirPath << "\n";
    logFile << output;
    if (output.empty() || output.back() != '\n') {
        logFile << "\n";
    }
    logFile << "----\n";
}

void appendHttpServerLog(const std::string& message)
{
    const std::string parent = parentPathOf(HTTP_SERVER_LOG_FILE);
    if (!parent.empty()) {
        ensureDirectoryExists(parent);
    }

    std::ofstream logFile(HTTP_SERVER_LOG_FILE, std::ios::app);
    if (!logFile.is_open()) {
        return;
    }
    logFile << message << "\n";
}

std::string urlEncodePath(const std::string& path)
{
    std::ostringstream encoded;
    for (unsigned char c : path) {
        if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '/' || c == '-' || c == '_' || c == '.' ) {
            encoded << c;
        } else {
            char buf[4];
            std::snprintf(buf, sizeof(buf), "%02X", c);
            encoded << '%' << buf;
        }
    }
    return encoded.str();
}

std::string guessMimeType(const std::string& path)
{
    std::string ext;
    const size_t dot = path.find_last_of('.');
    if (dot != std::string::npos) {
        ext = toUpper(path.substr(dot + 1));
    }
    if (ext == "PNG") return "image/png";
    if (ext == "JPG" || ext == "JPEG") return "image/jpeg";
    if (ext == "GIF") return "image/gif";
    if (ext == "BMP") return "image/bmp";
    if (ext == "WEBP") return "image/webp";
    if (ext == "SVG") return "image/svg+xml";
    if (ext == "TXT" || ext == "LOG" || ext == "MD" || ext == "JSON" || ext == "JS" || ext == "TS" || ext == "CSS" || ext == "HTML" || ext == "XML") return "text/plain; charset=utf-8";
    return "application/octet-stream";
}

std::string buildHttpResponse(const std::string& status, const std::string& contentType, const std::string& body)
{
    std::ostringstream response;
    response << "HTTP/1.1 " << status << "\r\n";
    response << "Content-Type: " << contentType << "\r\n";
    response << "Content-Length: " << body.size() << "\r\n";
    response << "Connection: close\r\n\r\n";
    response << body;
    return response.str();
}

std::string buildHttpResponseHeader(
    const std::string& status,
    const std::string& contentType,
    long long contentLength,
    const std::vector<std::string>& extraHeaders = {})
{
    std::ostringstream response;
    response << "HTTP/1.1 " << status << "\r\n";
    response << "Content-Type: " << contentType << "\r\n";
    response << "Content-Length: " << contentLength << "\r\n";
    response << "Accept-Ranges: bytes\r\n";
    response << "Connection: close\r\n";
    for (const auto& header : extraHeaders) {
        response << header << "\r\n";
    }
    response << "\r\n";
    return response.str();
}

std::string decodeUrlPath(const std::string& path)
{
    std::string result;
    for (size_t i = 0; i < path.size(); i += 1) {
        if (path[i] == '%' && i + 2 < path.size()) {
            const std::string hex = path.substr(i + 1, 2);
            char ch = static_cast<char>(std::strtol(hex.c_str(), nullptr, 16));
            result.push_back(ch);
            i += 2;
        } else if (path[i] == '+') {
            result.push_back(' ');
        } else {
            result.push_back(path[i]);
        }
    }
    return result;
}

bool isDirectoryAtPath(const std::string& path)
{
    struct stat st;
    return stat(path.c_str(), &st) == 0 && S_ISDIR(st.st_mode);
}

std::string escapeHtml(const std::string& value)
{
    std::string escaped;
    escaped.reserve(value.size());
    for (char ch : value) {
        switch (ch) {
            case '&': escaped += "&amp;"; break;
            case '<': escaped += "&lt;"; break;
            case '>': escaped += "&gt;"; break;
            case '"': escaped += "&quot;"; break;
            default: escaped.push_back(ch); break;
        }
    }
    return escaped;
}

std::string buildDirectoryListingHtml(const std::string& requestPath, const Bson::array& entries)
{
    std::ostringstream html;
    html << "<!DOCTYPE html><html><head><meta charset=\"utf-8\"><title>Index of " << escapeHtml(requestPath) << "</title></head><body>";
    html << "<h1>Index of " << escapeHtml(requestPath) << "</h1><ul>";
    if (requestPath != "/") {
        std::string parent = requestPath;
        while (parent.size() > 1 && parent.back() == '/') {
            parent.pop_back();
        }
        const size_t slashPos = parent.find_last_of('/');
        parent = slashPos == std::string::npos || slashPos == 0 ? "/" : parent.substr(0, slashPos);
        html << "<li><a href=\"" << urlEncodePath(parent) << "\">..</a></li>";
    }
    for (const auto& entry : entries) {
        std::string childPath = requestPath;
        if (childPath.empty()) {
            childPath = "/";
        }
        if (childPath.back() != '/') {
            childPath += '/';
        }
        childPath += entry["name"].string_value();
        if (entry["type"].string_value() == "directory") {
            childPath += '/';
        }
        html << "<li><a href=\"" << urlEncodePath(childPath) << "\">" << escapeHtml(entry["name"].string_value());
        if (entry["type"].string_value() == "directory") {
            html << "/";
        }
        html << "</a></li>";
    }
    html << "</ul></body></html>";
    return html.str();
}

bool sendAll(int fd, const char* data, size_t length)
{
    size_t sent = 0;
    while (sent < length) {
        const ssize_t written = send(fd, data + sent, length - sent, 0);
        if (written <= 0) {
            return false;
        }
        sent += static_cast<size_t>(written);
    }
    return true;
}

bool sendAll(int fd, const std::string& data)
{
    return sendAll(fd, data.data(), data.size());
}

bool parseRangeHeader(const std::string& rangeHeader, long long fileSize, long long& start, long long& end)
{
    const std::string prefix = "bytes=";
    if (rangeHeader.rfind(prefix, 0) != 0) {
        return false;
    }

    const std::string spec = trim(rangeHeader.substr(prefix.size()));
    const size_t dashPos = spec.find('-');
    if (dashPos == std::string::npos) {
        return false;
    }

    const std::string startPart = trim(spec.substr(0, dashPos));
    const std::string endPart = trim(spec.substr(dashPos + 1));

    try {
        if (startPart.empty()) {
            const long long suffixLength = std::stoll(endPart);
            if (suffixLength <= 0) {
                return false;
            }
            if (suffixLength >= fileSize) {
                start = 0;
            } else {
                start = fileSize - suffixLength;
            }
            end = fileSize - 1;
            return true;
        }

        start = std::stoll(startPart);
        end = endPart.empty() ? (fileSize - 1) : std::stoll(endPart);
        if (start < 0 || end < start || start >= fileSize) {
            return false;
        }
        if (end >= fileSize) {
            end = fileSize - 1;
        }
        return true;
    } catch (...) {
        return false;
    }
}

std::string getHttpServerBaseUrl(int port)
{
    return std::string("http://127.0.0.1:") + std::to_string(port);
}

bool resolveRequestedLocalPath(
    const std::string& rootPath,
    const std::string& requestPath,
    std::string& localPath,
    bool& bypassRoot)
{
    const std::string decodedPath = decodeUrlPath(requestPath.substr(0, requestPath.find('?')));
    bypassRoot = decodedPath.rfind("/@file/", 0) == 0;

    if (bypassRoot) {
        localPath = decodedPath.substr(6);
        return !localPath.empty() && localPath[0] == '/';
    }

    const std::string relativePath = decodedPath.empty() ? "/" : decodedPath;
    localPath = rootPath;
    if (!localPath.empty() && localPath.back() == '/' && relativePath[0] == '/') {
        localPath.pop_back();
    }
    localPath += relativePath;

    char resolvedRoot[PATH_MAX];
    char resolvedPath[PATH_MAX];
    if (!realpath(rootPath.c_str(), resolvedRoot) || !realpath(localPath.c_str(), resolvedPath)) {
        return false;
    }

    const std::string resolvedRootPath = resolvedRoot;
    const std::string resolvedLocalPath = resolvedPath;
    if (resolvedLocalPath != resolvedRootPath && resolvedLocalPath.rfind(resolvedRootPath + "/", 0) != 0) {
        return false;
    }

    localPath = resolvedLocalPath;
    return true;
}

Bson::object buildMusicFileInfo(const std::string& path, long long size)
{
    const size_t slashPos = path.find_last_of('/');
    const std::string name = slashPos == std::string::npos ? path : path.substr(slashPos + 1);
    Bson::object item;
    item["name"] = name;
    item["path"] = path;
    item["size"] = static_cast<int>(size);
    return item;
}

Bson::array listMusicFiles(const std::string& dirPath)
{
    Bson::array results;
    std::string escapedDirPath = dirPath;
    size_t quotePos = 0;
    while ((quotePos = escapedDirPath.find('\'', quotePos)) != std::string::npos) {
        escapedDirPath.replace(quotePos, 1, "'\\''");
        quotePos += 4;
    }
    std::string command = "find '" + escapedDirPath + "' -maxdepth 1 -type f -exec sh -c 'for p do case \"$p\" in *.mp3|*.flac|*.wav) size=$(wc -c < \"$p\" 2>/dev/null); printf \"%s\\t%s\\n\" \"${size:-0}\" \"$p\" ;; esac; done' sh {} + 2>/dev/null";
    std::string output = Shell::exec(command);
    appendDirectoryLog("music", dirPath, output);
    std::istringstream stream(output);
    std::string line;
    while (std::getline(stream, line)) {
        if (line.empty()) {
            continue;
        }
        const size_t sep = line.find('\t');
        if (sep == std::string::npos) {
            continue;
        }
        long long size = 0;
        try {
            size = std::stoll(line.substr(0, sep));
        } catch (...) {
            size = 0;
        }
        const std::string path = line.substr(sep + 1);
        results.push_back(buildMusicFileInfo(path, size));
    }

    std::sort(results.begin(), results.end(), [](const Bson& a, const Bson& b) {
        return a["name"].string_value() < b["name"].string_value();
    });
    return results;
}

Bson::array listDirectoryEntries(const std::string& dirPath)
{
    Bson::array results;
    std::string escapedDirPath = dirPath;
    size_t quotePos = 0;
    while ((quotePos = escapedDirPath.find('\'', quotePos)) != std::string::npos) {
        escapedDirPath.replace(quotePos, 1, "'\\''");
        quotePos += 4;
    }
    std::string command = "find '" + escapedDirPath + "' -mindepth 1 -maxdepth 1 -exec sh -c 'for p do name=${p##*/}; if [ -d \"$p\" ]; then printf \"directory\\t0\\t%s\\t%s\\n\" \"$name\" \"$p\"; elif [ -f \"$p\" ]; then size=$(wc -c < \"$p\" 2>/dev/null); printf \"file\\t%s\\t%s\\t%s\\n\" \"${size:-0}\" \"$name\" \"$p\"; fi; done' sh {} + 2>/dev/null";
    std::string output = Shell::exec(command);
    appendDirectoryLog("general", dirPath, output);
    std::istringstream stream(output);
    std::string line;
    while (std::getline(stream, line)) {
        if (line.empty()) {
            continue;
        }
        std::vector<std::string> parts;
        size_t start = 0;
        for (int index = 0; index < 3; index += 1) {
            size_t sep = line.find('\t', start);
            if (sep == std::string::npos) {
                parts.clear();
                break;
            }
            parts.push_back(line.substr(start, sep - start));
            start = sep + 1;
        }
        if (parts.empty() || start >= line.size()) {
            continue;
        }
        parts.push_back(line.substr(start));
        if (parts.size() != 4) {
            continue;
        }
        Bson::object item;
        item["type"] = parts[0] == "d" ? std::string("directory") : std::string("file");
        long long size = 0;
        try {
            size = std::stoll(parts[1]);
        } catch (...) {
            size = 0;
        }
        item["size"] = static_cast<int>(size);
        item["name"] = parts[2];
        item["path"] = parts[3];
        results.push_back(item);
    }

    std::sort(results.begin(), results.end(), [](const Bson& a, const Bson& b) {
        const bool aDir = a["type"].string_value() == "directory";
        const bool bDir = b["type"].string_value() == "directory";
        if (aDir != bDir) {
            return aDir > bDir;
        }
        return a["name"].string_value() < b["name"].string_value();
    });
    return results;
}

Bson parseLyricsContent(const std::string& content)
{
    Bson::array parsed;
    if (content.empty()) {
        return parsed;
    }

    std::istringstream stream(content);
    std::string line;
    std::regex timePattern("\\[(\\d{2}):(\\d{2})(?:\\.(\\d{1,3}))?\\]");
    std::regex karaokePattern("<[^>]+>");
    std::regex metadataPattern("^\\[(ti|ar|al|by|offset):", std::regex::icase);

    while (std::getline(stream, line)) {
        if (line.empty() || std::regex_search(line, metadataPattern)) {
            continue;
        }

        std::string text = std::regex_replace(line, timePattern, "");
        text = std::regex_replace(text, karaokePattern, "");
        text = trim(text);

        auto begin = std::sregex_iterator(line.begin(), line.end(), timePattern);
        auto end = std::sregex_iterator();
        for (auto it = begin; it != end; ++it) {
            const std::smatch match = *it;
            const int minutes = std::atoi(match[1].str().c_str());
            const int seconds = std::atoi(match[2].str().c_str());
            std::string msRaw = match[3].matched ? match[3].str() : "0";
            while (msRaw.size() < 3) {
                msRaw.push_back('0');
            }
            if (msRaw.size() > 3) {
                msRaw = msRaw.substr(0, 3);
            }
            const int milliseconds = std::atoi(msRaw.c_str());
            const double time = minutes * 60 + seconds + milliseconds / 1000.0;

            Bson::object item;
            item["time"] = time;
            item["text"] = text.empty() ? std::string("...") : text;
            parsed.push_back(item);
        }
    }

    if (parsed.empty() && !trim(content).empty()) {
        std::istringstream fallbackStream(content);
        std::string fallbackLine;
        int index = 0;
        while (std::getline(fallbackStream, fallbackLine)) {
            std::string text = trim(fallbackLine);
            if (text.empty()) {
                continue;
            }
            Bson::object item;
            item["time"] = index * 3;
            item["text"] = text;
            parsed.push_back(item);
            ++index;
        }
    }

    std::sort(parsed.begin(), parsed.end(), [](const Bson& a, const Bson& b) {
        return a["time"].double_value() < b["time"].double_value();
    });

    Bson::array merged;
    for (const auto& item : parsed) {
        if (!merged.empty()) {
            Bson& previous = merged.back();
            if (std::abs(previous["time"].double_value() - item["time"].double_value()) < 0.001) {
                const std::string prevTranslation = previous["translation"].string_value();
                const std::string currentText = item["text"].string_value();
                if ((prevTranslation.empty() || prevTranslation == "...") && currentText != previous["text"].string_value()) {
                    Bson::object updated = previous.object_items();
                    updated["translation"] = currentText;
                    previous = updated;
                }
                continue;
            }
        }
        merged.push_back(item);
    }

    return merged;
}

Bson::object getDeviceInfoSnapshot()
{
    Bson::object result;

    auto execTrimmed = [](const std::string& command) {
        return trim(Shell::exec(command));
    };

    const std::string ip = execTrimmed("ip addr show wlan0 2>/dev/null | awk '/inet / {split($2,a,\"/\"); print a[1]; exit}'");
    const std::string deviceIdRaw = execTrimmed("cat /proc/sys/kernel/random/uuid 2>/dev/null || cat /etc/machine-id 2>/dev/null");
    const std::string model = execTrimmed("uname -m");
    const std::string version = execTrimmed("uname -r");
    const std::string kernel = execTrimmed("uname -s");
    const std::string storageOutput = Shell::exec("df -h /");
    const std::string batteryOutput = execTrimmed("hal-battery 2>/dev/null");
    const std::string networkOutput = execTrimmed("ip -4 addr show");
    const std::string mac = execTrimmed("cat /sys/class/net/wlan0/address 2>/dev/null || cat /sys/class/net/eth0/address 2>/dev/null");

    result["ip"] = ip.empty() ? std::string("未知") : ip;
    result["deviceId"] = deviceIdRaw.empty() ? std::string("未知") : deviceIdRaw.substr(0, std::min<size_t>(16, deviceIdRaw.size()));
    result["deviceName"] = model.empty() ? std::string("未知") : model;
    result["systemVersion"] = trim(kernel + " " + version).empty() ? std::string("未知") : trim(kernel + " " + version);
    result["networkType"] = networkOutput.find("wlan") != std::string::npos ? std::string("WiFi")
        : (networkOutput.find("eth") != std::string::npos ? std::string("Ethernet") : std::string("未知"));
    result["mac"] = mac.empty() ? std::string("未知") : toUpper(mac);

    Bson::object storage;
    storage["total"] = std::string("未知");
    storage["used"] = std::string("未知");
    storage["free"] = std::string("未知");
    std::istringstream storageStream(storageOutput);
    std::string headerLine;
    std::string dataLine;
    std::getline(storageStream, headerLine);
    std::getline(storageStream, dataLine);
    if (!dataLine.empty()) {
        std::istringstream lineStream(dataLine);
        std::vector<std::string> parts;
        std::string part;
        while (lineStream >> part) {
            parts.push_back(part);
        }
        if (parts.size() >= 4) {
            storage["total"] = parts[1];
            storage["used"] = parts[2];
            storage["free"] = parts[3];
        }
    }
    result["storage"] = storage;

    std::string batteryPercent = "不可用";
    std::smatch batteryMatch;
    std::regex batteryRegex("capacity:(\\d+)");
    if (std::regex_search(batteryOutput, batteryMatch, batteryRegex)) {
        batteryPercent = batteryMatch[1].str() + "%";
    }
    result["batteryPercent"] = batteryPercent;

    return result;
}
