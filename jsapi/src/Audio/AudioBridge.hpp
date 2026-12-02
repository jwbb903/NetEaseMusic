#pragma once

#include "GstLib.hpp"
#include "Media/MediaKeyMonitor.hpp"
#include <memory>
#include <jqutil_v2/jqutil.h>
#include <cstddef>
#include <mutex>
#include <string>
#include <vector>

using namespace JQUTIL_NS;

// ---------------------------------------------------------------------------
// RECOVERED from the shipped aarch64 libjsapi_sixi.so (PulseBox v1.6.56).
//
// The surviving tree (v1.6.39) is a single-track player: AudioBridge directly
// owned `GstElement* audioPipeline`, `std::string currentAudioPath`,
// `std::string audioSinkDevice`, `std::string btDeviceMac` and a `std::mutex`.
//
// The shipped build grew a play-queue / auto-advance feature and moved all of
// that mutable state into a process-wide singleton (sharedAudioState()), with
// the mutex also shared (sharedAudioMutex()). AudioBridge now only holds
// pointers into that singleton; every accessor resolves them at fixed byte
// offsets (recovered from the disassembly, base class == 96 bytes).
//
// Provenance markers used below:
//   [RECOVERED] structure/behaviour read directly from the disassembly.
//   [INFERRED]  member *names* chosen here; the artifact only exposes offsets.
// ---------------------------------------------------------------------------

// [RECOVERED] QueuedAudioItem is exactly six std::string members, sizeof == 192
// (0xc0). The constructor at funcs/0542_QueuedAudioItem::QueuedAudioItem__.txt
// initialises six SSO strings at +0x00..+0xa0 and the destructor
// (funcs/0575_...) disposes exactly those six.
//
// The original field names do not survive (member access in the artifact is
// purely positional). The names below are [INFERRED] from the argument order
// read by readResolverArgs (funcs/0626_...) and resolveAddressFromApi:
//   appendNextTrack(url, songId, level, apiBase, cookie, fallback)
// i.e. arg0 -> +0x00, arg1 -> +0x60, arg2 -> +0x80, arg3 -> +0x40,
//      arg4 -> +0xa0, arg5 -> +0x20.
struct QueuedAudioItem {
    std::string address;   // +0x00  f0 - direct playback address / path
    std::string fallback;  // +0x20  f1 - fallback address (5th extra arg)
    std::string apiBase;   // +0x40  f2 - API base URL used by resolveAddressFromApi
    std::string songId;    // +0x60  f3 - song id / key
    std::string level;     // +0x80  f4 - quality level ("lossless" default)
    std::string cookie;    // +0xa0  f5 - cookie passed to the resolver API

    QueuedAudioItem() = default;
    QueuedAudioItem(const QueuedAudioItem&) = default;
    QueuedAudioItem& operator=(const QueuedAudioItem&) = default;
    ~QueuedAudioItem() = default;
};

// [RECOVERED] Layout of the sharedAudioState() singleton. The factory allocates
// 0x170 (368) bytes and every accessor indexes it at the offsets annotated
// here (funcs/0582_sharedAudioState__.txt, funcs/0607_AudioBridge::AudioBridge__.txt).
struct SharedAudioState {
    GstElement* pipeline = nullptr;            // +0x000
    std::string currentUrl;                     // +0x008
    std::string audioSinkDevice;                // +0x028 (initialised to "default")
    std::string btDeviceMac;                    // +0x048
    std::string lastError;                      // +0x068
    std::vector<QueuedAudioItem> nextQueue;     // +0x088
    QueuedAudioItem currentItem;                // +0x0a0 (192 bytes)
    bool retryInProgress = false;               // +0x160
    int autoAdvanceCount = 0;                   // +0x164
    int autoAdvanceSinceArm = 0;                // +0x168
    bool busErrorFlag = false;                  // +0x16c
    bool autoAdvanceArmed = false;              // +0x16d
    // [FIXED] Added: monitorLoop's own EOS/ERROR latch. It used to share
    // busErrorFlag with the JS-facing checkAudioEOS(), so a poll landing
    // between the monitor's set and clear could erase it (auto-advance
    // stalls), and cleanupAudioInternal() could leave the JS-facing flag
    // permanently readable as "ended".
    bool monitorSawEos = false;                  // +0x16e
};

// [RECOVERED] Free helpers. They are file-scope (global) symbols in the
// artifact and expose function-local statics (guard variable for
// sharedAudioMutex()::mutex / sharedAudioState()::state prove the singleton).
SharedAudioState* sharedAudioState();
std::mutex* sharedAudioMutex();
std::string describeGError(GError* err);

