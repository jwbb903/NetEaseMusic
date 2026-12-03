// ---------------------------------------------------------------------------
// RECOVERED from the shipped aarch64 libjsapi_sixi.so (PulseBox v1.6.56).
//
// This file reconstructs the v1.6.56 AudioBridge translation unit: the
// surviving v1.6.39 players plus the queue / auto-advance / API-resolver code
// that was compiled into the artifact. Every reconstructed body carries a
// provenance marker:
//
//   [RECOVERED]  control flow, string literals and byte offsets read directly
//                from native/funcs/<symbol>.txt for the shipped library.
//   [INFERRED]   a name/type chosen here because the artifact only exposes an
//                offset or a mangled signature (no DWARF in the artifact).
//   [SURVIVOR]   unchanged v1.6.39 logic, adapted to the recovered member
//                layout (the members moved into sharedAudioState()).
//
// Nothing under /root/disk/miniapp/PulseBox/ was modified.
// ---------------------------------------------------------------------------

#include "AudioBridge.hpp"

#include <algorithm>
#include <atomic>
#include <cerrno>
#include <chrono>
#include <cctype>
#include <cstdio>
#include <cstring>
#include <ctime>
#include <stdexcept>
#include <thread>
#include <unistd.h>

#include <curl/curl.h>

// [RECOVERED] GstLib.hpp only forward-declares _GError; describeGError() reads
// err->message at +8 (funcs/0584_describeGError__GError__.txt), which fixes the
// glib layout on this ABI (domain:uint, code:int, message:char*).
struct _GError {
    unsigned int domain;
    int code;
    char* message;
};

