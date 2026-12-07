#include "JSShell.hpp"
#include <Exceptions/AssertFailed.hpp>
#include <algorithm>
#include <cctype>
#include <cerrno>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <dirent.h>
#include <fstream>
#include <limits.h>
#include <map>
#include <mutex>
#include <regex>
#include <set>
#include <sstream>
#include <stdexcept>
#include <string>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <sys/select.h>
#include <memory>
#include <netinet/in.h>
#include <arpa/inet.h>
#include <unistd.h>
#include <thread>
#include <condition_variable>
#include <vector>

namespace {

static const std::string DIRECTORY_LOG_FILE = "/userdisk/Favorite/logs/directory-source.log";
static const std::string HTTP_SERVER_LOG_FILE = "/userdisk/Favorite/logs/http-server.log";

struct StreamCallbackContext {
    JSShell* shell = nullptr;
    std::string requestId;
    std::string buffer;
};

static std::string trim(const std::string& value)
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

static std::string toUpper(std::string value)
{
    std::transform(value.begin(), value.end(), value.begin(), [](unsigned char c) {
        return static_cast<char>(std::toupper(c));
    });
    return value;
}

static size_t writeCallback(void* contents, size_t size, size_t nmemb, void* userp)
{
    ((std::string*)userp)->append((char*)contents, size * nmemb);
    return size * nmemb;
}

// [2.1.36] In-flight download cancellation.
//
// `httpDownload` runs on a detached thread and used to be unstoppable: the only
// way to end a transfer was to wait for it (or kill the app). The downloads page
// now offers 停止, so each transfer carries a `downloadId` and polls this set from
// its curl progress callback — returning 1 from that callback makes curl abort
// with CURLE_ABORTED_BY_CALLBACK on the next chunk.
static std::mutex g_downloadCancelMutex;
static std::set<std::string> g_cancelledDownloads;

static bool downloadCancelled(const std::string& downloadId)
{
    if (downloadId.empty()) {
        return false;
    }
    std::lock_guard<std::mutex> lock(g_downloadCancelMutex);
    return g_cancelledDownloads.find(downloadId) != g_cancelledDownloads.end();
}

static void clearDownloadCancel(const std::string& downloadId)
{
    if (downloadId.empty()) {
        return;
    }
    std::lock_guard<std::mutex> lock(g_downloadCancelMutex);
    g_cancelledDownloads.erase(downloadId);
}

static int downloadProgressCallback(void* userdata, curl_off_t, curl_off_t, curl_off_t, curl_off_t)
{
    const std::string* downloadId = static_cast<const std::string*>(userdata);
    return (downloadId && downloadCancelled(*downloadId)) ? 1 : 0;
}

/** Clears the cancel flag when a transfer ends, whatever the outcome.
 *
 *  Deliberately NOT cleared at the start: the user can hit 停止 in the window
 *  between `httpDownload` being posted and its worker thread picking up the id,
 *  and wiping the flag there would make that stop silently do nothing. Clearing
 *  on exit keeps a stale flag from aborting a later retry of the same song. */
struct DownloadCancelGuard {
    std::string downloadId;
    explicit DownloadCancelGuard(std::string id) : downloadId(std::move(id)) {}
    ~DownloadCancelGuard() { clearDownloadCancel(downloadId); }
};

static HttpRequestOptions parseRequestOptions(const Bson& value)
{
    ASSERT(value.is_object());

    HttpRequestOptions options;
    const auto& obj = value.object_items();

    const auto methodIter = obj.find("method");
    if (methodIter != obj.end() && methodIter->second.is_string() && !methodIter->second.string_value().empty()) {
        options.method = toUpper(methodIter->second.string_value());
    }

    const auto urlIter = obj.find("url");
    ASSERT(urlIter != obj.end());
    ASSERT(urlIter->second.is_string());
    options.url = urlIter->second.string_value();

    const auto bodyIter = obj.find("body");
    if (bodyIter != obj.end() && bodyIter->second.is_string()) {
        options.body = bodyIter->second.string_value();
    }

    const auto headersIter = obj.find("headers");
    if (headersIter != obj.end()) {
        if (headersIter->second.is_array()) {
            for (const auto& item : headersIter->second.array_items()) {
                if (item.is_string()) {
                    options.headers.push_back(item.string_value());
                }
            }
        } else if (headersIter->second.is_object()) {
            for (const auto& item : headersIter->second.object_items()) {
                if (item.second.is_string()) {
                    options.headers.push_back(item.first + ": " + item.second.string_value());
                }
            }
        }
    }

    const auto timeoutIter = obj.find("timeout");
    if (timeoutIter != obj.end() && timeoutIter->second.is_number()) {
        options.timeout = timeoutIter->second.int_value();
    }

    const auto connectTimeoutIter = obj.find("connectTimeout");
    if (connectTimeoutIter != obj.end() && connectTimeoutIter->second.is_number()) {
        options.connectTimeout = connectTimeoutIter->second.int_value();
    }

    const auto followLocationIter = obj.find("followLocation");
    if (followLocationIter != obj.end() && followLocationIter->second.is_bool()) {
        options.followLocation = followLocationIter->second.bool_value();
    }

    // [2.1.36] Cancellation token (see HttpRequestOptions::downloadId).
    const auto downloadIdIter = obj.find("downloadId");
    if (downloadIdIter != obj.end() && downloadIdIter->second.is_string()) {
        options.downloadId = downloadIdIter->second.string_value();
    }
    const auto includeHeadersIter = obj.find("includeResponseHeaders");
    if (includeHeadersIter != obj.end() && includeHeadersIter->second.is_bool()) {
        options.includeResponseHeaders = includeHeadersIter->second.bool_value();
    }

    return options;
}

// [RECOVERED] exact -- headerCallback (native/funcs/0880) is defined further down
// in this file; forward-declared here because performRequest (native/funcs/0912)
// passes its address to curl via CURLOPT_HEADERFUNCTION.
static size_t headerCallback(char* buffer, size_t size, size_t nitems, void* userdata);

static void applyRequestOptions(CURL* curl, const HttpRequestOptions& options, std::string* responseData)
{
    curl_easy_setopt(curl, CURLOPT_URL, options.url.c_str());
    curl_easy_setopt(curl, CURLOPT_SSL_VERIFYPEER, 0L);
    curl_easy_setopt(curl, CURLOPT_SSL_VERIFYHOST, 0L);
    curl_easy_setopt(curl, CURLOPT_FOLLOWLOCATION, options.followLocation ? 1L : 0L);
    curl_easy_setopt(curl, CURLOPT_TIMEOUT, options.timeout > 0 ? options.timeout : 30L);
    curl_easy_setopt(curl, CURLOPT_CONNECTTIMEOUT, options.connectTimeout > 0 ? options.connectTimeout : 10L);
    curl_easy_setopt(curl, CURLOPT_WRITEFUNCTION, writeCallback);
    curl_easy_setopt(curl, CURLOPT_WRITEDATA, responseData);

    if (options.method == "POST") {
        curl_easy_setopt(curl, CURLOPT_POST, 1L);
    } else if (options.method != "GET") {
        curl_easy_setopt(curl, CURLOPT_CUSTOMREQUEST, options.method.c_str());
    }

    if (!options.body.empty()) {
        curl_easy_setopt(curl, CURLOPT_POSTFIELDS, options.body.c_str());
        curl_easy_setopt(curl, CURLOPT_POSTFIELDSIZE, options.body.size());
    }
}

static Bson performRequest(const HttpRequestOptions& options)
{
    CURL* curl = curl_easy_init();
    if (!curl) {
        throw std::runtime_error("curl init failed");
    }

    std::string responseData;
    std::map<std::string, std::string> responseHeaders;
    struct curl_slist* headers = nullptr;
    for (const auto& header : options.headers) {
        headers = curl_slist_append(headers, header.c_str());
    }
    if (headers) {
        curl_easy_setopt(curl, CURLOPT_HTTPHEADER, headers);
    }

    applyRequestOptions(curl, options, &responseData);

    // [RECOVERED] exact -- native/funcs/0912 performRequest @0x2d91c..0x2d988:
    //   ldrb  w0, [x21, #169]        ; options.includeResponseHeaders
    //   cbnz  w0, .header_wiring
    //   adrp/add x2, &(anon)::headerCallback  (0x29bf8)
    //   mov   w1, #0x4e6f            ; CURLOPT_HEADERFUNCTION (20079)
    //   mov   w1, #0x272d            ; CURLOPT_HEADERDATA (10029) = &responseHeaders
    if (options.includeResponseHeaders) {
        curl_easy_setopt(curl, CURLOPT_HEADERFUNCTION, headerCallback);
        curl_easy_setopt(curl, CURLOPT_HEADERDATA, &responseHeaders);
    }

    CURLcode res = curl_easy_perform(curl);
    long statusCode = 0;
    curl_easy_getinfo(curl, CURLINFO_RESPONSE_CODE, &statusCode);

    if (headers) {
        curl_slist_free_all(headers);
    }
    curl_easy_cleanup(curl);

    if (res != CURLE_OK) {
        throw std::runtime_error(curl_easy_strerror(res));
    }

    Bson::object result;
    result["status"] = static_cast<int>(statusCode);
    result["body"] = responseData;
    // [RECOVERED] exact -- native/funcs/0912 @0x2da80..0x2dc44: when
    // options.includeResponseHeaders is set, the header map collected by
    // headerCallback is converted to a Bson object and stored under the
    // "headers" key (rodata @0x516ce == "headers"; "status"@0x51de3,
    // "body"@0x516c9 are the two keys emitted unconditionally).
    if (options.includeResponseHeaders) {
        Bson::object headerObject;
        for (const auto& entry : responseHeaders) {
            headerObject[entry.first] = entry.second;
        }
        result["headers"] = headerObject;
    }
    return result;
}

static FileWriteOptions parseWriteOptions(const Bson& value)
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

static std::string parentPathOf(const std::string& path)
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

static bool ensureDirectoryExists(const std::string& path)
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

static std::string readTextFile(const std::string& path)
{
    std::ifstream input(path, std::ios::binary);
    if (!input.is_open()) {
        throw std::runtime_error("failed to open file");
    }
    std::ostringstream buffer;
    buffer << input.rdbuf();
    return buffer.str();
}

static void writeTextFile(const std::string& path, const std::string& content)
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

static bool fileExistsAtPath(const std::string& path)
{
    struct stat st;
    return stat(path.c_str(), &st) == 0;
}

static void removeFileAtPath(const std::string& path)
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

static void appendDirectoryLog(const std::string& source, const std::string& dirPath, const std::string& output)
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

static void appendHttpServerLog(const std::string& message)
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

static std::string urlEncodePath(const std::string& path)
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

static std::string getHttpServerBaseUrl(int port)
{
    return std::string("http://127.0.0.1:") + std::to_string(port);
}

static Bson::object buildMusicFileInfo(const std::string& path, long long size)
{
    const size_t slashPos = path.find_last_of('/');
    const std::string name = slashPos == std::string::npos ? path : path.substr(slashPos + 1);
    Bson::object item;
    item["name"] = name;
    item["path"] = path;
    // [FIXED] `size` arrives as a long long but was narrowed to a 32-bit int,
    // so any file >= 2 GiB (a FLAC album, a downloaded video) showed a
    // NEGATIVE size in the music library, and size sorting was wrong.
    // Bson carries int64 natively, so store it as-is.
    item["size"] = static_cast<double>(size); // [FIXED] Bson has no long-long ctor; double is exact to 2^53
    return item;
}

static Bson::array listMusicFiles(const std::string& dirPath)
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

// [2.1.34] One native walk of the whole music library.
//
// The JS scan used to call `listDirectory` per directory — one `popen("find …")`
// each, serially — and then one `fileExists` + `readFile` + `JSON.parse` per
// audio file for its sidecar. A library of N songs in D folders cost D shell
// spawns plus 2N JS↔native round trips on every launch. This walks the tree
// with opendir/stat in one pass, parses the sidecars and the
// `<name>.collection.json` manifests in-process, and hands JS a single object.
//
// Returns { files: [{name,path,size,isDirectory}],
//           metas: { <audio path>: <sidecar object> },
//           manifests: { <dir path>: <manifest object> } }.
// Non-audio, non-sidecar files are still listed so the JS keeps the cover map.
static std::string toLowerAscii(const std::string& value)
{
    std::string lower(value);
    for (char& ch : lower) {
        if (ch >= 'A' && ch <= 'Z') {
            ch = static_cast<char>(ch - 'A' + 'a');
        }
    }
    return lower;
}

static bool endsWithNoCase(const std::string& value, const std::string& suffix)
{
    if (value.size() < suffix.size()) {
        return false;
    }
    return toLowerAscii(value.substr(value.size() - suffix.size())) == toLowerAscii(suffix);
}

static Bson parseJsonSidecar(const std::string& path, bool& ok)
{
    ok = false;
    try {
        std::string content = readTextFile(path);
        if (trim(content).empty()) {
            return Bson();
        }
        std::string err;
        Bson parsed = Bson::parse(content, err);
        if (err.empty() && parsed.is_object()) {
            ok = true;
            return parsed;
        }
    } catch (...) {
        /* unreadable sidecar: the caller falls back to filename parsing */
    }
    return Bson();
}

static void scanMusicLibraryWalk(const std::string& dir, int depth,
                                std::vector<Bson>& files,
                                Bson::object& metas,
                                Bson::object& manifests,
                                std::map<std::string, bool>& seenDirs)
{
    if (depth > 8) {
        return; // guard against symlink loops; the library is 2-3 levels deep
    }
    DIR* handle = opendir(dir.c_str());
    if (!handle) {
        return;
    }
    std::vector<std::string> subdirs;
    struct dirent* entry = nullptr;
    while ((entry = readdir(handle)) != nullptr) {
        const std::string name = entry->d_name;
        if (name == "." || name == "..") {
            continue;
        }
        std::string path = dir;
        if (path.empty() || path[path.size() - 1] != '/') {
            path += '/';
        }
        path += name;
        struct stat st;
        if (lstat(path.c_str(), &st) != 0) {
            continue;
        }
        const bool isDir = S_ISDIR(st.st_mode) != 0;
        const bool isFile = S_ISREG(st.st_mode) != 0;
        if (!isDir && !isFile) {
            continue;
        }
        Bson::object item;
        item["name"] = name;
        item["path"] = path;
        item["size"] = isFile ? static_cast<double>(st.st_size) : 0.0;
        item["isDirectory"] = isDir;
        files.push_back(Bson(item));
        if (isDir) {
            if (!seenDirs[path]) {
                subdirs.push_back(path);
            }
            continue;
        }
        if (endsWithNoCase(name, ".collection.json")) {
            bool ok = false;
            Bson manifest = parseJsonSidecar(path, ok);
            if (ok) {
                manifests[dir] = manifest;
            }
            continue;
        }
        // Sidecars are `<stem>.json` next to `<stem>.<audio ext>`. Pair them by
        // stem in the same directory so `A.mp3` never picks up `A.live.json`.
        const size_t dot = name.rfind('.');
        if (dot == std::string::npos || dot == 0) {
            continue;
        }
        const std::string stem = name.substr(0, dot);
        const std::string ext = toLowerAscii(name.substr(dot + 1));
        static const char* const kAudioExt[] = { "mp3", "flac", "wav", "m4a", "aac", "ogg", "ape" };
        bool isAudio = false;
        for (const char* candidate : kAudioExt) {
            if (ext == candidate) {
                isAudio = true;
                break;
            }
        }
        if (!isAudio) {
            continue;
        }
        const std::string metaPath = dir + (dir.empty() || dir[dir.size() - 1] != '/' ? "/" : "") + stem + ".json";
        bool ok = false;
        Bson meta = parseJsonSidecar(metaPath, ok);
        if (ok) {
            metas[path] = meta;
        }
    }
    closedir(handle);
    std::sort(subdirs.begin(), subdirs.end());
    for (const std::string& sub : subdirs) {
        if (seenDirs[sub]) {
            continue;
        }
        seenDirs[sub] = true;
        scanMusicLibraryWalk(sub, depth + 1, files, metas, manifests, seenDirs);
    }
}

static Bson scanMusicLibraryNative(const std::vector<std::string>& roots)
{
    Bson::array files;
    Bson::object metas;
    Bson::object manifests;
    std::map<std::string, bool> seenDirs;
    for (const std::string& root : roots) {
        std::string normalized = root;
        while (normalized.size() > 1 && normalized[normalized.size() - 1] == '/') {
            normalized.erase(normalized.size() - 1);
        }
        if (seenDirs[normalized]) {
            continue;
        }
        seenDirs[normalized] = true;
        std::vector<Bson> rootFiles;
        scanMusicLibraryWalk(normalized, 0, rootFiles, metas, manifests, seenDirs);
        files.insert(files.end(), rootFiles.begin(), rootFiles.end());
    }
    Bson::object result;
    result["files"] = Bson(files);
    result["metas"] = Bson(metas);
    result["manifests"] = Bson(manifests);
    return Bson(result);
}

static Bson::array listDirectoryEntries(const std::string& dirPath)
{
    Bson::array results;
    std::string escapedDirPath = dirPath;    size_t quotePos = 0;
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
        // [FIXED] The shell command above prints the full words
        // "directory" and "file", but this compared against the single
        // letter "d" — which never matches, so EVERY entry (folders included)
        // was reported as a file. In the in-app file browser that meant
        // directories were sorted last (the comparator below keys off
        // type == "directory") and tapping one did nothing / showed 0 bytes.
        // The same off-by-a-word comparison is present in the surviving
        // PulseBox/jsapi/src/Shell/JSShellUtils.cpp and is fixed there too.
        item["type"] = parts[0] == "directory" ? std::string("directory") : std::string("file");
        long long size = 0;
        try {
            size = std::stoll(parts[1]);
        } catch (...) {
            size = 0;
        }
        // [FIXED] Was narrowed to a 32-bit int, so any file >= 2 GiB showed a
        // negative size in the file browser and size sorting was wrong.
        item["size"] = static_cast<double>(size); // [FIXED] Bson has no long-long ctor; double is exact to 2^53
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

static Bson parseLyricsContent(const std::string& content)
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
                // [FIXED] The "no translation yet" test was
                // `prevTranslation == "..."`, but "..." is ALSO the sentinel
                // written above for an empty lyric line
                // (item["text"] = text.empty() ? "..." : text). The two
                // meanings are indistinguishable, so for a bilingual LRC with
                // a blank line immediately before its translation line, the
                // translation was installed as the main text and the
                // translation slot stayed empty. Test for the key's presence
                // instead — that is the actual "not yet set" condition.
                const bool hasTranslation =
                    previous.object_items().find("translation") != previous.object_items().end();
                const std::string currentText = item["text"].string_value();
                if (!hasTranslation && currentText != previous["text"].string_value()) {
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

static Bson::object getDeviceInfoSnapshot()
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

// =============================================================================
//  [RECOVERED] anonymous-namespace helpers for src/Shell/JSShell.cpp
//  Reconstructed from the native disassembly of libjsapi_sixi.so (v1.6.56),
//  native/funcs/*.txt.  Every string literal below was verified byte-for-byte
//  against the artifact's .rodata.
//
//  Origin notes:
//    [EXACT]   order/behaviour read directly from the disassembly + rodata
//    [INFERRED] behaviour is certain, the exact C++ shape/name is chosen
//    [GUESS]    structural guess, verify on device
// =============================================================================

// -----------------------------------------------------------------------------
// ProxyResponseState + sendAll (support)
// ProxyResponseState layout recovered from the offsets used by
// proxyHeaderCallback / proxyBodyCallback / sendProxyHeaders:
//     +0  int  fd
//     +4  bool flag4      (unused selector in sendProxyHeaders)   [INFERRED]
//     +5  bool sendOk
//     +6  bool sent
//     +8  std::string statusLine
//     +40 std::vector<std::string> headers
// -----------------------------------------------------------------------------
struct ProxyResponseState {
    int fd = -1;
    bool flag4 = false;
    bool sendOk = false;
    bool sent = false;
    std::string statusLine;
    std::vector<std::string> headers;
};

// [EXACT] JSShellUtils.cpp:361 has the same body, but the artifact kept a
// (anonymous namespace)::sendAll(int, std::string) — restated here so this
// translation unit is self-contained.
static bool sendAll(int fd, const char* data, size_t length)
{
    size_t sent = 0;
    while (sent < length) {
        const ssize_t written = send(fd, data + sent, length - sent, 0);
        // [FIXED] A blocking send() returns -1/EINTR when a signal is
        // delivered — and this process raises signals routinely (SIGCHLD from
        // the system()/popen() calls in Shell::exec and
        // AudioBridge::ensureBluealsaRunning). The old code returned false on
        // that, which aborted the transfer mid-stream: the Bilibili player saw
        // a truncated body and stalled. EINTR is not a failure, it just means
        // "nothing was written yet, try again".
        if (written < 0) {
            if (errno == EINTR) {
                continue;
            }
            return false;
        }
        if (written == 0) {
            return false;
        }
        sent += static_cast<size_t>(written);
    }
    return true;
}

static bool sendAll(int fd, const std::string& data)
{
    return sendAll(fd, data.data(), data.size());
}

// [EXACT] '%XX' hex decode, '+' -> ' ' (identical to the surviving Utils copy).
static std::string decodeUrlPath(const std::string& path)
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

// [EXACT] HTML escaping (& < > ").
static std::string escapeHtml(const std::string& value)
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

// -----------------------------------------------------------------------------
// appendBody (native/funcs/0600) -- curl write callback -> std::string
//   total = size * nmemb
//   if (userdata && ptr && size != 0)  static_cast<std::string*>(userdata)->append(ptr, total)
//   return total
// -----------------------------------------------------------------------------
static size_t appendBody(char* ptr, size_t size, size_t nmemb, void* userdata)
{
    size_t total = size * nmemb;
    if (userdata != nullptr && ptr != nullptr && size != 0) {
        static_cast<std::string*>(userdata)->append(ptr, total);
    }
    return total;
}

// -----------------------------------------------------------------------------
// urlEncode (native/funcs/0592) -- RFC 3986 unreserved set.
//   reserve(size*3)
//   allowed: [A-Za-z0-9], '-', '.', '_', '~'
//   else '%' + hex[(c>>4)&0xF] + hex[c&0xF]   (uppercase hex table "0123456789ABCDEF")
// -----------------------------------------------------------------------------
static std::string urlEncode(const std::string& value)
{
    static const char* kHex = "0123456789ABCDEF";
    std::string out;
    out.reserve(value.size() * 3);
    for (unsigned char c : value) {
        if (std::isalnum(c) || c == '-' || c == '.' || c == '_' || c == '~') {
            out.push_back(static_cast<char>(c));
        } else {
            out.push_back('%');
            out.push_back(kHex[(c >> 4) & 0x0F]);
            out.push_back(kHex[c & 0x0F]);
        }
    }
    return out;
}

// -----------------------------------------------------------------------------
// headerCallback (native/funcs/0880) -- curl header callback ->
// std::map<std::string,std::string>  (keys lower-cased).
//   - no ':'            -> ignore
//   - key.empty()/value.empty() -> ignore
//   - existing key == "set-cookie" -> value = old + "\n" + new
//   - existing other key -> overwrite
// -----------------------------------------------------------------------------
static size_t headerCallback(char* buffer, size_t size, size_t nitems, void* userdata)
{
    auto* headers = static_cast<std::map<std::string, std::string>*>(userdata);
    size_t total = size * nitems;
    std::string line(buffer, total);
    size_t colon = line.find(':');
    if (colon == std::string::npos) {
        return total;
    }
    std::string key = trim(line.substr(0, colon));
    std::string value = trim(line.substr(colon + 1));
    if (key.empty() || value.empty()) {
        return total;
    }
    std::string lower = key;
    std::transform(lower.begin(), lower.end(), lower.begin(),
        [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
    auto it = headers->find(lower);
    if (it == headers->end()) {
        (*headers)[lower] = value;
    } else if (lower == "set-cookie") {
        it->second.append("\n" + value);
    } else {
        it->second = value;
    }
    return total;
}

// -----------------------------------------------------------------------------
// queryParameter (native/funcs/0762)
//   no '?' -> ""
//   split on '&'; key = decodeUrlPath(before '='); if key == name:
//       '=' missing -> ""
//       else return decodeUrlPath(after '=')
// -----------------------------------------------------------------------------
static std::string queryParameter(const std::string& url, const std::string& name)
{
    size_t q = url.find('?');
    if (q == std::string::npos) {
        return std::string();
    }
    std::istringstream stream(url.substr(q + 1));
    std::string pair;
    while (std::getline(stream, pair, '&')) {
        // [FIXED] getline() sets eofbit on the LAST pair even though it
        // extracted it successfully — the delimiter is simply absent because
        // there is nothing after it. The artifact really does test
        // `rdstate() & (badbit|eofbit)` here (mov w26,#0x5 ==
        // badbit|eofbit|failbit at 0x22858, `tst w0,w26` / `b.ne 0x22944`
        // at 0x22880), and 0x22944 constructs the empty-string return value —
        // so this is a faithful transcription of the shipped code, not a
        // transcription mistake. It is nevertheless a real bug: for
        // "a=1&b=2&url=X" the pair "url=X" is read correctly and then
        // discarded, so queryParameter() returns "" for the last parameter.
        // Only badbit means the extraction actually failed.
        if (stream.rdstate() & std::ios::badbit) {
            return std::string();
        }
        size_t eq = pair.find('=');
        std::string key = decodeUrlPath(pair.substr(0, eq));
        if (key != name) {
            continue;
        }
        if (eq == std::string::npos) {
            return std::string();
        }
        return decodeUrlPath(pair.substr(eq + 1));
    }
    return std::string();
}

// -----------------------------------------------------------------------------
// httpResponseHeader (native/funcs/0718) -- exact literal order:
//   "HTTP/1.1 " + status + "\r\n"
//   "Content-Type: " + contentType + "\r\n"
//   "Content-Length: " + contentLength + "\r\n"
//   "Accept-Ranges: bytes\r\n"
//   "Connection: close\r\n"
//   each extraHeader + "\r\n"
//   "\r\n"
// -----------------------------------------------------------------------------
static std::string httpResponseHeader(const std::string& status,
                                      const std::string& contentType,
                                      long long contentLength,
                                      const std::vector<std::string>& extraHeaders)
{
    std::ostringstream oss;
    oss << "HTTP/1.1 " << status << "\r\n";
    oss << "Content-Type: " << contentType << "\r\n";
    oss << "Content-Length: " << contentLength << "\r\n";
    oss << "Accept-Ranges: bytes\r\n";
    oss << "Connection: close\r\n";
    for (const auto& header : extraHeaders) {
        oss << header << "\r\n";
    }
    oss << "\r\n";
    return oss.str();
}

// -----------------------------------------------------------------------------
// mimeTypeForPath (native/funcs/0761) -- extension lower-cased, last '.',
// exact mapping verified against the artifact .rodata.  Unknown/no extension
// -> "application/octet-stream".
// -----------------------------------------------------------------------------
static std::string mimeTypeForPath(const std::string& path)
{
    std::string ext;
    const size_t dot = path.rfind('.');
    if (dot == std::string::npos) {
        ext = "";
    } else {
        ext = path.substr(dot + 1);
    }
    std::transform(ext.begin(), ext.end(), ext.begin(),
        [](unsigned char c) { return static_cast<char>(std::tolower(c)); });

    if (ext == "mp4")  return "video/mp4";
    if (ext == "mkv")  return "video/x-matroska";
    if (ext == "webm") return "video/webm";
    if (ext == "avi")  return "video/x-msvideo";
    if (ext == "mov")  return "video/quicktime";
    if (ext == "m4v")  return "video/x-m4v";
    if (ext == "mp3")  return "audio/mpeg";
    if (ext == "flac") return "audio/flac";
    if (ext == "wav")  return "audio/wav";
    if (ext == "m4a")  return "audio/mp4";
    if (ext == "ogg")  return "audio/ogg";
    if (ext == "png")  return "image/png";
    if (ext == "jpg" || ext == "jpeg") return "image/jpeg";
    if (ext == "gif")  return "image/gif";
    if (ext == "webp") return "image/webp";
    if (ext == "html" || ext == "htm") return "text/html; charset=utf-8";
    if (ext == "txt" || ext == "json" ||
        ext == "js" || ext == "css") return "text/plain; charset=utf-8";
    return "application/octet-stream";
}

// -----------------------------------------------------------------------------
// sendProxyHeaders -- (anonymous namespace)::sendProxyHeaders(ProxyResponseState*, long)
//   The plan lists only the compiler clone .constprop.836 (verdict c), so the
//   hand-written body is NOT in evidence.  Reconstructed from the clone's
//   disassembly; treat as [INFERRED]/[GUESS].
// -----------------------------------------------------------------------------
static bool sendProxyHeaders(ProxyResponseState* state, long /*unused*/)
{
    if (state == nullptr) {
        return false;
    }
    if (state->sendOk || state->sent) {
        return !state->sent;
    }
    std::ostringstream oss;
    oss << "HTTP/1.1 ";
    if (!state->statusLine.empty()) {
        const size_t space = state->statusLine.find(' ');
        if (space == std::string::npos) {
            oss << "200 OK";
        } else {
            oss << state->statusLine.substr(space + 1);
        }
    } else {
        oss << "200 OK";
    }
    oss << "\r\n";

    bool hasContentType = false;
    bool hasContentLength = false;
    for (const auto& header : state->headers) {
        const size_t colon = header.find(':');
        if (colon == std::string::npos) {
            continue;
        }
        const std::string key = toUpper(trim(header.substr(0, colon)));
        if (key == "TRANSFER-ENCODING" || key == "CONNECTION" ||
            key == "CONTENT-ENCODING") {
            continue;
        }
        if (key == "CONTENT-TYPE") {
            hasContentType = true;
        }
        if (key == "CONTENT-LENGTH") {
            hasContentLength = true;
        }
        oss << header << "\r\n";
    }
    // [FIXED] The original branches on hasContentType, NOT on
    // !hasContentLength. Decoded from the artifact at 0x242f8..0x24390:
    //   0x24324  w26 = hasContentLength   (kept for the later test)
    //   0x2432c  w22 = hasContentType
    //   0x24334  cbz  w22, 0x2434c        ; !hasContentType -> emit the fallback
    //   0x24338        << "Accept-Ranges: bytes\r\n"
    //   0x2434c        << "Content-Type: video/mp4\r\n"  ; then fall into 0x24338
    //   0x24360  ldrb w0, [x21,#4]        ; flag4
    //   0x24364  cbnz w0, 0x2437c
    //   0x24368        << "Connection: close\r\n\r\n"
    //   0x2437c  cbnz w26, 0x24368        ; flag4 && hasContentLength -> only Connection
    //   0x24380        << "Content-Length: 0\r\n"          ; flag4 && !hasContentLength
    // The recovered text had `if (!hasContentLength)` for the fallback, which
    // emitted a SECOND Content-Type header (and never the Content-Length: 0)
    // whenever the upstream sent a Content-Length but no Content-Type — the
    // normal case for the Bilibili stream proxy, whose upstream is a 302 to a
    // CDN that answers with Content-Length and no Content-Type. The duplicate
    // header makes the local player reject the response.
    if (!hasContentType) {
        oss << "Content-Type: video/mp4\r\n";
    }
    oss << "Accept-Ranges: bytes\r\n";
    if (state->flag4 && !hasContentLength) {
        oss << "Content-Length: 0\r\n";
    }
    oss << "Connection: close\r\n\r\n";

    state->sendOk = sendAll(state->fd, oss.str());
    state->sent = !state->sendOk;
    return state->sendOk;
}

// -----------------------------------------------------------------------------
// proxyHeaderCallback (native/funcs/0898)
//   userdata null or already sent -> return 0
//   line = trim(buffer, size*nitems)
//   if line starts with "HTTP/"  -> statusLine = line; headers.clear()
//   else if line non-empty       -> headers.push_back(line)
//   return size*nitems
// -----------------------------------------------------------------------------
static size_t proxyHeaderCallback(char* buffer, size_t size, size_t nitems, void* userdata)
{
    auto* state = static_cast<ProxyResponseState*>(userdata);
    if (state == nullptr || state->sent) {
        return 0;
    }
    size_t total = size * nitems;
    std::string line = trim(std::string(buffer, total));
    if (line.rfind("HTTP/", 0) == 0) {
        state->statusLine = line;
        state->headers.clear();
    } else if (!line.empty()) {
        state->headers.push_back(line);
    }
    return total;
}

// -----------------------------------------------------------------------------
// proxyBodyCallback (native/funcs/0788)
//   userdata null -> 0
//   if (!state->sendOk) if (!sendProxyHeaders(state, 0)) return 0
//   total = size*nmemb
//   if (!sendAll(state->fd, contents, total)) { state->sent = true; return 0; }
//   return total
// -----------------------------------------------------------------------------
static size_t proxyBodyCallback(void* contents, size_t size, size_t nmemb, void* userdata)
{
    auto* state = static_cast<ProxyResponseState*>(userdata);
    if (state == nullptr) {
        return 0;
    }
    if (!state->sendOk) {
        if (!sendProxyHeaders(state, 0)) {
            return 0;
        }
    }
    size_t total = size * nmemb;
    if (!sendAll(state->fd, static_cast<const char*>(contents), total)) {
        state->sent = true;
        return 0;
    }
    return total;
}

// -----------------------------------------------------------------------------
// readResolverArgs (native/funcs/0626)
//   Signature per PLANS/NATIVE-src_Shell_JSShell_cpp.md:
//     (anonymous namespace)::readResolverArgs(jqutil_dist::JQFunctionInfo&, QueuedAudioItem&)
//   QueuedAudioItem is not present in the surviving tree; layout is [INFERRED]
//   from the member offsets assigned (all std::string):
//       +0x00 field00, +0x20 field20(arg5), +0x40 field40(arg3),
//       +0x60 field60(arg1), +0x80 field80(arg2), +0xa0 fieldA0(arg4)
//   Loop i = 1..5 (bounded by info.Length()); JS_ToCString (null length in the
//   native JS_ToCStringLen2 call); skip null; free; assign.
// -----------------------------------------------------------------------------
struct QueuedAudioItem {
    std::string field00;
    std::string field20;
    std::string field40;
    std::string field60;
    std::string field80;
    std::string fieldA0;
};

static void readResolverArgs(JQFunctionInfo& info, QueuedAudioItem& item)
{
    const size_t count = info.Length();
    for (size_t i = 1; i <= 5 && i < count; ++i) {
        const char* raw = JS_ToCString(info.GetContext(), info[i]);
        if (raw == nullptr) {
            continue;
        }
        std::string value(raw);
        JS_FreeCString(info.GetContext(), raw);
        switch (i) {
            case 1: item.field60 = value; break;
            case 2: item.field80 = value; break;
            case 3: item.field40 = value; break;
            case 4: item.fieldA0 = value; break;
            case 5: item.field20 = value; break;
            default: break;
        }
    }
}

// -----------------------------------------------------------------------------
// handleHttpClient (native/funcs/0972, 2329 insns)
//   Raw-socket HTTP/1.1 request handler (the artifact replaced the surviving
//   tree's later HTTP-server revision).  Routes recovered from the
//   literal table:
//     any non GET/HEAD            -> 405 "405 Method Not Allowed"
//     HEAD/GET "/__ping__"        -> 200 "pong" (text/plain; charset=utf-8)
//     GET "/api/bilibili/stream"  -> curl stream proxy of ?url=, with ?backup=
//                                    and ?cookie=; 400 on invalid URL; 502 on
//                                    failure after trying backup
//     GET "/@file/..."            -> static file service + directory listing
//                                    with Range support (206 / 416 / 404)
//     otherwise                   -> 404 "404 Not Found"
//   [INFERRED] exact C++ control-flow shape; all literals are [EXACT].
// -----------------------------------------------------------------------------
static void handleHttpClient(int fd, const std::string& rootPath)
{
    // --- read until end of headers -------------------------------------------
    // [FIXED] The header read had no receive timeout and no size cap.
    //
    // (a) A client that connects and sends nothing (a dropped WiFi/BT peer, or
    //     the Bilibili player opening a probe connection) parked this thread in
    //     recv() forever. Every accepted client gets its own detached thread,
    //     so nothing bounded the count: the device slowly leaked one thread +
    //     one fd + an 8 KB stack each until fds or memory ran out. Nothing ever
    //     closed those fds, so a later startLocalHttpServer() could fail with
    //     EADDRINUSE even with SO_REUSEADDR set.
    //
    // (b) A header-less stream grew `request` without limit -> OOM.
    //
    // The server binds 0.0.0.0, so both are reachable from the LAN, not just
    // from the device itself.
    {
        struct timeval tv;
        tv.tv_sec = 10;
        tv.tv_usec = 0;
        setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
    }

    std::string request;
    char buffer[4096];
    // [FIXED] Cap the header block; anything larger is a malformed request.
    constexpr size_t kMaxHeaderBytes = 64 * 1024;
    while (request.find("\r\n\r\n") == std::string::npos) {
        const ssize_t n = recv(fd, buffer, sizeof(buffer), 0);
        if (n <= 0) {
            close(fd);
            return;
        }
        request.append(buffer, static_cast<size_t>(n));
        // [FIXED] Bail out once the header block exceeds the cap instead of
        // growing `request` until the process runs out of memory.
        if (request.size() > kMaxHeaderBytes) {
            close(fd);
            return;
        }
    }

    // --- request line: METHOD TARGET VERSION --------------------------------
    std::istringstream requestStream(request);
    std::string method;
    std::string target;
    std::string version;
    requestStream >> method >> target >> version;
    std::string restOfLine;
    std::getline(requestStream, restOfLine);

    // --- headers (UPPER-CASE keys) ------------------------------------------
    std::map<std::string, std::string> headers;
    std::string headerLine;
    while (std::getline(requestStream, headerLine)) {
        if (!headerLine.empty() && headerLine.back() == '\r') {
            headerLine.pop_back();
        }
        const size_t colon = headerLine.find(':');
        if (colon == std::string::npos) {
            continue;
        }
        headers[toUpper(trim(headerLine.substr(0, colon)))] =
            trim(headerLine.substr(colon + 1));
    }

    const bool isHead = (method == "HEAD");
    if (method != "GET" && !isHead) {
        const std::string body = "Method Not Allowed";
        const std::string resp = httpResponseHeader(
            "405 Method Not Allowed", "text/plain; charset=utf-8",
            static_cast<long long>(body.size()), {});
        sendAll(fd, resp);
        if (!isHead) {
            sendAll(fd, body);
        }
        appendHttpServerLog("http 405 " + target);
        close(fd);
        return;
    }

    // --- /__ping__ -----------------------------------------------------------
    if (target == "/__ping__") {
        const std::string body = "pong";
        const std::string resp = httpResponseHeader(
            "200 OK", "text/plain; charset=utf-8",
            static_cast<long long>(body.size()), {});
        sendAll(fd, resp);
        if (!isHead) {
            sendAll(fd, body);
        }
        close(fd);
        return;
    }

    // --- /api/bilibili/stream ------------------------------------------------
    if (target.rfind("/api/bilibili/stream", 0) == 0) {
        const std::string url = queryParameter(target, "url");
        const std::string backup = queryParameter(target, "backup");
        const std::string cookie = queryParameter(target, "cookie");
        appendHttpServerLog("bili proxy url=" + url.substr(0, 80));

        if (url.empty() ||
            (url.rfind("http://", 0) != 0 && url.rfind("https://", 0) != 0)) {
            const std::string body = "invalid upstream URL";
            const std::string resp = httpResponseHeader(
                "400 Bad Request", "text/plain; charset=utf-8",
                static_cast<long long>(body.size()), {});
            sendAll(fd, resp);
            if (!isHead) {
                sendAll(fd, body);
            }
            close(fd);
            return;
        }

        // Header list order verified from native/funcs/0972 (addr 0x512b0..):
        //   User-Agent, Accept, Referer, Origin, [Cookie], [Range]
        auto buildHeaders = [&]() -> struct curl_slist* {
            struct curl_slist* list = nullptr;
            list = curl_slist_append(list,
                "User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36");
            list = curl_slist_append(list, "Accept: */*");
            list = curl_slist_append(list, "Referer: https://www.bilibili.com/");
            list = curl_slist_append(list, "Origin: https://www.bilibili.com");
            if (!cookie.empty()) {
                list = curl_slist_append(list, ("Cookie: " + cookie).c_str());
            }
            auto rangeIt = headers.find("RANGE");
            if (rangeIt != headers.end() && !rangeIt->second.empty()) {
                list = curl_slist_append(list, ("Range: " + rangeIt->second).c_str());
            }
            return list;
        };

        // curl option sequence verified from native/funcs/0972 (addr 0x330ec..):
        //   URL, FOLLOWLOCATION=1, SSL_VERIFYPEER=0, SSL_VERIFYHOST=0,
        //   CONNECTTIMEOUT=10, TIMEOUT=0, NOSIGNAL=1, FAILONERROR=1,
        //   HTTPHEADER, HEADERFUNCTION, HEADERDATA, WRITEFUNCTION, WRITEDATA,
        //   and NOBODY=1 when the client request was a HEAD.
        auto performProxy = [&](const std::string& upstream,
                                bool headRequest,
                                long* outHttpCode,
                                bool* outSent) -> CURLcode {
            CURL* curl = curl_easy_init();
            if (curl == nullptr) {
                return CURLE_FAILED_INIT;
            }
            ProxyResponseState state;
            state.fd = fd;
            state.flag4 = headRequest;
            struct curl_slist* slist = buildHeaders();
            curl_easy_setopt(curl, CURLOPT_URL, upstream.c_str());
            curl_easy_setopt(curl, CURLOPT_FOLLOWLOCATION, 1L);
            curl_easy_setopt(curl, CURLOPT_SSL_VERIFYPEER, 0L);
            curl_easy_setopt(curl, CURLOPT_SSL_VERIFYHOST, 0L);
            curl_easy_setopt(curl, CURLOPT_CONNECTTIMEOUT, 10L);
            curl_easy_setopt(curl, CURLOPT_TIMEOUT, 0L);
            curl_easy_setopt(curl, CURLOPT_NOSIGNAL, 1L);
            curl_easy_setopt(curl, CURLOPT_FAILONERROR, 1L);
            curl_easy_setopt(curl, CURLOPT_HTTPHEADER, slist);
            curl_easy_setopt(curl, CURLOPT_HEADERFUNCTION, proxyHeaderCallback);
            curl_easy_setopt(curl, CURLOPT_HEADERDATA, &state);
            curl_easy_setopt(curl, CURLOPT_WRITEFUNCTION, proxyBodyCallback);
            curl_easy_setopt(curl, CURLOPT_WRITEDATA, &state);
            if (headRequest) {
                curl_easy_setopt(curl, CURLOPT_NOBODY, 1L);
            }
            const CURLcode result = curl_easy_perform(curl);
            *outHttpCode = 0;
            curl_easy_getinfo(curl, CURLINFO_RESPONSE_CODE, outHttpCode);
            *outSent = state.sendOk;
            if (slist != nullptr) {
                curl_slist_free_all(slist);
            }
            curl_easy_cleanup(curl);
            return result;
        };

        // Candidate list: {url} + ({backup} if non-empty).
        std::vector<std::string> candidates;
        candidates.push_back(url);
        if (!backup.empty()) {
            candidates.push_back(backup);
        }

        const std::string body = "502 Bad Gateway";
        bool delivered = false;
        for (size_t i = 0; i < candidates.size(); ++i) {
            long httpCode = 0;
            bool sent = false;
            const CURLcode result = performProxy(candidates[i], isHead, &httpCode, &sent);
            if (sent) {
                delivered = true;
                break;
            }
            if (result != CURLE_OK) {
                appendHttpServerLog(std::string("Bilibili CDN request failed: ") +
                                    curl_easy_strerror(result));
            }
            if (i + 1 < candidates.size()) {
                appendHttpServerLog("Bilibili CDN returned HTTP " +
                                    std::to_string(httpCode) +
                                    "; trying a backup CDN");
            }
        }
        if (!delivered) {
            const std::string resp = httpResponseHeader(
                "502 Bad Gateway", "text/plain; charset=utf-8",
                static_cast<long long>(body.size()), {});
            sendAll(fd, resp);
            if (!isHead) {
                sendAll(fd, body);
            }
        }
        close(fd);
        return;
    }

    // --- /@file/ -------------------------------------------------------------
    if (target.rfind("/@file/", 0) == 0) {
        std::string relative = decodeUrlPath(target.substr(7));
        const size_t queryPos = relative.find('?');
        if (queryPos != std::string::npos) {
            relative = relative.substr(0, queryPos);
        }

        std::string full = rootPath;
        if (!full.empty() && full.back() == '/') {
            full.pop_back();
        }
        full += "/" + relative;

        char resolved[PATH_MAX];
        if (realpath(full.c_str(), resolved) == nullptr) {
            const std::string body = "Not Found";
            const std::string resp = httpResponseHeader(
                "404 Not Found", "text/plain; charset=utf-8",
                static_cast<long long>(body.size()), {});
            sendAll(fd, resp);
            if (!isHead) {
                sendAll(fd, body);
            }
            close(fd);
            return;
        }

        struct stat st;
        if (stat(resolved, &st) != 0) {
            const std::string body = "Not Found";
            const std::string resp = httpResponseHeader(
                "404 Not Found", "text/plain; charset=utf-8",
                static_cast<long long>(body.size()), {});
            sendAll(fd, resp);
            if (!isHead) {
                sendAll(fd, body);
            }
            close(fd);
            return;
        }

        if (S_ISDIR(st.st_mode)) {
            std::ostringstream html;
            html << "<!doctype html><meta charset=\"utf-8\"><title>PulseBox files</title>";
            html << "<h1>PulseBox files</h1><p>" << escapeHtml(target) << "</p><ul>";
            html << "<li><a href=\"../\">..</a></li>";
            DIR* dir = opendir(resolved);
            std::vector<std::string> names;
            if (dir != nullptr) {
                struct dirent* entry;
                while ((entry = readdir(dir)) != nullptr) {
                    const std::string name = entry->d_name;
                    if (name == "." || name == "..") {
                        continue;
                    }
                    names.push_back(name);
                }
                closedir(dir);
            }
            std::sort(names.begin(), names.end());
            for (const auto& name : names) {
                html << "<li><a href=\"" << urlEncodePath(name) << "\">"
                     << escapeHtml(name) << "</a></li>";
            }
            html << "</ul>";
            const std::string body = html.str();
            const std::string resp = httpResponseHeader(
                "200 OK", "text/html; charset=utf-8",
                static_cast<long long>(body.size()), {});
            sendAll(fd, resp);
            if (!isHead) {
                sendAll(fd, body);
            }
            close(fd);
            return;
        }

        const long long fileSize = static_cast<long long>(st.st_size);
        long long start = 0;
        long long end = fileSize > 0 ? fileSize - 1 : 0;
        bool partial = false;
        std::string contentRange;

        auto rangeIt = headers.find("RANGE");
        if (rangeIt != headers.end() && rangeIt->second.rfind("bytes=", 0) == 0) {
            const std::string spec = rangeIt->second.substr(6);
            const size_t dash = spec.find('-');
            if (dash != std::string::npos) {
                const std::string startText = spec.substr(0, dash);
                const std::string endText = spec.substr(dash + 1);
                if (!startText.empty()) {
                    // [FIXED] std::stoll throws std::invalid_argument /
                    // std::out_of_range. handleHttpClient is a static free
                    // function invoked from a detached std::thread with no
                    // try/catch anywhere on that path (see the thread spawn
                    // below), so a single malformed Range header from any
                    // client on the LAN unwound straight into std::terminate
                    // and aborted the whole miniapp process mid-playback.
                    // The surviving JSShellUtils.cpp::parseRangeHeader already
                    // guards this; mirror it here.
                    try {
                        start = std::stoll(startText);
                    } catch (...) {
                        start = 0;
                    }
                }
                if (!endText.empty()) {
                    try {
                        end = std::stoll(endText);
                    } catch (...) {
                        end = fileSize - 1;
                    }
                }
                if (start < 0 || start >= fileSize ||
                    (end != -1 && end < start)) {
                    std::ostringstream h;
                    h << "Content-Range: bytes */" << fileSize;
                    const std::string body = "416 Range Not Satisfiable";
                    const std::string resp = httpResponseHeader(
                        "416 Range Not Satisfiable", "text/plain; charset=utf-8",
                        static_cast<long long>(body.size()), {h.str()});
                    sendAll(fd, resp);
                    if (!isHead) {
                        sendAll(fd, body);
                    }
                    close(fd);
                    return;
                }
                if (end == -1 || end >= fileSize) {
                    end = fileSize - 1;
                }
                partial = true;
                std::ostringstream h;
                h << "Content-Range: bytes " << start << "-" << end << "/" << fileSize;
                contentRange = h.str();
            }
        }

        long long length = end - start + 1;
        if (length < 0) {
            length = 0;
        }
        std::vector<std::string> extra;
        if (partial) {
            extra.push_back(contentRange);
        }
        const std::string status = partial ? "206 Partial Content" : "200 OK";
        const std::string resp = httpResponseHeader(
            status, mimeTypeForPath(resolved), length, extra);
        sendAll(fd, resp);

        if (!isHead && length > 0) {
            std::ifstream input(resolved, std::ios::binary);
            if (input.is_open()) {
                input.seekg(start, std::ios::beg);
                std::vector<char> chunk(64 * 1024);
                long long remaining = length;
                while (remaining > 0) {
                    const std::streamsize want = static_cast<std::streamsize>(
                        std::min<long long>(remaining, static_cast<long long>(chunk.size())));
                    input.read(chunk.data(), want);
                    const std::streamsize got = input.gcount();
                    if (got <= 0) {
                        break;
                    }
                    if (!sendAll(fd, chunk.data(), static_cast<size_t>(got))) {
                        break;
                    }
                    remaining -= got;
                }
            }
        }
        appendHttpServerLog("http file " + target);
        close(fd);
        return;
    }

    // --- fallback ------------------------------------------------------------
    const std::string body = "Not Found";
    const std::string resp = httpResponseHeader(
        "404 Not Found", "text/plain; charset=utf-8",
        static_cast<long long>(body.size()), {});
    sendAll(fd, resp);
    if (!isHead) {
        sendAll(fd, body);
    }
    close(fd);
}

}  // namespace

JSShell::JSShell() {}
JSShell::~JSShell() {}

void JSShell::initialize(JQFunctionInfo& info)
{
    try {
        ASSERT(info.Length() == 0);
        std::lock_guard<std::mutex> lock(mutex);
        shell = std::make_unique<Shell>();
        info.GetReturnValue().Set(true);
    } catch (const std::exception& e) {
        info.GetReturnValue().ThrowInternalError(e.what());
    }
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

// [2.1.24] Multi-connection segmented download. NetEase's CDN throttles
// ONE connection to well under the pen's link speed; 4 parallel Range
// requests roughly quadruple throughput. Falls back to a single connection
// when the server omits Content-Length or ignores Range (206 not returned).
static size_t headerSinkCallback(char* buf, size_t size, size_t n, void* ud)
{
    static_cast<std::string*>(ud)->append(buf, size * n);
    return size * n;
}

struct SegmentState {
    FILE* file = nullptr;
    long expected = -1;
    long status = 0;
};

static size_t segmentWriteCallback(void* ptr, size_t size, size_t nmemb, void* userdata)
{
    SegmentState* seg = static_cast<SegmentState*>(userdata);
    if (!seg || !seg->file) return 0;
    return fwrite(ptr, size, nmemb, seg->file);
}

// Probe with a 1-byte GET + Range instead of HEAD: it exercises exactly the
// same write-callback path as the real download (no CURLOPT_HEADER /
// CURLOPT_HEADERDATA, which crashed inside libcurl 7.58's
// Curl_client_chop_write with fwrite(NULL) on the first real use). The
// Content-Range header of the 206 gives the total size.
struct ProbeState {
    std::string body;
    std::string headers;
};

static size_t probeBodyCallback(void* ptr, size_t size, size_t nmemb, void* ud)
{
    static_cast<ProbeState*>(ud)->body.append(static_cast<char*>(ptr), size * nmemb);
    return size * nmemb;
}

static long probeContentLength(const HttpRequestOptions& options, bool* acceptsRanges)
{
    *acceptsRanges = false;
    CURL* curl = curl_easy_init();
    if (!curl) return -1;
    ProbeState st;
    curl_easy_setopt(curl, CURLOPT_URL, options.url.c_str());
    curl_easy_setopt(curl, CURLOPT_RANGE, "0-0");
    curl_easy_setopt(curl, CURLOPT_FOLLOWLOCATION, options.followLocation ? 1L : 0L);
    curl_easy_setopt(curl, CURLOPT_CONNECTTIMEOUT, options.connectTimeout > 0 ? options.connectTimeout : 10L);
    curl_easy_setopt(curl, CURLOPT_TIMEOUT, 15L);
    curl_easy_setopt(curl, CURLOPT_WRITEFUNCTION, probeBodyCallback);
    curl_easy_setopt(curl, CURLOPT_WRITEDATA, &st);
    curl_easy_setopt(curl, CURLOPT_HEADERFUNCTION, headerSinkCallback);
    curl_easy_setopt(curl, CURLOPT_HEADERDATA, &st.headers);
    curl_easy_setopt(curl, CURLOPT_USERAGENT, "Mozilla/5.0 (Linux; Android 8.1) NetEaseMusic/2.1");
    struct curl_slist* headers = nullptr;
    for (const auto& h : options.headers) headers = curl_slist_append(headers, h.c_str());
    if (headers) curl_easy_setopt(curl, CURLOPT_HTTPHEADER, headers);
    CURLcode res = curl_easy_perform(curl);
    long status = 0;
    curl_easy_getinfo(curl, CURLINFO_RESPONSE_CODE, &status);
    curl_easy_cleanup(curl);
    if (headers) curl_slist_free_all(headers);
    if (res != CURLE_OK) return -1;
    std::string lower = st.headers;
    std::transform(lower.begin(), lower.end(), lower.begin(), [](unsigned char c) { return std::tolower(c); });
    // content-range: bytes 0-0/12345678   (total may be "*" = unknown)
    long total = -1;
    const size_t cr = lower.find("content-range:");
    if (cr != std::string::npos) {
        const size_t slash = lower.find('/', cr);
        if (slash != std::string::npos) {
            total = strtol(lower.c_str() + slash + 1, nullptr, 10);
        }
    }
    if (status == 206 && total > 0) {
        *acceptsRanges = true;
        return total;
    }
    // No Range support (server answered 200 with the whole body): fall back to
    // the single-connection download.
    return -1;
}

// Returns the HTTP status (first segment) or 0 on transport failure.
// Writes the assembled file to `filePath`.
static long downloadSegmented(const HttpRequestOptions& options, const std::string& filePath, long total, int segments)
{
    CURLM* multi = curl_multi_init();
    if (!multi) return 0;
    std::vector<CURL*> handles;
    std::vector<SegmentState> states;
    // curl keeps &states[i] in CURLOPT_WRITEDATA; a later push_back that grew
    // the vector would dangle every earlier pointer (2.1.26 crashed in
    // fwrite with a garbage FILE* for exactly this reason).
    states.reserve(static_cast<size_t>(segments));
    std::vector<std::string> partPaths;
    std::vector<std::string> ranges;
    long chunk = total / segments;
    long pos = 0;
    for (int i = 0; i < segments; ++i) {
        long end = (i == segments - 1) ? total - 1 : pos + chunk - 1;
        if (pos > end) break;
        CURL* curl = curl_easy_init();
        if (!curl) continue;
        std::string partPath = filePath + ".part" + std::to_string(i);
        FILE* f = fopen(partPath.c_str(), "wb");
        if (!f) { curl_easy_cleanup(curl); continue; }
        SegmentState st; st.file = f; st.expected = end - pos + 1;
        states.push_back(st);
        partPaths.push_back(partPath);
        std::string range = std::to_string(pos) + "-" + std::to_string(end);
        ranges.push_back(range);
        curl_easy_setopt(curl, CURLOPT_URL, options.url.c_str());
        curl_easy_setopt(curl, CURLOPT_RANGE, range.c_str());
        curl_easy_setopt(curl, CURLOPT_FOLLOWLOCATION, options.followLocation ? 1L : 0L);
        curl_easy_setopt(curl, CURLOPT_CONNECTTIMEOUT, options.connectTimeout > 0 ? options.connectTimeout : 10L);
        curl_easy_setopt(curl, CURLOPT_TIMEOUT, options.timeout > 0 ? options.timeout : 300L);
        curl_easy_setopt(curl, CURLOPT_LOW_SPEED_LIMIT, 1L);
        curl_easy_setopt(curl, CURLOPT_LOW_SPEED_TIME, 60L);
        curl_easy_setopt(curl, CURLOPT_WRITEFUNCTION, segmentWriteCallback);
        curl_easy_setopt(curl, CURLOPT_WRITEDATA, &states.back());
        // [2.1.36] Abort mid-transfer when the user presses 停止.
        curl_easy_setopt(curl, CURLOPT_NOPROGRESS, 0L);
        curl_easy_setopt(curl, CURLOPT_XFERINFOFUNCTION, downloadProgressCallback);
        curl_easy_setopt(curl, CURLOPT_XFERINFODATA, &options.downloadId);
        curl_easy_setopt(curl, CURLOPT_USERAGENT, "Mozilla/5.0 (Linux; Android 8.1) NetEaseMusic/2.1");
        curl_easy_setopt(curl, CURLOPT_PRIVATE, reinterpret_cast<void*>(static_cast<intptr_t>(i)));
        struct curl_slist* headers = nullptr;
        for (const auto& h : options.headers) headers = curl_slist_append(headers, h.c_str());
        if (headers) curl_easy_setopt(curl, CURLOPT_HTTPHEADER, headers);
        curl_multi_add_handle(multi, curl);
        handles.push_back(curl);
        pos = end + 1;
        if (handles.size() >= static_cast<size_t>(segments)) break;
    }
    if (handles.empty()) { curl_multi_cleanup(multi); return 0; }
    int running = 0;
    bool aborted = false;
    do {
        CURLMcode mc = curl_multi_perform(multi, &running);
        if (mc != CURLM_OK) break;
        if (downloadCancelled(options.downloadId)) {
            aborted = true;
            break;
        }
        if (running) {
            fd_set rs, ws, es;
            FD_ZERO(&rs); FD_ZERO(&ws); FD_ZERO(&es);
            int fd = -1;
            curl_multi_fdset(multi, &rs, &ws, &es, &fd);
            long ttl = -1;
            curl_multi_timeout(multi, &ttl);
            if (ttl < 0 || ttl > 1000) ttl = 200;
            if (fd < 0) { usleep(static_cast<useconds_t>(ttl) * 1000); continue; }
            struct timeval tv;
            tv.tv_sec = ttl / 1000;
            tv.tv_usec = (ttl % 1000) * 1000;
            select(fd + 1, &rs, &ws, &es, &tv);
        }
    } while (running);
    long firstStatus = 0;
    int idx = 0;
    for (CURL* curl : handles) {
        long status = 0;
        curl_easy_getinfo(curl, CURLINFO_RESPONSE_CODE, &status);
        if (idx == 0) firstStatus = status;
        if (idx < static_cast<int>(states.size())) states[idx].status = status;
        ++idx;
        curl_multi_remove_handle(multi, curl);
        curl_easy_cleanup(curl);
    }
    curl_multi_cleanup(multi);
    // [2.1.36] -2 tells httpDownload() the user stopped this transfer: it drops
    // the partial files and reports `cancelled` instead of a transport error.
    if (aborted) {
        for (const auto& p : partPaths) remove(p.c_str());
        return -2;
    }
    // Verify and assemble.
    bool ok = true;
    for (size_t i = 0; i < states.size(); ++i) {
        if (states[i].file) fclose(states[i].file);
        struct stat st{};
        long got = (::stat(partPaths[i].c_str(), &st) == 0) ? static_cast<long>(st.st_size) : -1;
        // 206 = partial (Range honoured). A server that ignores Range returns 200
        // with the WHOLE body for every segment — detect and bail out.
        if (states[i].status != 206 && !(i == 0 && states.size() == 1 && states[i].status == 200)) ok = false;
        if (got != states[i].expected) ok = false;
    }
    if (!ok) {
        for (const auto& p : partPaths) remove(p.c_str());
        return 0;
    }
    FILE* out = fopen(filePath.c_str(), "wb");
    if (!out) {
        for (const auto& p : partPaths) remove(p.c_str());
        return 0;
    }
    char buf[64 * 1024];
    for (const auto& p : partPaths) {
        FILE* in = fopen(p.c_str(), "rb");
        if (in) {
            size_t n;
            while ((n = fread(buf, 1, sizeof(buf), in)) > 0) fwrite(buf, 1, n, out);
            fclose(in);
        }
        remove(p.c_str());
    }
    fclose(out);
    return firstStatus;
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
                // [2.1.36] Cleared on scope exit, not here — see DownloadCancelGuard.
                DownloadCancelGuard cancelGuard(options.downloadId);
                const std::string parent = parentPathOf(filePath);
                if (!parent.empty() && !ensureDirectoryExists(parent)) {
                    throw std::runtime_error("failed to create parent directory");
                }

                // [2.1.24] Plain GET downloads ≥ 512 KB go through the
                // multi-connection path. Anything else (POST, body, custom
                // method, tiny files, no Range support) uses the single
                // connection below.
                if (options.method == "GET" && options.body.empty()) {
                    bool acceptsRanges = false;
                    const long total = probeContentLength(options, &acceptsRanges);
                    if (total >= 512 * 1024) {
                        const int segments = total >= 8L * 1024 * 1024 ? 6 : 4;
                        const long status = downloadSegmented(options, filePath, total, segments);
                        if (status == -2) {
                            remove(filePath.c_str());
                            Bson::object result;
                            result["status"] = 0;
                            result["filePath"] = filePath;
                            result["cancelled"] = true;
                            info.post(result);
                            return;
                        }
                        if (status > 0) {
                            Bson::object result;
                            result["status"] = static_cast<int>(status);
                            result["filePath"] = filePath;
                            info.post(result);
                            return;
                        }
                        // Segmented attempt failed → fall through to the
                        // single-connection download (also repairs a server
                        // that lied about accepting ranges).
                        remove(filePath.c_str());
                    }
                }

                CURL* curl = curl_easy_init();
                if (!curl) {
                    throw std::runtime_error("curl init failed");
                }

                FILE* file = fopen(filePath.c_str(), "wb");
                if (!file) {
                    curl_easy_cleanup(curl);
                    throw std::runtime_error("failed to open target file");
                }

                struct curl_slist* headers = nullptr;
                for (const auto& header : options.headers) {
                    headers = curl_slist_append(headers, header.c_str());
                }
                if (headers) {
                    curl_easy_setopt(curl, CURLOPT_HTTPHEADER, headers);
                }

                curl_easy_setopt(curl, CURLOPT_URL, options.url.c_str());
                curl_easy_setopt(curl, CURLOPT_FOLLOWLOCATION, options.followLocation ? 1L : 0L);
                curl_easy_setopt(curl, CURLOPT_TIMEOUT, options.timeout > 0 ? options.timeout : 30L);
                curl_easy_setopt(curl, CURLOPT_CONNECTTIMEOUT, options.connectTimeout > 0 ? options.connectTimeout : 10L);
                curl_easy_setopt(curl, CURLOPT_WRITEFUNCTION, nullptr);
                curl_easy_setopt(curl, CURLOPT_WRITEDATA, file);
                // [2.1.36] Same cancellation hook as the segmented path.
                curl_easy_setopt(curl, CURLOPT_NOPROGRESS, 0L);
                curl_easy_setopt(curl, CURLOPT_XFERINFOFUNCTION, downloadProgressCallback);
                curl_easy_setopt(curl, CURLOPT_XFERINFODATA, &options.downloadId);

                if (options.method == "POST") {
                    curl_easy_setopt(curl, CURLOPT_POST, 1L);
                } else if (options.method != "GET") {
                    curl_easy_setopt(curl, CURLOPT_CUSTOMREQUEST, options.method.c_str());
                }

                if (!options.body.empty()) {
                    curl_easy_setopt(curl, CURLOPT_POSTFIELDS, options.body.c_str());
                    curl_easy_setopt(curl, CURLOPT_POSTFIELDSIZE, options.body.size());
                }

                CURLcode res = curl_easy_perform(curl);
                long statusCode = 0;
                curl_easy_getinfo(curl, CURLINFO_RESPONSE_CODE, &statusCode);

                fclose(file);
                if (headers) {
                    curl_slist_free_all(headers);
                }
                curl_easy_cleanup(curl);

                if (res != CURLE_OK) {
                    if (res == CURLE_ABORTED_BY_CALLBACK && downloadCancelled(options.downloadId)) {
                        remove(filePath.c_str());
                        Bson::object cancelled;
                        cancelled["status"] = 0;
                        cancelled["filePath"] = filePath;
                        cancelled["cancelled"] = true;
                        info.post(cancelled);
                        return;
                    }
                    throw std::runtime_error(curl_easy_strerror(res));
                }

                Bson::object result;
                result["status"] = static_cast<int>(statusCode);
                result["filePath"] = filePath;
                info.post(result);
            } catch (const std::exception& e) {
                info.postError(e.what());
            }
        }).detach();
    } catch (const std::exception& e) {
        info.postError(e.what());
    }
}

void JSShell::cancelDownload(JQAsyncInfo& info)
{
    // [2.1.36] Flag an in-flight `httpDownload` for abort. Returns immediately;
    // the transfer notices on its next progress tick (≤1 s) and resolves with
    // `{ cancelled: true }`. Cancelling an id that is not running is harmless.
    try {
        ASSERT(info.Length() == 1);
        ASSERT(info[0].is_object());
        const auto& obj = info[0].object_items();
        const auto idIter = obj.find("downloadId");
        ASSERT(idIter != obj.end());
        ASSERT(idIter->second.is_string());
        const std::string downloadId = idIter->second.string_value();
        {
            std::lock_guard<std::mutex> lock(g_downloadCancelMutex);
            g_cancelledDownloads.insert(downloadId);
        }
        Bson::object result;
        result["downloadId"] = downloadId;
        result["ok"] = true;
        info.post(result);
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
                CURL* curl = curl_easy_init();
                if (!curl) {
                    throw std::runtime_error("curl init failed");
                }

                struct curl_slist* headers = nullptr;
                for (const auto& header : options.headers) {
                    headers = curl_slist_append(headers, header.c_str());
                }
                if (headers) {
                    curl_easy_setopt(curl, CURLOPT_HTTPHEADER, headers);
                }

                StreamCallbackContext callbackContext;
                callbackContext.shell = this;
                callbackContext.requestId = requestId;

                curl_easy_setopt(curl, CURLOPT_URL, options.url.c_str());
                curl_easy_setopt(curl, CURLOPT_FOLLOWLOCATION, options.followLocation ? 1L : 0L);
                curl_easy_setopt(curl, CURLOPT_TIMEOUT, options.timeout > 0 ? options.timeout : 60L);
                curl_easy_setopt(curl, CURLOPT_CONNECTTIMEOUT, options.connectTimeout > 0 ? options.connectTimeout : 10L);
                curl_easy_setopt(curl, CURLOPT_WRITEFUNCTION, streamWriteCallback);
                curl_easy_setopt(curl, CURLOPT_WRITEDATA, &callbackContext);
                curl_easy_setopt(curl, CURLOPT_NOPROGRESS, 1L);

                if (options.method == "POST") {
                    curl_easy_setopt(curl, CURLOPT_POST, 1L);
                } else if (options.method != "GET") {
                    curl_easy_setopt(curl, CURLOPT_CUSTOMREQUEST, options.method.c_str());
                }

                if (!options.body.empty()) {
                    curl_easy_setopt(curl, CURLOPT_POSTFIELDS, options.body.c_str());
                    curl_easy_setopt(curl, CURLOPT_POSTFIELDSIZE, options.body.size());
                }

                CURLcode res = curl_easy_perform(curl);
                long statusCode = 0;
                curl_easy_getinfo(curl, CURLINFO_RESPONSE_CODE, &statusCode);

                if (!callbackContext.buffer.empty()) {
                    std::string line = trim(callbackContext.buffer);
                    if (!line.empty()) {
                        Bson::object payload;
                        payload["requestId"] = requestId;
                        payload["line"] = line;
                        publish("httpStreamData", payload, JQ_PUBLISH_TYPE_ASYNC);
                    }
                }

                if (headers) {
                    curl_slist_free_all(headers);
                }
                curl_easy_cleanup(curl);

                if (res != CURLE_OK) {
                    Bson::object errorPayload;
                    errorPayload["requestId"] = requestId;
                    errorPayload["error"] = std::string(curl_easy_strerror(res));
                    publish("httpStreamError", errorPayload, JQ_PUBLISH_TYPE_ASYNC);
                    info.postError(curl_easy_strerror(res));
                    return;
                }

                Bson::object endPayload;
                endPayload["requestId"] = requestId;
                endPayload["status"] = static_cast<int>(statusCode);
                publish("httpStreamEnd", endPayload, JQ_PUBLISH_TYPE_ASYNC);
                info.post(endPayload);
            } catch (const std::exception& e) {
                Bson::object errorPayload;
                errorPayload["requestId"] = requestId;
                errorPayload["error"] = std::string(e.what());
                publish("httpStreamError", errorPayload, JQ_PUBLISH_TYPE_ASYNC);
                info.postError(e.what());
            }
        }).detach();
    } catch (const std::exception& e) {
        info.postError(e.what());
    }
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

