#pragma once

#include <array>
#include <cstdio>
#include <functional>
#include <memory>
#include <stdexcept>
#include <string>
#include <thread>
#include <utility>

struct ShellResult
{
    int code = -1;
    std::string output;
};

class Shell
{
public:
    Shell() = default;
    ~Shell() = default;

    static std::string exec(const std::string& cmd);
    static std::string exec(const std::string& cmd, const std::string& env);
    static std::pair<std::string, int> execWithStatus(const std::string& cmd);
    static void execAsync(const std::string& cmd,
                          std::function<void(const std::string&)> onOutput = nullptr);

private:
    static ShellResult executeInternal(const std::string& cmd);
};