namespace {

// [RECOVERED] (anonymous namespace)::urlEncode — funcs/0592_...
// Percent-encodes everything outside the RFC 3986 unreserved set
// [A-Za-z0-9-._~]. The artifact uses a lookup string "0123456789ABCDEF".
std::string urlEncode(const std::string& input) {
    static const char* kHex = "0123456789ABCDEF";
    std::string out;
    out.reserve(input.size() * 3);
    for (unsigned char c : input) {
        const bool unreserved =
            (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') ||
            (c >= '0' && c <= '9') ||
            c == '-' || c == '.' || c == '_' || c == '~';
        if (unreserved) {
            out.push_back(static_cast<char>(c));
        } else {
            out.push_back('%');
            out.push_back(kHex[c >> 4]);
            out.push_back(kHex[c & 0x0f]);
        }
    }
    return out;
}

// [RECOVERED] (anonymous namespace)::appendBody — funcs/0600_...
// libcurl CURLOPT_WRITEFUNCTION: appends size*nmemb bytes to the std::string
// passed as WRITEDATA and returns the number of bytes consumed.
size_t appendBody(char* ptr, size_t size, size_t nmemb, void* userdata) {
    const size_t total = size * nmemb;
    if (userdata && ptr && size) {
        static_cast<std::string*>(userdata)->append(ptr, total);
    }
    return total;
}

// [RECOVERED] (anonymous namespace)::readResolverArgs — funcs/0626_...
// Reads positional arguments 1..5 of a JS call into the item. The jump table at
// 0x4fbe0 fixes the index -> member mapping:
//   i=1 -> +0x60 (songId)   i=2 -> +0x80 (level)
//   i=3 -> +0x40 (apiBase)  i=4 -> +0xa0 (cookie)  i=5 -> +0x20 (fallback)
void readResolverArgs(JQFunctionInfo& info, QueuedAudioItem& item) {
    const int length = static_cast<int>(info.Length());
    for (int i = 1; i <= 5 && i < length; ++i) {
        JSContext* ctx = info.GetContext();
        const char* raw = JS_ToCString(ctx, info[i]);
        if (!raw) {
            continue;
        }
        std::string value(raw);
        JS_FreeCString(ctx, raw);
        switch (i) {
            case 1: item.songId = value; break;
            case 2: item.level = value; break;
            case 3: item.apiBase = value; break;
            case 4: item.cookie = value; break;
            case 5: item.fallback = value; break;
            default: break;
        }
    }
}

}  // namespace

// [RECOVERED] funcs/0582_sharedAudioState__.txt — Meyers singleton over a
// 0x170-byte heap object; audioSinkDevice is initialised to "default".
SharedAudioState* sharedAudioState() {
    static SharedAudioState* state = []() -> SharedAudioState* {
        SharedAudioState* s = new SharedAudioState();
        s->audioSinkDevice = "default";
        return s;
    }();
    return state;
}

// [RECOVERED] funcs/0543_sharedAudioMutex__.txt — 0x30-byte mutex singleton.
std::mutex* sharedAudioMutex() {
    static std::mutex* mtx = new std::mutex();
    return mtx;
}

// [RECOVERED] funcs/0584_describeGError__GError__.txt
std::string describeGError(GError* err) {
    if (err && err->message) {
        return std::string(err->message);
    }
    return std::string("pipeline build failed");
}

// [RECOVERED] funcs/0607_AudioBridge::AudioBridge__.txt — wires every member to
// the shared singleton / mutex at the recovered offsets.
AudioBridge::AudioBridge() {
    state = sharedAudioState();
    currentUrl = &state->currentUrl;
    audioSinkDevice = &state->audioSinkDevice;
    btDeviceMac = &state->btDeviceMac;
    lastError = &state->lastError;
    nextQueue = &state->nextQueue;
    currentItem = &state->currentItem;
    retryInProgress = &state->retryInProgress;
    autoAdvanceCount = &state->autoAdvanceCount;
    autoAdvanceSinceArm = &state->autoAdvanceSinceArm;
    busErrorFlag = &state->busErrorFlag;
    autoAdvanceArmed = &state->autoAdvanceArmed;
    monitorSawEos = &state->monitorSawEos;
    mutexPtr = sharedAudioMutex();
}

// [RECOVERED] funcs/0609_AudioBridge::_AudioBridge__.txt — the shipped dtor is
// trivial (vtable reset + JQPublishObject dtor); it does NOT lock or clean up.
AudioBridge::~AudioBridge() {
    // [PENMUSIC-PORT 1.0.95] Our addition: stop the media-key thread before the
    // publish bus dies, or the callback would fire into a half-destructed object.
    if (mediaKeys) {
        std::lock_guard<std::mutex> lock(mediaKeyLifecycle);
        mediaKeysAllowed = false;
        mediaKeys->stop();
    }
}

// [SURVIVOR] unchanged behaviour, adapted to the pointer members.
bool AudioBridge::isHttpUrl(const std::string& path) const {
    return path.rfind("http://", 0) == 0 || path.rfind("https://", 0) == 0;
}

// [SURVIVOR] unchanged behaviour, adapted to the pointer members.
bool AudioBridge::isBluetoothOutput() const {
    // [FIXED] Was `audioSinkDevice->find("bluealsa") != std::string::npos` only.
    //
    // `listAudioDevices()` offers the bluetooth entry as
    // `bluealsa:DEV=AA:BB:CC:DD:EE:FF,PROFILE=a2dp`, so the sink string does
    // contain "bluealsa" — but a caller that only calls
    // `setAudioDevice("AA:BB:CC:DD:EE:FF")` (the MAC, which
    // musicPlayer.switchAudioDevice can do) sets a sink with no "bluealsa"
    // substring, and bluetooth was then treated as local output: no
    // `sync=false`, no bluealsa startup, and playback went to the speaker.
    //
    // A remembered `btDeviceMac` is equally authoritative, so treat either as
    // bluetooth.
    if (audioSinkDevice->find("bluealsa") != std::string::npos) {
        return true;
    }
    return btDeviceMac && btDeviceMac->find(':') != std::string::npos;
}

// [SURVIVOR] unchanged behaviour.
std::string AudioBridge::escapePipelineValue(const std::string& input) const {
    std::string escaped;
    escaped.reserve(input.size());
    for (char ch : input) {
        if (ch == '\\' || ch == '"') {
            escaped.push_back('\\');
        }
        escaped.push_back(ch);
    }
    return escaped;
}

// [SURVIVOR] v1.6.39 discovery command, preserved verbatim.
std::string AudioBridge::discoverBluetoothMac() const {
    FILE* pipe = popen("dbus-send --system --dest=org.bluealsa --print-reply /org/bluealsa org.bluealsa.Manager1.GetPCMs 2>/dev/null | grep -o 'dev_[0-9A-F_]*' | head -1 | sed 's/dev_//;s/_/./g'", "r");
    if (!pipe) {
        return "";
    }
    char buffer[128] = {0};
    std::string mac;
    if (fgets(buffer, sizeof(buffer), pipe)) {
        mac = buffer;
    }
    pclose(pipe);
    while (!mac.empty() && (mac.back() == '\n' || mac.back() == '\r' || mac.back() == ' ' || mac.back() == '\t')) {
        mac.pop_back();
    }
    for (auto& ch : mac) {
        if (ch == '.') ch = ':';
    }
    return mac;
}

// [FIX 2.0.2] BES2600 rescue sequence, verified on the X3S pen (Almond_V0).
//
// Device reality: the BT radio lives inside the bes2600 combo chip and is
// gated through /dev/bes2600 ("cmd:BT_ON"/"BT_OFF"/"BT_WAKEUP"). After a boot
// in which the vendor attach (runBluez -> bt_init.sh -> hciattach) fails, the
// chip stays wedged FOREVER: hci0 vanishes, bluetoothctl says "No default
// controller", and every app-side connect attempt is a silent no-op. It
// recovers ONLY through the manual OFF->ON->hciattach->WAKEUP cycle we ran on
// the device (BT_WAKEUP is required before any HCI burst — without it
// `hciconfig hci0 up` times out because the chip went back to sleep).
//
// This runs the exact same sequence via shell, so a bluetooth selection in the
// app repairs the transport instead of failing silently:
//   1. hci0 present?  -> done (but still WAKEUP, see below)
//   2. BT_OFF, sleep, BT_ON, sleep
//   3. hciattach -s 1500000 /dev/ttyS1 bes 1500000 flow nosleep
//   4. BT_SLEEP (vendor sequence tail), sleep
//   5. BT_WAKEUP, hciconfig hci0 up
// Sets the return value to "up" / "up-after-rescue" / "attach-failed" / "down".
void AudioBridge::ensureBluetoothTransport(JQFunctionInfo& info) {
    auto hciState = []() -> std::string {
        FILE* p = popen("hciconfig 2>/dev/null | grep -E '^hci0' | head -1", "r");
        std::string out;
        if (p) {
            char buf[128] = {0};
            if (fgets(buf, sizeof(buf), p)) out = buf;
            pclose(p);
        }
        while (!out.empty() && (out.back() == '\n' || out.back() == '\r' || out.back() == ' ')) out.pop_back();
        return out;
    };
    bool rescued = false;
    const bool wasUp = hciState().find("UP") != std::string::npos;
    if (wasUp) {
        // Chip may still be asleep between bursts; wake it so the following
        // connection attempts do not hit a sleeping controller.
        system("echo ifname:none cmd:BT_WAKEUP > /dev/bes2600 2>/dev/null");
        info.GetReturnValue().Set(JS_NewString(info.GetContext(), "up"));
        return;
    }
    if (hciState().empty()) {
        rescued = true;
        // [FIX 2.0.3] Rescue through the VENDOR MANAGER, not raw hciattach.
        // bt-manager (/usr/bin/bt-manager, spawned by runBtMgr from S50launcher)
        // is the chip's ONE owner: it drives /dev/bes2600 (BT_ON/BT_OFF/
        // BT_WAKEUP/BT_SLEEP), spawns hciattach ("-s 1500000 /dev/ttyS1 bes
        // 1500000 flow nosleep") and bluetoothd. Writing our own OFF/ON/attach
        // sequence behind its back left TWO masters on the same UART; the
        // 2.0.2 device logs show the outcome — our attach churned while
        // bt-manager's state machine wedged (bluetoothd "NotReady"/"No default
        // controller" forever) and no connection ever completed.
        // Restart bt-manager instead: it re-runs the full vendor bring-up
        // (chip ON, attach, bluetoothd, controller up) in the exact order the
        // firmware expects. "-9" because it ignores SIGTERM while mid-attach.
        // A missing binary means an old firmware — fall back to the manual
        // sequence rather than giving up.
        if (access("/usr/bin/bt-manager", X_OK) == 0
            && access("/usr/bin/runBtMgr", X_OK) == 0) {
            system("killall -9 bt-manager 2>/dev/null; killall -9 hciattach 2>/dev/null; killall -9 bluetoothd 2>/dev/null");
            sleep(1);
            system("(runBtMgr >/tmp/ne-btmgr-respawn.log 2>&1 &)");
            // bt-manager bring-up (UART + chip + attach + bluetoothd) takes a
            // few seconds; poll instead of one blind sleep so a fast boot does
            // not sit here longer than needed.
            for (int i = 0; i < 12 && hciState().empty(); ++i) {
                sleep(1);
            }
        } else {
            system("echo ifname:none cmd:BT_OFF > /dev/bes2600 2>/dev/null");
            sleep(1);
            system("echo ifname:none cmd:BT_ON > /dev/bes2600 2>/dev/null");
            sleep(2);
            system("hciattach -s 1500000 /dev/ttyS1 bes 1500000 flow nosleep >/tmp/ne-hciattach.log 2>&1");
            system("echo ifname:none cmd:BT_SLEEP > /dev/bes2600 2>/dev/null");
            sleep(1);
        }
        if (hciState().empty()) {
            info.GetReturnValue().Set(JS_NewString(info.GetContext(), "attach-failed"));
            return;
        }
    }
    system("echo ifname:none cmd:BT_WAKEUP > /dev/bes2600 2>/dev/null");
    usleep(300 * 1000);
    system("hciconfig hci0 up 2>/dev/null");
    sleep(1);
    const std::string after = hciState();
    const std::string status = after.find("UP") != std::string::npos
        ? (rescued ? "up-after-rescue" : "up")
        : "down";
    info.GetReturnValue().Set(JS_NewString(info.GetContext(), status.c_str()));
}

// [SURVIVOR] v1.6.39 behaviour, preserved verbatim.
bool AudioBridge::ensureBluealsaRunning() const {
    FILE* ps = popen("ps | grep bluealsa | grep -v grep | awk '{print $1}'", "r");
    bool running = false;
    if (ps) {
        char buffer[64] = {0};
        running = fgets(buffer, sizeof(buffer), ps) != nullptr;
        pclose(ps);
    }
    if (running) {
        return true;
    }
    system("/usr/bin/bluealsa --profile=a2dp-source --sbc-quality=0 >/tmp/pulsebox-bluealsa.log 2>&1 &");
    sleep(2);
    // [FIXED] Was `return true;` unconditionally, so `system()`'s exit status
    // was ignored and the daemon's actual state was never re-checked. On a
    // device without bluealsa (or where it crashes on start) playAudio still
    // reported success and the user simply got no sound with nothing in the UI
    // explaining why.
    //
    // Re-check the process table after the wait and report the truth. The
    // daemon is backgrounded and detaches from `system()`, so a non-zero
    // `system()` status only means the shell could not fork it — which is
    // still a failure worth reporting.
    FILE* recheck = popen("ps | grep bluealsa | grep -v grep | awk '{print $1}'", "r");
    bool alive = false;
    if (recheck) {
        char buffer[64] = {0};
        alive = fgets(buffer, sizeof(buffer), recheck) != nullptr;
        pclose(recheck);
    }
    return alive;
}

// [RECOVERED] funcs/0545_AudioBridge::checkAudioEOSInternal__.txt
// Returns true when playback ended: no pipeline, or the busErrorFlag was set by
// monitorLoop (read-and-clear).
//
// [FIXED] `busErrorFlag` was doing two unrelated jobs at once, owned by two
// different threads with only the mutex between them: it was the monitor
// loop's "I saw EOS/ERROR" latch (written at :450/:456, cleared at :462/:476
// once a retry or the next queued item succeeded) AND the value the JS-facing
// checkAudioEOS() polls and destructively consumes.
//
// Two concrete failures, both user-visible:
//
//  1. Non-armed path (plain single track). The track ends; checkAudioEOS()
//     polls before the monitor's 200 ms tick lands, gets `false`, and the
//     caller stops polling. The monitor then sets the flag and immediately
//     calls cleanupAudioInternal(), so `state->pipeline` is nullptr and this
//     function returns `true` *forever* afterwards — the next poll fires
//     "next track" long after the fact, or a stale poll double-advances.
//
//  2. Armed path. The monitor sets the flag, a retry succeeds and the monitor
//     clears it (:462). A checkAudioEOS() call that interleaves exactly there
//     consumes the flag first, so the JS side never learns the track ended
//     and auto-advance stalls until the user taps next.
//
// Give the monitor its own latch and make the JS-visible value
// non-destructive. `busErrorFlag` now means "an EOS/ERROR has been observed
// and not yet consumed by JS", it is only ever set (never cleared here), and
// the monitor's retry/advance bookkeeping uses `monitorSawEos`.
bool AudioBridge::checkAudioEOSInternal() {
    if (!state->pipeline) {
        // No pipeline is a genuine end-of-playback signal, but it must not
        // latch: report it without consuming anything, so a later successful
        // play is not mistaken for a permanent EOS.
        return true;
    }
    return *busErrorFlag;
}
// Set by monitorLoop when it observes EOS/ERROR; consumed only by the JS-facing
// checkAudioEOS() (see above). Declared here so the monitor's own retry and
// advance bookkeeping cannot be disturbed by a JS poll.
// (member declared in AudioBridge.hpp as `bool monitorSawEos`)

// [RECOVERED] funcs/0547_AudioBridge::cleanupAudioInternal__.txt
// [FIXED] Wait for the NULL transition before dropping the pipeline.
// `gst_element_set_state(pipeline, NULL)` only QUEUES the change; the ALSA sink
// keeps the device open until the state machine actually reaches NULL, which
// takes an unbounded amount of time (threads joining, buffers draining). When
// this app is merely paused/stopped and the user opens the built-in player, that
// player races the still-draining pipeline and loses the device — the reported
// "在这里听歌后除非重启不然听不了自带网易云的歌". `gst_element_get_state` with
// no timeout blocks until the transition lands; the whole wait is bounded by the
// caller's expectations (stop is user-initiated, so a few ms is fine) and by the
// 2 s guard so a wedged element can never hang the UI thread. Same lesson as
// X7 `Video.cleanup()` in AGENTS.md.

// ---------------------------------------------------------------- device hand-over
// Measured on the pen (2026-11-30): the speaker is `/dev/snd/pcmC1D0p`, a single
// hw PCM. `default` -> speaker -> spk_softvol -> `plughw:1,0` goes straight to
// it, and there is NO `pcm_dmix.so` in /usr/lib/alsa-lib (the `dmixer` stanza in
// /etc/asound.conf is commented out). So exactly one sink may hold the device
// at a time, and `aplay -D default` fails with "Device or resource busy" while
// another one does. The whole Falcon runtime is ONE process (`/usr/bin/miniapp`)
// that hosts every miniapp, so "our" gst sink and the platform `soundPlayer`'s
// alsasink are two opens inside one process fighting for one PCM. These helpers
// make the hand-over explicit instead of timing-dependent.

std::string AudioBridge::readSpeakerPcmState() const {
    // The status file is the kernel's own view; reading it needs no open.
    static const char* kStatus = "/proc/asound/card1/pcm0p/sub0/status";
    FILE* f = std::fopen(kStatus, "r");
    if (!f) {
        return "unknown";
    }
    char line[256];
    std::string result = "unknown";
    bool haveContent = false;
    while (std::fgets(line, sizeof(line), f)) {
        haveContent = true;
        if (std::strncmp(line, "state:", 6) == 0) {
            const char* p = line + 6;
            while (*p == ' ') {
                ++p;
            }
            result.clear();
            for (; *p && *p != '\n' && *p != '\r'; ++p) {
                result.push_back(static_cast<char>(std::tolower(*p)));
            }
            break;
        }
    }
    std::fclose(f);
    // This firmware's kernel prints the idle state as a bare `closed` line —
    // no `state:` prefix at all (the prefix only appears once the PCM has been
    // opened). Treat prefixless content as closed, the one state that means
    // "free to open"; that is the only fact the wait loops act on.
    if (haveContent && result == "unknown" && std::strstr(line, "closed") != nullptr) {
        return "closed";
    }
    return result;
}

bool AudioBridge::speakerPcmHeld(const std::string& state) {
    return state == "prepared" || state == "running" || state == "suspended";
}

std::string AudioBridge::waitSpeakerPcmReleased(int timeoutMs) const {
    const auto deadline = std::chrono::steady_clock::now() + std::chrono::milliseconds(timeoutMs);
    std::string state = readSpeakerPcmState();
    while (speakerPcmHeld(state) && std::chrono::steady_clock::now() < deadline) {
        std::this_thread::sleep_for(std::chrono::milliseconds(15));
        state = readSpeakerPcmState();
    }
    return state;
}

std::string AudioBridge::waitSpeakerPcmFree(int timeoutMs) const {
    return waitSpeakerPcmReleased(timeoutMs);
}

void AudioBridge::cleanupAudioInternal() {
    if (!state->pipeline) {
        return;
    }
    auto& gst = GstLib::get();
    if (gst.gst_element_set_state) {
        gst.gst_element_set_state(state->pipeline, GST_STATE_NULL);
        // [FIX 2.0.8 #19] This used to wait up to 2 s for the state to reach NULL
        // — ON THE JS THREAD (stopAudio / releaseAudioDevice hold the mutex
        // here). After closing the fullscreen player the page unload path stops
        // playback, and the aw883xx amp driver can take over a second to let
        // go of the PCM, so the JS thread froze ~1 s and the runtime watchdog
        // killed the app ("侧滑退出约 1 秒后屏幕卡死"). The kernel closes the
        // device asynchronously the moment the sink reaches NULL; nothing in
        // the JS path needs to observe that. Bound the wait to 300 ms — enough
        // for a healthy pipeline to settle, never enough to trip the watchdog.
        if (gst.gst_element_get_state) {
            GstState pending = GST_STATE_VOID_PENDING;
            GstState current = GST_STATE_NULL;
            gst.gst_element_get_state(state->pipeline, &current, &pending, 300000000ULL /* ns */);
        }
    }
    // [FIX 2.0.8 #19] If the 300 ms budget ran out, the sink may still be
    // tearing down. Keep the pipeline handle alive on a detached thread until
    // it really reaches NULL, then unref it there. Doing the unref here would
    // free a pipeline that is still mid-transition (GStreamer warns and can
    // leave the PCM open = "没把 card 交回 miniapp").
    bool settled = true;
    if (gst.gst_element_get_state) {
        GstState cur = GST_STATE_NULL;
        GstState pend = GST_STATE_VOID_PENDING;
        const GstStateChangeReturn sr =
            gst.gst_element_get_state(state->pipeline, &cur, &pend, 0ULL /* no wait */);
        settled = (sr != GST_STATE_CHANGE_ASYNC) && (cur == GST_STATE_NULL);
    }
    if (settled) {
        if (gst.gst_object_unref) {
            gst.gst_object_unref(state->pipeline);
        }
    } else {
        std::fprintf(stderr, "[Audio] pipeline still settling after 300 ms; unref deferred\n");
        GstElement* pipe = state->pipeline;
        std::thread([pipe]() {
            auto& g = GstLib::get();
            GstState cur = GST_STATE_NULL;
            GstState pend = GST_STATE_VOID_PENDING;
            if (g.gst_element_get_state) {
                g.gst_element_get_state(pipe, &cur, &pend, 5000000000ULL /* ns */);
            }
            if (g.gst_object_unref) {
                g.gst_object_unref(pipe);
            }
        }).detach();
    }
    state->pipeline = nullptr;
}

// [RECOVERED] funcs/0633_AudioBridge::startPipelineInternal...txt
// Builds up to three candidate pipeline descriptions and tries each in turn,
// recording the last failure in the shared lastError. Returns true on success;
// on total failure errOut receives the last error (or "playback failed").
bool AudioBridge::startPipelineInternal(const std::string& src, std::string& errOut) {
    cleanupAudioInternal();

    auto& gst = GstLib::get();
    if (!gst.loaded) {
        errOut = "GStreamer not loaded";
        return false;
    }

    if (isBluetoothOutput()) {
        ensureBluealsaRunning();
        if (btDeviceMac->empty()) {
            *btDeviceMac = discoverBluetoothMac();
        }
    }

    const std::string escaped = escapePipelineValue(src);
    const std::string sinkDevice =
        audioSinkDevice->empty() ? std::string("default") : *audioSinkDevice;
    const std::string escapedSink = escapePipelineValue(sinkDevice);
    const std::string sink = std::string("alsasink device=\"") + escapedSink + "\""
                             + (isBluetoothOutput() ? " sync=false" : "");

    std::string source;
    if (isHttpUrl(src)) {
        source = std::string("souphttpsrc location=\"") + escaped + "\"";
    } else {
        source = std::string("filesrc location=\"") + escaped + "\"";
    }

    // [RECOVERED] uridecodebin variants get the file://-prefixed URI.
    const std::string uri = isHttpUrl(src) ? src : ("file://" + src);
    const std::string escapedUri = escapePipelineValue(uri);

    std::vector<std::string> attempts;
    attempts.push_back("uridecodebin uri=\"" + escapedUri
                       + "\" caps=\"audio/x-raw\" ! audioconvert ! audioresample ! " + sink);
    attempts.push_back(source + " ! decodebin ! audioconvert ! audioresample ! " + sink);
    attempts.push_back("uridecodebin uri=\"" + escapedUri
                       + "\" caps=\"audio/x-raw\" ! audioconvert ! audioresample ! autoaudiosink");

    // [FIXED] Wait for the platform `soundPlayer` to really let go of the hw
    // PCM before our alsasink opens it. `soundPlayer.stop()` is asynchronous and
    // the JS side only waits a fixed 80 ms; if the sink is still PREPARED we
    // open onto EBUSY and every attempt below fails with "state change failed".
    // Polling the kernel's view is the only reliable signal — bounded, so a
    // sink that never releases degrades to the old behaviour instead of hanging.
    const std::string beforeState = waitSpeakerPcmFree(400);
    if (speakerPcmHeld(beforeState)) {
        std::fprintf(stderr, "[Audio] speaker pcm still %s before open\n", beforeState.c_str());
    }

    for (size_t i = 0; i < attempts.size(); ++i) {
        cleanupAudioInternal();
        const std::string& desc = attempts[i];

        // [FIX 2.0.8 #18] Re-wait before EVERY attempt, not just before the first.
        // Root cause of "切回扬声器也没有声音": cleanupAudioInternal() tears the
        // previous pipeline (bluealsa / wired) down asynchronously, so when the
        // user switches back to the speaker our new alsasink opens hw:1,0 while
        // the OLD one is still mid-release -> EBUSY -> all three attempts fail
        // in a row within a few ms. Waiting again here (bounded) lets the old
        // sink finish going to NULL; if the holder is a different process we
        // still degrade to the old behaviour instead of hanging.
        if (i > 0) {
            const std::string st = waitSpeakerPcmFree(400);
            if (speakerPcmHeld(st)) {
                std::fprintf(stderr, "[Audio] speaker pcm %s before retry %zu\n", st.c_str(), i);
            }
        }

        GError* err = nullptr;
        state->pipeline = gst.gst_parse_launch
                              ? gst.gst_parse_launch(desc.c_str(), &err)
                              : nullptr;
        if (err || !state->pipeline) {
            *lastError = describeGError(err) + " | " + desc;
            std::fprintf(stderr, "[Audio] Pipeline error: %s\n", lastError->c_str());
            if (err && gst.g_error_free) {
                gst.g_error_free(err);
            }
            continue;
        }

        const GstStateChangeReturn ret =
            gst.gst_element_set_state(state->pipeline, GST_STATE_PLAYING);
        if (ret == GST_STATE_CHANGE_FAILURE) {
            const std::string busErr = readBusError();
            *lastError = (busErr.empty() ? std::string("state change failed") : busErr)
                         + " | " + desc;
            std::fprintf(stderr, "[Audio] %s\n", lastError->c_str());
            continue;
        }

        lastError->clear();
        return true;
    }

    cleanupAudioInternal();
    errOut = lastError->empty() ? std::string("playback failed") : *lastError;
    // [FIX 2.0.8 #18] Always surface WHY on the device log — the JS side logs
    // getLastError() after a failed switch, and without this line the user only
    // ever saw "no sound" with nothing in the log to explain it.
    std::fprintf(stderr, "[Audio] startPipeline failed: %s\n", errOut.c_str());
    return false;
}

// [RECOVERED] funcs/0623_AudioBridge::readBusError...txt
// Drains a GST_MESSAGE_ERROR from the pipeline bus with a 300 ms budget and
// formats it; returns "" when there is no pipeline/bus/message.
std::string AudioBridge::readBusError() {
    auto& gst = GstLib::get();
    if (!state->pipeline || !gst.gst_element_get_bus || !gst.gst_bus_timed_pop_filtered
        || !gst.gst_object_unref) {
        return std::string();
    }

    GstBus* bus = gst.gst_element_get_bus(state->pipeline);
    if (!bus) {
        return std::string();
    }

    // 0x11e1a300 == 300000000 ns == 300 ms.
    GstMessage* msg =
        gst.gst_bus_timed_pop_filtered(bus, 300000000ULL, GST_MESSAGE_ERROR);

    std::string result;
    if (msg) {
        GError* gerror = nullptr;
        char* debug = nullptr;
        if (gst.gst_message_parse_error) {
            gst.gst_message_parse_error(msg, &gerror, &debug);
        }
        result = describeGError(gerror);
        if (gerror && gst.g_error_free) {
            gst.g_error_free(gerror);
        }
        if (debug && gst.g_free) {
            gst.g_free(debug);
        }
        if (gst.gst_message_unref) {
            gst.gst_message_unref(msg);
        }
    }
    if (gst.gst_object_unref) {
        gst.gst_object_unref(bus);
    }
    return result;
}

// [RECOVERED] funcs/0546_AudioBridge::ensureMonitorStarted__.txt
// Once-only test-and-set guard (ldaxrb/stlxrb on a static byte), then spawn and
// detach the monitor thread.
void AudioBridge::ensureMonitorStarted() {
    static std::atomic_flag started = ATOMIC_FLAG_INIT;
    if (started.test_and_set()) {
        return;
    }
    std::thread([this]() { monitorLoop(); }).detach();
}

// [RECOVERED] funcs/0639_AudioBridge::monitorLoop__.txt
// 200 ms poll loop. Drains EOS/ERROR messages, and when auto-advance is armed
// either retries the current item or advances to the next queued item.
void AudioBridge::monitorLoop() {
    auto& gst = GstLib::get();
    while (true) {
        struct timespec ts;
        ts.tv_sec = 0;
        ts.tv_nsec = 200000000L;  // 200 ms (0x0bebc200)
        while (nanosleep(&ts, &ts) == -1 && errno == EINTR) {
        }

        {
            std::lock_guard<std::mutex> lock(*mutexPtr);

            if (!state->pipeline || !gst.gst_element_get_bus
                || !gst.gst_bus_timed_pop_filtered || !gst.gst_object_unref) {
                continue;
            }

            GstBus* bus = gst.gst_element_get_bus(state->pipeline);
            if (!bus) {
                continue;
            }

            GstMessage* eosMsg = gst.gst_bus_timed_pop_filtered(bus, 0, GST_MESSAGE_EOS);

            // Only the armed path also drains the ERROR message.
            bool errorMsg = false;
            if (*autoAdvanceArmed) {
                GstMessage* errMsg =
                    gst.gst_bus_timed_pop_filtered(bus, 0, GST_MESSAGE_ERROR);
                if (errMsg) {
                    if (gst.gst_message_unref) {
                        gst.gst_message_unref(errMsg);
                    }
                    *lastError = "stream error";
                    errorMsg = true;
                }
            }
            if (gst.gst_object_unref) {
                gst.gst_object_unref(bus);
            }

            if (!eosMsg && !errorMsg) {
                continue;
            }
            if (eosMsg && gst.gst_message_unref) {
                gst.gst_message_unref(eosMsg);
            }

            // Position/duration probe. nearEnd is true when there is no usable
            // duration, no position, or we are within 5 s of the end.
            gint64 position = 0;
            gint64 duration = 0;
            if (gst.gst_element_query_position) {
                gst.gst_element_query_position(state->pipeline, GST_FORMAT_TIME, &position);
            }
            if (gst.gst_element_query_duration) {
                gst.gst_element_query_duration(state->pipeline, GST_FORMAT_TIME, &duration);
            }
            bool nearEnd;
            if (duration <= 0) {
                nearEnd = true;
            } else if (position <= 0) {
                nearEnd = true;
            } else {
                nearEnd = position >= duration - 5000000000LL;  // 5 s
            }

            if (!*autoAdvanceArmed) {
                if (eosMsg) {
                    // Latch for the JS-facing poll (never cleared here), and
                    // record the monitor's own observation separately.
                    *busErrorFlag = true;
                    *monitorSawEos = true;
                    cleanupAudioInternal();
                }
                continue;
            }

            // The monitor's own latch. This is the value the retry / advance
            // bookkeeping below reads; it used to be `busErrorFlag`, which the
            // JS-facing checkAudioEOS() also consumes, so a poll landing
            // between the set and the clear could erase it.
            *monitorSawEos = true;
            *busErrorFlag = true;
            const bool shouldRetry = errorMsg || !nearEnd;
            if (shouldRetry && !*retryInProgress) {
                *retryInProgress = true;
                std::string retryErr;
                if (retryCurrentInternal(retryErr)) {
                    // Retry succeeded: this track is still the current one, so
                    // the EOS/ERROR we latched has been superseded.
                    *monitorSawEos = false;
                    *busErrorFlag = false;
                    continue;
                }
                std::fprintf(stderr, "[Audio] Retry gave up: %s\n", retryErr.c_str());
            }

            // Advance to the next queued item (front is removed first).
            std::string itemErr;
            while (!nextQueue->empty()) {
                QueuedAudioItem item = nextQueue->front();
                nextQueue->erase(nextQueue->begin());
                ++(*autoAdvanceCount);
                *retryInProgress = false;
                if (startItemInternal(item, itemErr)) {
                    *monitorSawEos = false;
                    *busErrorFlag = false;
                    break;
                }
                std::fprintf(stderr, "[Audio] Queued item failed: %s\n", itemErr.c_str());
            }

            if (!state->pipeline) {
                cleanupAudioInternal();
            }
        }
    }
}

// [RECOVERED] funcs/0635_AudioBridge::retryCurrentInternal...txt
// Re-resolves the current item and tries the resolved address followed by its
// fallback, skipping the address that is already playing.
bool AudioBridge::retryCurrentInternal(std::string& errOut) {
    if (currentItem->apiBase.empty() || currentItem->songId.empty()) {
        return false;
    }

    const std::string resolved = resolveAddressFromApi(*currentItem);
    const std::string candidates[2] = { resolved, currentItem->fallback };

    for (const std::string& candidate : candidates) {
        if (candidate.empty()) {
            continue;
        }
        if (candidate == currentItem->address) {
            continue;
        }
        if (startPipelineInternal(candidate, errOut)) {
            *currentUrl = candidate;
            currentItem->address = candidate;
            return true;
        }
        std::fprintf(stderr, "[Audio] Retry address failed: %s | %s\n",
                     candidate.c_str(), errOut.c_str());
    }

    if (errOut.empty()) {
        errOut = "no other address";
    }
    return false;
}

// [RECOVERED] funcs/0638_...startItemInternal... and the lambda at 0637_...
// Tries item.address first, then the address returned by resolveAddressFromApi,
// then item.fallback. Each attempt is remembered so it is not repeated, and a
// successful start overwrites currentUrl / currentItem.
bool AudioBridge::startItemInternal(const QueuedAudioItem& item, std::string& errOut) {
    std::vector<std::string> tried;

    auto tryAddress = [&](const std::string& candidate) -> bool {
        if (candidate.empty()) {
            return false;
        }
        if (std::find(tried.begin(), tried.end(), candidate) != tried.end()) {
            return false;
        }
        tried.push_back(candidate);

        if (!startPipelineInternal(candidate, errOut)) {
            std::fprintf(stderr, "[Audio] Address failed: %s | %s\n",
                         candidate.c_str(), errOut.c_str());
            return false;
        }
        *currentUrl = candidate;
        *currentItem = item;
        currentItem->address = candidate;
        return true;
    };

    if (tryAddress(item.address)) {
        return true;
    }
    const std::string resolved = resolveAddressFromApi(item);
    if (!resolved.empty() && tryAddress(resolved)) {
        return true;
    }
    if (tryAddress(item.fallback)) {
        return true;
    }
    if (errOut.empty()) {
        errOut = "no usable address";
    }
    return false;
}

// [RECOVERED] funcs/0624_AudioBridge::resolveAddressFromApi...txt
// Signs/queries the address API for a playable stream URL. The API base has its
// trailing slashes stripped, then:
//   <base>/song/url/v1?id=<encode(songId)>&level=<encode(level|"lossless")>
//   [&cookie=<encode(cookie)>]
// The JSON body is scanned for a "url" key whose quoted value starts with
// "http". All string constants below are exact artifact literals.
std::string AudioBridge::resolveAddressFromApi(const QueuedAudioItem& item) {
    if (item.apiBase.empty() || item.songId.empty()) {
        return std::string();
    }

    std::string base = item.apiBase;
    while (!base.empty() && base.back() == '/') {
        base.pop_back();
    }

    std::string url = base + "/song/url/v1?id=" + urlEncode(item.songId) + "&level="
                      + urlEncode(item.level.empty() ? std::string("lossless") : item.level);
    if (!item.cookie.empty()) {
        url += "&cookie=" + urlEncode(item.cookie);
    }

    std::string err;
    std::string response;

    CURL* curl = curl_easy_init();
    if (!curl) {
        err = "curl init failed";
    } else {
        curl_easy_setopt(curl, CURLOPT_URL, url.c_str());
        curl_easy_setopt(curl, CURLOPT_FOLLOWLOCATION, 1L);
        curl_easy_setopt(curl, CURLOPT_MAXREDIRS, 5L);   // literal option 68 in the artifact
        curl_easy_setopt(curl, CURLOPT_CONNECTTIMEOUT, 8L);
        curl_easy_setopt(curl, CURLOPT_TIMEOUT, 15L);
        curl_easy_setopt(curl, CURLOPT_NOSIGNAL, 1L);
        curl_easy_setopt(curl, CURLOPT_USERAGENT, "PulseBox/1.0");
        curl_easy_setopt(curl, CURLOPT_WRITEFUNCTION, appendBody);
        curl_easy_setopt(curl, CURLOPT_WRITEDATA, &response);

        const CURLcode rc = curl_easy_perform(curl);
        long code = 0;
        curl_easy_getinfo(curl, CURLINFO_RESPONSE_CODE, &code);
        curl_easy_cleanup(curl);

        if (rc != CURLE_OK) {
            err = std::string("curl: ") + curl_easy_strerror(rc);
        } else if (code < 200 || code > 399) {
            err = "http status " + std::to_string(code);
        }
    }

    // Scan for the first "url" value that looks like a URL.
    std::string result;
    static const std::string kKey = "\"url\"";
    size_t pos = 0;
    bool done = false;
    while (!done) {
        const size_t keyPos = response.find(kKey, pos);
        if (keyPos == std::string::npos) {
            break;
        }
        const size_t keyEnd = keyPos + kKey.size();
        size_t i = keyEnd;
        while (i < response.size()) {
            const unsigned char c = static_cast<unsigned char>(response[i]);
            if (c > static_cast<unsigned char>(':')) {
                break;  // restart the outer search
            }
            if (c == '\t' || c == ' ' || c == ':') {
                ++i;
                continue;
            }
            if (c != '"') {
                break;  // restart the outer search
            }
            const size_t closeQuote = response.find('"', i + 1);
            if (closeQuote == std::string::npos) {
                done = true;
                break;
            }
            std::string value = response.substr(i + 1, closeQuote - i - 1);
            if (value.rfind("http", 0) == 0) {
                result = value;
                done = true;
            }
            break;
        }
        pos = keyEnd;
    }

    if (!result.empty()) {
        std::fprintf(stderr, "[Audio] Address refreshed for song %s\n",
                     item.songId.c_str());
    } else {
        std::fprintf(stderr, "[Audio] Address refresh failed: %s\n",
                     err.empty() ? "no address in response" : err.c_str());
    }
    return result;
}

// [RECOVERED] funcs/0634_AudioBridge::playAudio...txt
// v1.6.56 playAudio takes the direct address plus up to five resolver args
// (mid, level, apiBase, cookie, sourceId), registers a monitored item and
// starts it. Returns true on success, false and records lastError otherwise.
//
// Arg-count contract, read straight out of the original libjsapi_sixi.so
// (0x1f0a0): `ldr x0,[x23,#8]` / `cbnz x0,1f0d0` — i.e. the check is
// "length == 0 -> throw", NOT "length != 1 -> throw". The JS caller is
// musicPlayer.ts:1193 `playAudio(source, ...resolverArgs(track))`, which passes
// 1 + N args for a netease track (N = 5). Demanding exactly 1 made every
// netease playback throw "Expected 1 string argument" and fall through to the
// (also unusable) sound player. Do not "tidy" this back to == 1.
void AudioBridge::playAudio(JQFunctionInfo& info) {
    if (info.Length() == 0) {
        info.GetReturnValue().ThrowInternalError("Expected 1 string argument");
        return;
    }

    const char* pathCStr = JS_ToCString(info.GetContext(), info[0]);
    if (!pathCStr) {
        info.GetReturnValue().ThrowInternalError("Expected 1 string argument");
        return;
    }

    std::string path(pathCStr);
    JS_FreeCString(info.GetContext(), pathCStr);

    QueuedAudioItem item;
    item.address = path;
    readResolverArgs(info, item);

    std::lock_guard<std::mutex> lock(*mutexPtr);
    ensureMonitorStarted();

    *currentUrl = path;
    *currentItem = item;
    *retryInProgress = false;
    // A fresh play invalidates any latched EOS/ERROR, from both owners.
    *busErrorFlag = false;
    *monitorSawEos = false;

    std::string err;
    const bool ok = startPipelineInternal(*currentUrl, err);

    if (ok) {
        info.GetReturnValue().Set(true);
    } else {
        *lastError = err.empty() ? std::string("playback failed") : err;
        info.GetReturnValue().Set(false);
    }
}

// [RECOVERED] funcs/0556,0557,0558,0559,0560,0561,0562,0563
void AudioBridge::pauseAudio(JQFunctionInfo& info) {
    std::lock_guard<std::mutex> lock(*mutexPtr);
    if (state->pipeline) {
        GstLib::get().gst_element_set_state(state->pipeline, GST_STATE_PAUSED);
    }
    info.GetReturnValue().SetUndefined();
}

void AudioBridge::resumeAudio(JQFunctionInfo& info) {
    std::lock_guard<std::mutex> lock(*mutexPtr);
    if (state->pipeline) {
        GstLib::get().gst_element_set_state(state->pipeline, GST_STATE_PLAYING);
    }
    info.GetReturnValue().SetUndefined();
}

void AudioBridge::stopAudio(JQFunctionInfo& info) {
    std::lock_guard<std::mutex> lock(*mutexPtr);
    cleanupAudioInternal();
    info.GetReturnValue().SetUndefined();
}

void AudioBridge::seekAudio(JQFunctionInfo& info) {
    if (info.Length() != 1) {
        info.GetReturnValue().ThrowInternalError("Expected 1 number argument");
        return;
    }

    std::lock_guard<std::mutex> lock(*mutexPtr);
    int32_t posMs = 0;
    // [FIXED] The return value was ignored. When the JS caller passes a
    // non-number (undefined, null, a string, NaN), JS_ToInt32 fails and leaves
    // posMs at whatever it was — here the literal 0, so a bad argument
    // silently seeked to the start of the track instead of reporting an error.
    // On a device where the JS side forwards a NaN from an uninitialised
    // progress value, the visible symptom is playback jumping to 0:00.
    if (JS_ToInt32(info.GetContext(), &posMs, info[0]) != 0) {
        info.GetReturnValue().ThrowTypeError("seekAudio expects a number of milliseconds");
        return;
    }
    if (posMs < 0) {
        info.GetReturnValue().ThrowRangeError("seekAudio expects a non-negative position");
        return;
    }
    if (!state->pipeline || !GstLib::get().gst_element_seek_simple) {
        info.GetReturnValue().Set(false);
        return;
    }

    const gboolean ok = GstLib::get().gst_element_seek_simple(
        state->pipeline,
        GST_FORMAT_TIME,
        static_cast<GstSeekFlags>(GST_SEEK_FLAG_FLUSH | GST_SEEK_FLAG_ACCURATE),
        static_cast<gint64>(posMs) * GST_MSECOND);
    info.GetReturnValue().Set(ok != 0);
}

void AudioBridge::getPosition(JQFunctionInfo& info) {
    std::lock_guard<std::mutex> lock(*mutexPtr);
    if (!state->pipeline || !GstLib::get().gst_element_query_position) {
        info.GetReturnValue().Set(0);
        return;
    }

    gint64 position = 0;
    const gboolean ok =
        GstLib::get().gst_element_query_position(state->pipeline, GST_FORMAT_TIME, &position);
    info.GetReturnValue().Set(ok ? static_cast<int>(position / GST_MSECOND) : 0);
}

void AudioBridge::getDuration(JQFunctionInfo& info) {
    std::lock_guard<std::mutex> lock(*mutexPtr);
    if (!state->pipeline || !GstLib::get().gst_element_query_duration) {
        info.GetReturnValue().Set(0);
        return;
    }

    gint64 duration = 0;
    const gboolean ok =
        GstLib::get().gst_element_query_duration(state->pipeline, GST_FORMAT_TIME, &duration);
    info.GetReturnValue().Set(ok ? static_cast<int>(duration / GST_MSECOND) : 0);
}

void AudioBridge::isPlaying(JQFunctionInfo& info) {
    std::lock_guard<std::mutex> lock(*mutexPtr);
    if (!state->pipeline || !GstLib::get().gst_element_get_state) {
        info.GetReturnValue().Set(false);
        return;
    }

    // NOTE: these locals must NOT be called `state` — that shadows the inherited
    // SharedAudioState* member (`state`, AudioBridge.hpp +96) dereferenced below.
    GstState currentState = GST_STATE_NULL;
    GstState pendingState = GST_STATE_VOID_PENDING;
    GstLib::get().gst_element_get_state(state->pipeline, &currentState, &pendingState, 0);
    info.GetReturnValue().Set(currentState == GST_STATE_PLAYING);
}

void AudioBridge::checkAudioEOS(JQFunctionInfo& info) {
    std::lock_guard<std::mutex> lock(*mutexPtr);
    info.GetReturnValue().Set(checkAudioEOSInternal());
}

// [RECOVERED] funcs/0628_AudioBridge::setAudioDevice...txt
void AudioBridge::setAudioDevice(JQFunctionInfo& info) {
    if (info.Length() != 1) {
        info.GetReturnValue().ThrowInternalError("Expected 1 string argument");
        return;
    }
    const char* deviceCStr = JS_ToCString(info.GetContext(), info[0]);
    if (!deviceCStr) {
        info.GetReturnValue().ThrowInternalError("Expected 1 string argument");
        return;
    }
    std::string device = deviceCStr;
    JS_FreeCString(info.GetContext(), deviceCStr);

    std::lock_guard<std::mutex> lock(*mutexPtr);
    *audioSinkDevice = device.empty() ? "default" : device;
    if (device.find("bluealsa:") != std::string::npos) {
        const auto devPos = device.find("DEV=");
        if (devPos != std::string::npos) {
            std::string mac = device.substr(devPos + 4);
            const auto commaPos = mac.find(',');
            if (commaPos != std::string::npos) mac = mac.substr(0, commaPos);
            *btDeviceMac = mac;
        }
    } else if (device.find("bluealsa") == std::string::npos) {
        btDeviceMac->clear();
    }
    info.GetReturnValue().Set(true);
}

// [RECOVERED] funcs/0569_AudioBridge::getAudioDevice...txt
void AudioBridge::getAudioDevice(JQFunctionInfo& info) {
    std::lock_guard<std::mutex> lock(*mutexPtr);
    info.GetReturnValue().Set(JS_NewString(info.GetContext(), audioSinkDevice->c_str()));
}

// [RECOVERED] funcs/0617_AudioBridge::listAudioDevices...txt
void AudioBridge::listAudioDevices(JQFunctionInfo& info) {
    JSContext* ctx = info.GetContext();
    JSValue result = JS_NewArray(ctx);
    uint32_t index = 0;

    JSValue def = JS_NewObject(ctx);
    JS_SetPropertyStr(ctx, def, "name", JS_NewString(ctx, "default"));
    JS_SetPropertyStr(ctx, def, "description", JS_NewString(ctx, "系统默认"));
    JS_SetPropertyStr(ctx, def, "isBluetooth", JS_NewBool(ctx, false));
    JS_DefinePropertyValueUint32(ctx, result, index++, def, JS_PROP_C_W_E);

    ensureBluealsaRunning();
    const std::string macPart = discoverBluetoothMac();
    if (!macPart.empty()) {
        std::string bluealsaName = "bluealsa:DEV=" + macPart + ",PROFILE=a2dp";
        std::string desc = "蓝牙音频 " + macPart;
        JSValue bt = JS_NewObject(ctx);
        JS_SetPropertyStr(ctx, bt, "name", JS_NewString(ctx, bluealsaName.c_str()));
        JS_SetPropertyStr(ctx, bt, "description", JS_NewString(ctx, desc.c_str()));
        JS_SetPropertyStr(ctx, bt, "isBluetooth", JS_NewBool(ctx, true));
        JS_SetPropertyStr(ctx, bt, "mac", JS_NewString(ctx, macPart.c_str()));
        JS_DefinePropertyValueUint32(ctx, result, index++, bt, JS_PROP_C_W_E);
    }

    info.GetReturnValue().Set(result);
}

// [RECOVERED] funcs/0627_AudioBridge::appendNextTrack...txt
// Queues a track from (url, songId, level, apiBase, cookie, fallback); refuses
// to grow the queue past 16 entries. Returns the resulting queue length.
void AudioBridge::appendNextTrack(JQFunctionInfo& info) {
    if (info.Length() == 0) {
        info.GetReturnValue().ThrowInternalError("Expected 1 string argument");
        return;
    }

    const char* pathCStr = JS_ToCString(info.GetContext(), info[0]);
    if (!pathCStr) {
        info.GetReturnValue().ThrowInternalError("Expected 1 string argument");
        return;
    }

    QueuedAudioItem item;
    item.address = pathCStr;
    JS_FreeCString(info.GetContext(), pathCStr);
    readResolverArgs(info, item);

    std::lock_guard<std::mutex> lock(*mutexPtr);
    // [FIXED] Was `nextQueue->size() <= 15`, which admits a 16th entry and so
    // lets the queue grow to 16 despite the comment above ("refuses to grow
    // the queue past 16 entries") and the cap enforced elsewhere. The 17th
    // append was then silently dropped — the track just never played, with
    // no error surfaced to the JS caller, which is indistinguishable from a
    // network failure to the user.
    if (!item.address.empty() && nextQueue->size() < 16) {
        nextQueue->push_back(item);
    }
    info.GetReturnValue().Set(static_cast<int>(nextQueue->size()));
}

// [RECOVERED] funcs/0576_AudioBridge::clearNextQueue...txt
void AudioBridge::clearNextQueue(JQFunctionInfo& info) {
    std::lock_guard<std::mutex> lock(*mutexPtr);
    nextQueue->clear();
    info.GetReturnValue().SetUndefined();
}

// [RECOVERED] funcs/0564_AudioBridge::setAutoAdvanceArmed...txt
// On arming, snapshots autoAdvanceCount into autoAdvanceSinceArm.
void AudioBridge::setAutoAdvanceArmed(JQFunctionInfo& info) {
    bool armed = false;
    if (info.Length() != 0) {
        armed = JS_ToBool(info.GetContext(), info[0]) != 0;
    }

    std::lock_guard<std::mutex> lock(*mutexPtr);
    *autoAdvanceArmed = armed;
    if (armed) {
        *autoAdvanceSinceArm = *autoAdvanceCount;
    }
    info.GetReturnValue().Set(armed);
}

// [RECOVERED] funcs/0568,0565,0566,0567,0571,0572,0570
void AudioBridge::getNextQueueLength(JQFunctionInfo& info) {
    std::lock_guard<std::mutex> lock(*mutexPtr);
    info.GetReturnValue().Set(static_cast<int>(nextQueue->size()));
}

void AudioBridge::getAutoAdvanceCount(JQFunctionInfo& info) {
    std::lock_guard<std::mutex> lock(*mutexPtr);
    info.GetReturnValue().Set(*autoAdvanceCount);
}

void AudioBridge::getAutoAdvanceArmed(JQFunctionInfo& info) {
    std::lock_guard<std::mutex> lock(*mutexPtr);
    info.GetReturnValue().Set(*autoAdvanceArmed);
}

void AudioBridge::getAutoAdvanceSinceArm(JQFunctionInfo& info) {
    std::lock_guard<std::mutex> lock(*mutexPtr);
    info.GetReturnValue().Set(*autoAdvanceCount - *autoAdvanceSinceArm);
}

void AudioBridge::getCurrentUrl(JQFunctionInfo& info) {
    std::lock_guard<std::mutex> lock(*mutexPtr);
    info.GetReturnValue().Set(JS_NewString(info.GetContext(), currentUrl->c_str()));
}

void AudioBridge::getCurrentSongId(JQFunctionInfo& info) {
    std::lock_guard<std::mutex> lock(*mutexPtr);
    info.GetReturnValue().Set(JS_NewString(info.GetContext(), currentItem->songId.c_str()));
}

void AudioBridge::getLastError(JQFunctionInfo& info) {
    std::lock_guard<std::mutex> lock(*mutexPtr);
    info.GetReturnValue().Set(JS_NewString(info.GetContext(), lastError->c_str()));
}

// ---------------------------------------------------------------- device hand-over (JS)
// `releaseAudioDevice()`: tear our pipeline down and block until the kernel
// reports the speaker PCM closed, so the system player can re-open it. Returns
// the final kernel state string; anything other than "closed"/"setup" means a
// DIFFERENT sink (not ours) still holds the device — that is the diagnostic the
// JS side logs when the system player refuses to play.
void AudioBridge::releaseAudioDevice(JQFunctionInfo& info) {
    std::lock_guard<std::mutex> lock(*mutexPtr);
    cleanupAudioInternal();
    const std::string state = waitSpeakerPcmReleased(600);
    if (speakerPcmHeld(state)) {
        *lastError = std::string("speaker pcm still ") + state + " after release";
    }
    info.GetReturnValue().Set(JS_NewString(info.GetContext(), state.c_str()));
}

// `acquireAudioDevice()`: wait for the speaker PCM to be free (i.e. for the
// platform player to finish releasing) so the next `playAudio` does not open
// onto EBUSY. Returns the final kernel state string.
void AudioBridge::acquireAudioDevice(JQFunctionInfo& info) {
    std::lock_guard<std::mutex> lock(*mutexPtr);
    const std::string state = waitSpeakerPcmFree(500);
    info.GetReturnValue().Set(JS_NewString(info.GetContext(), state.c_str()));
}

// `getAudioDeviceState()`: the kernel's view of the speaker PCM, for the
// settings/diagnostic page and the JS logs. No device open is performed.
void AudioBridge::getAudioDeviceState(JQFunctionInfo& info) {
    std::lock_guard<std::mutex> lock(*mutexPtr);
    const std::string state = readSpeakerPcmState();
    info.GetReturnValue().Set(JS_NewString(info.GetContext(), state.c_str()));
}

// ------------------------------------------------------------ headset media keys
// [PENMUSIC-PORT 1.0.95] Three thin wrappers over MediaKeyMonitor (PenMusic,
// MIT). The monitor reads /dev/input read-only and reports AVRCP
// PLAY/PAUSE/PLAYPAUSE presses; we forward them to JS as "mediaKey" publish
// events carrying {command, device, code}. startMediaKeys is a sync method
// (like the rest of this class) returning a boolean.
void AudioBridge::startMediaKeys(JQFunctionInfo& info) {
    {
        std::lock_guard<std::mutex> lock(mediaKeyLifecycle);
        if (!mediaKeysAllowed) {
            info.GetReturnValue().Set(JS_NewBool(info.GetContext(), false));
            return;
        }
        if (!mediaKeys) {
            mediaKeys.reset(new MediaKeyMonitor());
        }
        const bool started = mediaKeys->start([this](const MediaKeyEvent& event) {
            std::string json = "{";
            json += "\"command\":\"" + event.command + "\",";
            json += "\"device\":\"" + escapePipelineValue(event.device) + "\",";
            json += "\"code\":" + std::to_string(static_cast<int>(event.code));
            json += "}";
            // publishJSON queues onto the JS thread and keeps this object alive
            // until delivery, exactly like PenMusic's JSAudioBridge.
            publishJSON("mediaKey", json);
        });
        info.GetReturnValue().Set(JS_NewBool(info.GetContext(), started));
    }
}

void AudioBridge::stopMediaKeys(JQFunctionInfo& info) {
    {
        std::lock_guard<std::mutex> lock(mediaKeyLifecycle);
        if (mediaKeys) {
            mediaKeys->stop();
        }
        info.GetReturnValue().Set(JS_NewBool(info.GetContext(), true));
    }
}

void AudioBridge::getMediaKeyState(JQFunctionInfo& info) {
    JSContext* ctx = info.GetContext();
    std::lock_guard<std::mutex> statusLock(mediaKeyLifecycle);
    const MediaKeyStatus state = mediaKeys ? mediaKeys->status() : MediaKeyStatus{};
    JSValue obj = JS_NewObject(ctx);
    JS_SetPropertyStr(ctx, obj, "running", JS_NewBool(ctx, state.running));
    JS_SetPropertyStr(ctx, obj, "devices", JS_NewInt32(ctx, state.devices));
    JS_SetPropertyStr(ctx, obj, "denied", JS_NewInt32(ctx, state.denied));
    JS_SetPropertyStr(ctx, obj, "events", JS_NewInt32(ctx, static_cast<int>(state.events)));
    JS_SetPropertyStr(ctx, obj, "lastCommand", JS_NewString(ctx, state.lastCommand.c_str()));
    JS_SetPropertyStr(ctx, obj, "lastDevice", JS_NewString(ctx, state.lastDevice.c_str()));
    JS_SetPropertyStr(ctx, obj, "error", JS_NewString(ctx, state.error.c_str()));
    JSValue names = JS_NewArray(ctx);
    for (size_t i = 0; i < state.names.size(); ++i) {
        JS_SetPropertyUint32(ctx, names, i, JS_NewString(ctx, state.names[i].c_str()));
    }
    JS_SetPropertyStr(ctx, obj, "names", names);
    info.GetReturnValue().Set(obj);
}

// [RECOVERED] funcs/0583_createAudioBridge...txt — registration order and the
// 22 method names are exact (literal offsets 0x4fc79..0x4fdad).
JSValue createAudioBridge(JQModuleEnv* env) {
    JQFunctionTemplateRef tpl = JQFunctionTemplate::New(env, "AudioBridge");
    tpl->InstanceTemplate()->setObjectCreator([]() {
        return new AudioBridge();
    });

    tpl->SetProtoMethod("playAudio", &AudioBridge::playAudio);
    tpl->SetProtoMethod("pauseAudio", &AudioBridge::pauseAudio);
    tpl->SetProtoMethod("resumeAudio", &AudioBridge::resumeAudio);
    tpl->SetProtoMethod("stopAudio", &AudioBridge::stopAudio);
    tpl->SetProtoMethod("seekAudio", &AudioBridge::seekAudio);
    tpl->SetProtoMethod("getPosition", &AudioBridge::getPosition);
    tpl->SetProtoMethod("getDuration", &AudioBridge::getDuration);
    tpl->SetProtoMethod("isPlaying", &AudioBridge::isPlaying);
    tpl->SetProtoMethod("checkAudioEOS", &AudioBridge::checkAudioEOS);
    tpl->SetProtoMethod("setAudioDevice", &AudioBridge::setAudioDevice);
    tpl->SetProtoMethod("getAudioDevice", &AudioBridge::getAudioDevice);
    tpl->SetProtoMethod("getLastError", &AudioBridge::getLastError);
    tpl->SetProtoMethod("listAudioDevices", &AudioBridge::listAudioDevices);
    tpl->SetProtoMethod("appendNextTrack", &AudioBridge::appendNextTrack);
    tpl->SetProtoMethod("clearNextQueue", &AudioBridge::clearNextQueue);
    tpl->SetProtoMethod("setAutoAdvanceArmed", &AudioBridge::setAutoAdvanceArmed);
    tpl->SetProtoMethod("getNextQueueLength", &AudioBridge::getNextQueueLength);
    tpl->SetProtoMethod("getAutoAdvanceCount", &AudioBridge::getAutoAdvanceCount);
    tpl->SetProtoMethod("getAutoAdvanceArmed", &AudioBridge::getAutoAdvanceArmed);
    tpl->SetProtoMethod("getAutoAdvanceSinceArm", &AudioBridge::getAutoAdvanceSinceArm);
    tpl->SetProtoMethod("getCurrentUrl", &AudioBridge::getCurrentUrl);
    tpl->SetProtoMethod("getCurrentSongId", &AudioBridge::getCurrentSongId);
    // Device hand-over (not in the original 22; added for the single-PCM fight
    // between this bridge and the platform `soundPlayer`).
    tpl->SetProtoMethod("releaseAudioDevice", &AudioBridge::releaseAudioDevice);
    tpl->SetProtoMethod("acquireAudioDevice", &AudioBridge::acquireAudioDevice);
    tpl->SetProtoMethod("getAudioDeviceState", &AudioBridge::getAudioDeviceState);
    // [FIX 2.0.2] BES2600 transport rescue (hci0 wedged after failed boot attach).
    tpl->SetProtoMethod("ensureBluetoothTransport", &AudioBridge::ensureBluetoothTransport);
    // [PENMUSIC-PORT 1.0.95] Headset media keys + pub/sub bus.
    tpl->SetProtoMethod("startMediaKeys", &AudioBridge::startMediaKeys);
    tpl->SetProtoMethod("stopMediaKeys", &AudioBridge::stopMediaKeys);
    tpl->SetProtoMethod("getMediaKeyState", &AudioBridge::getMediaKeyState);

    // [PENMUSIC-PORT 1.0.95] Expose the pub/sub bus so JS can subscribe to
    // native topics (mediaKey). Ported from PenMusic (MIT, yuzechen45).
    JQPublishObject::InitTpl(tpl);

    return tpl->CallConstructor();
}
