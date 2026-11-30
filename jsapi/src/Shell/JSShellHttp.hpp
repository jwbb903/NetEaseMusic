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
};