void JSShell::scanMusicLibrary(JQAsyncInfo& info)
{
    try {
        ASSERT(info.Length() == 1);
        ASSERT(info[0].is_array());
        std::vector<std::string> roots;
        for (const Bson& item : info[0].array_items()) {
            if (item.is_string() && !item.string_value().empty()) {
                roots.push_back(item.string_value());
            }
        }

        std::thread([info, roots]() mutable {
            try {
                info.post(scanMusicLibraryNative(roots));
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

// -----------------------------------------------------------------------------
// startLocalHttpServer  (native/funcs/0875 + outer lambda 0907 + inner 0800)
//
// The artifact revision uses a RAW-SOCKET HTTP/1.1 server (there is no
// third-party HTTP library anywhere in the v1.6.56 Shell TU); the surviving
// git revision (>= 703edbf) replaced this with one.  The accept loop hands each
// accepted client fd to the anonymous-namespace handleHttpClient() recovered
// earlier in this file, which performs the request routing itself and owns
// (closes) the fd.
//
// Result-map keys, all [EXACT] from rodata:
//   "running"  (0x52d19, bool)   "ready"  (0x52d21, bool)
//   "port"     (0x51c35, int)    "host"   (0x51c3a, string)
//   "rootPath" (0x51bd1, string) "baseUrl"(0x52d27, string)
//   "error"    (0x5457f, string) only on the already-running branch
// Log line [EXACT]: "server ready root=" (0x52d53) + root + " host=" (0x52d66)
//                   + host + " port=" (0x52d6d) + port
// Error literals [EXACT]: "invalid host: " (0x52d2f),
//                         "failed to listen on " (0x52d3e), ":" (0x51641),
//                         ": " (0x51a5e)
// Syscalls [EXACT]: socket(AF_INET,SOCK_STREAM,0), setsockopt(SOL_SOCKET,
//   SO_REUSEADDR), inet_pton(AF_INET,host), bind(), listen(fd,8);
//   inner loop select(fd+1,...,500ms) -> accept() -> handleHttpClient().
// [INFERRED] the exact C++ control-flow shape and where the recovered
//   std::runtime_error is caught/posted (the artifact throws from the worker
//   lambda; we catch it in the same lambda and report through info).
// [INFERRED] the artifact posts an "error" string in the already-running
//   branch; no persistent error member survives in the recovered header, so an
//   empty string is posted here.
// -----------------------------------------------------------------------------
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
        const std::string rootPath = rootIter->second.string_value();
        const int port = (portIter != obj.end() && portIter->second.is_number()) ? portIter->second.int_value() : 18080;
        const std::string host = "0.0.0.0";  // [EXACT] 6318c8c-era: always bind 0.0.0.0

        std::thread([this, info, rootPath, port, host]() mutable {
            try {
                std::lock_guard<std::mutex> lock(this->httpServerMutex);
                this->httpServerRoot = rootPath;
                this->httpServerPort = port;
                this->httpServerHost = host;

                if (this->httpServerRunning) {
                    Bson::object result;
                    result["running"] = true;
                    result["ready"] = true;
                    result["port"] = this->httpServerPort;
                    result["host"] = this->httpServerHost;
                    result["rootPath"] = this->httpServerRoot;
                    result["baseUrl"] = getHttpServerBaseUrl(this->httpServerPort);
                    result["error"] = "";  // [INFERRED] see note above
                    info.post(result);
                    return;
                }

                const int serverFd = socket(AF_INET, SOCK_STREAM, 0);
                if (serverFd < 0) {
                    throw std::runtime_error(std::string("socket: ") + std::strerror(errno));
                }
                int opt = 1;
                setsockopt(serverFd, SOL_SOCKET, SO_REUSEADDR, &opt, sizeof(opt));

                sockaddr_in address;
                std::memset(&address, 0, sizeof(address));
                address.sin_family = AF_INET;
                if (inet_pton(AF_INET, host.c_str(), &address.sin_addr) != 1) {
                    close(serverFd);
                    throw std::runtime_error("invalid host: " + host);
                }
                address.sin_port = htons(static_cast<uint16_t>(port));
                if (bind(serverFd, reinterpret_cast<sockaddr*>(&address), sizeof(address)) < 0) {
                    const std::string message = std::string("failed to listen on ") + host + ":" +
                        std::to_string(port) + ": " + std::strerror(errno);
                    close(serverFd);
                    throw std::runtime_error(message);
                }
                if (listen(serverFd, 8) < 0) {
                    close(serverFd);
                    throw std::runtime_error(std::string("failed to listen on ") + host + ":" + std::to_string(port));
                }

                this->httpServerFd = serverFd;
                this->httpServerRunning = true;

                this->httpServerThread.reset(new std::thread([this, serverFd]() {
                    while (this->httpServerRunning) {
                        fd_set readfds;
                        FD_ZERO(&readfds);
                        FD_SET(serverFd, &readfds);
                        struct timeval tv;
                        tv.tv_sec = 0;
                        tv.tv_usec = 500000;
                        const int ready = select(serverFd + 1, &readfds, nullptr, nullptr, &tv);
                        if (ready <= 0) {
                            if (!this->httpServerRunning) {
                                break;
                            }
                            continue;
                        }
                        sockaddr_in clientAddr;
                        socklen_t clientLen = sizeof(clientAddr);
                        const int clientFd = accept(serverFd, reinterpret_cast<sockaddr*>(&clientAddr), &clientLen);
                        if (clientFd < 0) {
                            continue;
                        }
                        // Each accepted client is served on its own detached
                        // thread.  Evidence: native/funcs/0800 (inner accept
                        // lambda) allocates a std::thread::_State, calls
                        // std::thread::_M_start_thread @24b08 and detach()
                        // @24b20 inside the accept loop; native/funcs/0973
                        // (that thread's _M_run) tail-calls
                        // handleHttpClient(int, string const&).  Serving the
                        // client inline here blocks the accept loop for the
                        // duration of a stream and starves every concurrent
                        // local request (e.g. the /__ping__ probe or a second
                        // range request), which surfaces as a 20s hang.
                        // handleHttpClient() reads the request and closes clientFd.
                        std::string clientRoot = this->httpServerRoot;
                        std::thread([clientFd, clientRoot]() {
                            handleHttpClient(clientFd, clientRoot);
                        }).detach();
                    }
                    close(serverFd);
                    this->httpServerFd = -1;
                    appendHttpServerLog("server stopped");  // 0x52d0a
                }));
                this->httpServerThread->detach();

                Bson::object result;
                result["running"] = true;
                result["ready"] = true;
                result["port"] = this->httpServerPort;
                result["host"] = this->httpServerHost;
                result["rootPath"] = this->httpServerRoot;
                result["baseUrl"] = getHttpServerBaseUrl(this->httpServerPort);

                appendHttpServerLog("server ready root=" + this->httpServerRoot +
                                    " host=" + this->httpServerHost +
                                    " port=" + std::to_string(this->httpServerPort));
                info.post(result);
            } catch (const std::exception& e) {
                this->httpServerRunning = false;
                appendHttpServerLog(std::string("server start error: ") + e.what());
                info.postError(e.what());
            }
        }).detach();
    } catch (const std::exception& e) {
        info.postError(e.what());
    }
}

// -----------------------------------------------------------------------------
// stopLocalHttpServer  (native/funcs/0876 + lambda 0909)
//   running=false; atomically take httpServerFd (store -1); move the accept
//   thread out of the member; unlock; shutdown(fd, SHUT_RDWR); join; then post
//   {running:false, ready:false, port, host, rootPath, baseUrl} and log
//   "server stopped" (0x52d0a).  [INFERRED] control-flow shape.
// -----------------------------------------------------------------------------
void JSShell::stopLocalHttpServer(JQAsyncInfo& info)
{
    try {
        ASSERT(info.Length() == 0);
        std::thread([this, info]() mutable {
            try {
                std::unique_ptr<std::thread> serverThread;
                int serverFd = -1;
                {
                    std::lock_guard<std::mutex> lock(this->httpServerMutex);
                    this->httpServerRunning = false;
                    serverFd = this->httpServerFd;
                    this->httpServerFd = -1;
                    serverThread = std::move(this->httpServerThread);
                }
                if (serverFd >= 0) {
                    shutdown(serverFd, SHUT_RDWR);
                }
                if (serverThread && serverThread->joinable()) {
                    serverThread->join();
                }

                Bson::object result;
                result["running"] = false;
                result["ready"] = false;
                result["port"] = this->httpServerPort;
                result["host"] = this->httpServerHost;
                result["rootPath"] = this->httpServerRoot;
                result["baseUrl"] = getHttpServerBaseUrl(this->httpServerPort);
                appendHttpServerLog("server stopped");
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
        // [FIXED] `httpServerRoot`/`httpServerPort` are written by the server
        // thread under `httpServerMutex` but were read here with no lock — a
        // data race that could bake a stale port into a URL the JS player then
        // caches. Worse, if this ran before `startLocalHttpServer` finished,
        // `httpServerPort` was still its initial value and the URL came out as
        // `http://127.0.0.1:0/...`, which the media element cannot load: the
        // user saw "cannot play" or a black video with no explanation.
        //
        // Snapshot under the lock, and refuse to answer when the server is not
        // running so the caller gets an explicit error instead of a bogus URL.
        std::string serverRoot;
        int serverPort = 0;
        bool serverRunning = false;
        {
            std::lock_guard<std::mutex> lock(this->httpServerMutex);
            serverRoot = this->httpServerRoot;
            serverPort = this->httpServerPort;
            serverRunning = static_cast<bool>(this->httpServerRunning);
        }
        if (!serverRunning || serverPort <= 0) {
            info.postError("local http server is not running");
            return;
        }
        std::string relativePath = filePath;
        if (relativePath.find(serverRoot) == 0) {
            relativePath = relativePath.substr(serverRoot.size());
        }
        if (relativePath.empty() || relativePath[0] != '/') {
            relativePath = "/" + relativePath;
        }
        info.post(getHttpServerBaseUrl(serverPort) + urlEncodePath(relativePath));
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
        // [FIXED] same unsynchronised `httpServerPort` read as getLocalFileUrl;
        // snapshot it and refuse when the server is not up.
        int serverPort = 0;
        bool serverRunning = false;
        {
            std::lock_guard<std::mutex> lock(this->httpServerMutex);
            serverPort = this->httpServerPort;
            serverRunning = static_cast<bool>(this->httpServerRunning);
        }
        if (!serverRunning || serverPort <= 0) {
            info.postError("local http server is not running");
            return;
        }
        info.post(getHttpServerBaseUrl(serverPort) + std::string("/@file") + urlEncodePath(filePath));
    } catch (const std::exception& e) {
        info.postError(e.what());
    }
}

JSValue createShell(JQModuleEnv* env)
{
    JQFunctionTemplateRef tpl = JQFunctionTemplate::New(env, "Shell");
    tpl->InstanceTemplate()->setObjectCreator([]() {
        return new JSShell();
    });

    tpl->SetProtoMethod("initialize", &JSShell::initialize);
    tpl->SetProtoMethodPromise("exec", &JSShell::exec);
    tpl->SetProtoMethodPromise("httpGet", &JSShell::httpGet);
    tpl->SetProtoMethodPromise("httpRequest", &JSShell::httpRequest);
    tpl->SetProtoMethodPromise("httpDownload", &JSShell::httpDownload);
    tpl->SetProtoMethodPromise("cancelDownload", &JSShell::cancelDownload);
    tpl->SetProtoMethodPromise("httpStream", &JSShell::httpStream);
    tpl->SetProtoMethodPromise("readFile", &JSShell::readFile);
    tpl->SetProtoMethodPromise("writeFile", &JSShell::writeFile);
    tpl->SetProtoMethodPromise("fileExists", &JSShell::fileExists);
    tpl->SetProtoMethodPromise("removeFile", &JSShell::removeFile);
    tpl->SetProtoMethodPromise("makeDirs", &JSShell::makeDirs);
    tpl->SetProtoMethodPromise("getMusicLibrary", &JSShell::getMusicLibrary);
    tpl->SetProtoMethodPromise("parseLyrics", &JSShell::parseLyrics);
    tpl->SetProtoMethodPromise("getDeviceInfo", &JSShell::getDeviceInfo);
    tpl->SetProtoMethodPromise("readConversationIndex", &JSShell::readConversationIndex);
    tpl->SetProtoMethodPromise("scanMusicLibrary", &JSShell::scanMusicLibrary);
    tpl->SetProtoMethodPromise("listDirectory", &JSShell::listDirectory);
    tpl->SetProtoMethodPromise("startLocalHttpServer", &JSShell::startLocalHttpServer);
    tpl->SetProtoMethodPromise("stopLocalHttpServer", &JSShell::stopLocalHttpServer);
    tpl->SetProtoMethodPromise("getLocalHttpServerInfo", &JSShell::getLocalHttpServerInfo);
    tpl->SetProtoMethodPromise("getLocalFileUrl", &JSShell::getLocalFileUrl);
    tpl->SetProtoMethodPromise("getAbsoluteFileUrl", &JSShell::getAbsoluteFileUrl);

    JSShell::InitTpl(tpl);
    return tpl->CallConstructor();
}
