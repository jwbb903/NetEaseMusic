#pragma once

#include <jqutil_v2/jqutil.h>
#include <curl/curl.h>
#include <map>
#include <string>
#include <vector>

using namespace JQUTIL_NS;

struct HttpRequestOptions {
    std::string method = "GET";
    std::string url;
    std::string body;
    std::vector<std::string> headers;
    std::map<std::string, std::string> bilibiliParams;
    bool bilibiliUseWbi = false;
    bool includeResponseHeaders = false;
    long timeout = 30L;
    long connectTimeout = 10L;
    bool followLocation = true;
    /** [2.1.36] Cancellation token for `httpDownload`. The JS side passes the
     *  task id; `Shell.cancelDownload({ downloadId })` flips a flag that the
     *  transfer's progress callback polls, so an in-flight download can be
     *  stopped instead of running to completion. */
    std::string downloadId;
};