class AudioBridge : public JQPublishObject {
private:
    // [RECOVERED] Byte offsets are relative to the object's start; the
    // JQPublishObject base occupies the first 96 bytes.
    SharedAudioState* state = nullptr;              // +96   -> sharedAudioState()
    std::string* currentUrl = nullptr;              // +104  -> state+0x08
    std::string* audioSinkDevice = nullptr;         // +112  -> state+0x28
    std::string* btDeviceMac = nullptr;             // +120  -> state+0x48
    std::string* lastError = nullptr;               // +128  -> state+0x68
    std::vector<QueuedAudioItem>* nextQueue = nullptr; // +136 -> state+0x88
    QueuedAudioItem* currentItem = nullptr;         // +144  -> state+0xa0
    bool* retryInProgress = nullptr;                // +152  -> state+0x160
    int* autoAdvanceCount = nullptr;                // +160  -> state+0x164
    int* autoAdvanceSinceArm = nullptr;             // +168  -> state+0x168
    bool* busErrorFlag = nullptr;                   // +176  -> state+0x16c
    bool* autoAdvanceArmed = nullptr;               // +184  -> state+0x16d
    bool* monitorSawEos = nullptr;                   // +188  -> state+0x16e

    // [PENMUSIC-PORT 1.0.95] Headset media-key monitor (owned, not part of the
    // recovered layout — pure addition).
    std::unique_ptr<MediaKeyMonitor> mediaKeys;
    std::mutex mediaKeyLifecycle;
    bool mediaKeysAllowed = true;
    std::mutex* mutexPtr = nullptr;                 // +192  -> sharedAudioMutex()

    bool isHttpUrl(const std::string& path) const;
    bool isBluetoothOutput() const;
    std::string escapePipelineValue(const std::string& input) const;
    std::string discoverBluetoothMac() const;
    bool ensureBluealsaRunning() const;

    // [RECOVERED] lost in v1.6.56 (no counterpart in the surviving header)
    bool startPipelineInternal(const std::string& src, std::string& errOut);
    std::string resolveAddressFromApi(const QueuedAudioItem& item);
    void monitorLoop();
    bool retryCurrentInternal(std::string& errOut);
    bool startItemInternal(const QueuedAudioItem& item, std::string& errOut);
    std::string readBusError();
    void ensureMonitorStarted();
    bool checkAudioEOSInternal();
    void cleanupAudioInternal();
    /** Kernel-side PCM state of the speaker, "closed"/"setup"/"prepared"/
 *  "running"/"suspended", or "unknown" when the status file is absent. */
    std::string readSpeakerPcmState() const;
    static bool speakerPcmHeld(const std::string& state);
    /** Blocks until the speaker PCM is not open (closed/setup) or `timeoutMs`
 *  elapses; returns the last observed state. */
    std::string waitSpeakerPcmReleased(int timeoutMs) const;
    /** Blocks until the speaker PCM is free for an open, i.e. not prepared or
     *  running; returns the last observed state. */
    std::string waitSpeakerPcmFree(int timeoutMs) const;

public:
    AudioBridge();
    ~AudioBridge();

    /** [FIX 2.0.2] BES2600 rescue: make sure the HCI transport (hci0) is up.
     *  Sets the return value to "up" / "up-after-rescue" / "attach-failed" /
     *  "down" for the JS log. */
    void ensureBluetoothTransport(JQFunctionInfo& info);

    void playAudio(JQFunctionInfo& info);
    void pauseAudio(JQFunctionInfo& info);
    void resumeAudio(JQFunctionInfo& info);
    void stopAudio(JQFunctionInfo& info);
    void seekAudio(JQFunctionInfo& info);
    void getPosition(JQFunctionInfo& info);
    void getDuration(JQFunctionInfo& info);
    void isPlaying(JQFunctionInfo& info);
    void checkAudioEOS(JQFunctionInfo& info);
    void setAudioDevice(JQFunctionInfo& info);
    void getAudioDevice(JQFunctionInfo& info);
    void listAudioDevices(JQFunctionInfo& info);
    /** [FIXED] Device hand-over. The speaker (`hw:1,0`) is a single hw PCM with
 *  no dmix on this firmware, so exactly one sink may hold it. `release` tears
 *  our pipeline down and waits until the kernel really reports the PCM closed
 *  (so the system player can re-open it); `acquire` waits for the PCM to be
 *  free before we open our own alsasink (so we never hit EBUSY). */
    void releaseAudioDevice(JQFunctionInfo& info);
    void acquireAudioDevice(JQFunctionInfo& info);
    void getAudioDeviceState(JQFunctionInfo& info);

    // [PENMUSIC-PORT 1.0.95] Bluetooth headset media keys (from PenMusic, MIT).
    // Read-only evdev monitor for AVRCP PLAY/PAUSE; publishes the "mediaKey"
    // topic via the JQPublishObject bus for JS subscribers.
    void startMediaKeys(JQFunctionInfo& info);
    void stopMediaKeys(JQFunctionInfo& info);
    void getMediaKeyState(JQFunctionInfo& info);

    // [RECOVERED] queue / auto-advance API registered in v1.6.56
    void appendNextTrack(JQFunctionInfo& info);
    void clearNextQueue(JQFunctionInfo& info);
    void setAutoAdvanceArmed(JQFunctionInfo& info);
    void getNextQueueLength(JQFunctionInfo& info);
    void getAutoAdvanceCount(JQFunctionInfo& info);
    void getAutoAdvanceArmed(JQFunctionInfo& info);
    void getAutoAdvanceSinceArm(JQFunctionInfo& info);
    void getCurrentUrl(JQFunctionInfo& info);
    void getCurrentSongId(JQFunctionInfo& info);
    void getLastError(JQFunctionInfo& info);
};

JSValue createAudioBridge(JQModuleEnv* env);
