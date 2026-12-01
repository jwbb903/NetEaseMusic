// [PENMUSIC-PORT 1.0.95] Bluetooth headset media-key monitor.
// Ported from the PenMusic miniapp (https://github.com/yuzechen45/PenMusic, MIT).
// The pen firmware exposes AVRCP play/pause from Bluetooth headsets as evdev
// devices under /dev/input; this monitor reads them read-only (no EVIOCGRAB,
// no uinput) and forwards play/pause/toggle commands to the JS player.
#pragma once

#include <atomic>
#include <functional>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

struct MediaKeyEvent
{
    std::string command;
    std::string device;
    unsigned int code = 0;
};

struct MediaKeyStatus
{
    bool running = false;
    int devices = 0;
    int denied = 0;
    unsigned int events = 0;
    std::vector<std::string> names;
    std::string error;
    std::string lastCommand;
    std::string lastDevice;
};

// Read-only evdev fallback. No EVIOCGRAB, uinput injection, D-Bus registration,
// subprocess, or change to the firmware's Bluetooth configuration.
class MediaKeyMonitor
{
public:
    using Callback = std::function<void(const MediaKeyEvent &)>;
    MediaKeyMonitor() = default;
    ~MediaKeyMonitor();
    bool start(Callback callback);
    void stop();
    MediaKeyStatus status() const;

private:
    void run(Callback callback);
    std::atomic<bool> stopping_{true};
    // Serializes start/stop (Promise methods can run on different worker threads).
    std::mutex lifecycleMutex_;
    mutable std::mutex statusMutex_;
    MediaKeyStatus status_;
    std::thread thread_;
};
