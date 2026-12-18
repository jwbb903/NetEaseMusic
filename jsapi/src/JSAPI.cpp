#include <jsmodules/JSCModuleExtension.h>
#include <jquick_config.h>
#include "Audio/AudioBridge.hpp"
#include "PenAudio/JSPenAudioBridge.hpp"
#include "Shell/JSShell.hpp"

using namespace JQUTIL_NS;

static std::vector<std::string> exportList = {
    "AudioBridge",
    "PenAudio",
    "Shell"
};

static int module_init(JSContext *ctx, JSModuleDef *m)
{
    auto env = JQModuleEnv::CreateModule(ctx, m, "sixi");

    env->setModuleExport("AudioBridge", createAudioBridge(env.get()));
    // [2.1.44] PenMusic ffmpeg|aplay engine, the second selectable player backend.
    env->setModuleExport("PenAudio", createPenAudioBridge(env.get()));
    env->setModuleExport("Shell", createShell(env.get()));

    env->setModuleExportDone(JS_UNDEFINED, exportList);
    return 0;
}

DEF_MODULE_LOAD_FUNC_EXPORT(sixi, module_init, exportList)

extern "C" JQUICK_EXPORT void custom_init_jsapis()
{
    registerCModuleLoader("sixi", &sixi_module_load);
}
