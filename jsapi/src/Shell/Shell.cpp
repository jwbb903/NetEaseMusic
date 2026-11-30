#include "Shell.hpp"
#include <sys/wait.h>

ShellResult Shell::executeInternal(const std::string& cmd)
{
    ShellResult result;
    std::array<char, 256> buffer;

    FILE* pipe = popen((cmd + " 2>&1").c_str(), "r");
    if (!pipe) {
        throw std::runtime_error("popen failed");
    }

    while (fgets(buffer.data(), buffer.size(), pipe) != nullptr) {
        result.output += buffer.data();
    }

    const int status = pclose(pipe);
    if (WIFEXITED(status)) {
        result.code = WEXITSTATUS(status);
    } else {
        result.code = status;
    }
    return result;
}

std::string Shell::exec(const std::string& cmd)
{
    return executeInternal(cmd).output;
}

std::string Shell::exec(const std::string& cmd, const std::string& env)
{
    std::string fullCmd = env.empty() ? cmd : (env + " " + cmd);
    return exec(fullCmd);
}

std::pair<std::string, int> Shell::execWithStatus(const std::string& cmd)
{
    ShellResult result = executeInternal(cmd);
    return { result.output, result.code };
}

void Shell::execAsync(const std::string& cmd,
                      std::function<void(const std::string&)> onOutput)
{
    std::thread([cmd, onOutput]() {
        try {
            ShellResult result = executeInternal(cmd);
            if (onOutput) {
                onOutput(result.output);
            }
        } catch (const std::exception& e) {
            if (onOutput) {
                onOutput(e.what());
            }
        }
    }).detach();
}
