#include "GstLib.hpp"

#include <cstdio>
#include <dlfcn.h>

GstLib::GstLib() {
    const char* gst_paths[] = {
        "/usr/lib/libgstreamer-1.0.so",
        "/usr/lib/libgstreamer-1.0.so.0",
        "libgstreamer-1.0.so.0",
        "libgstreamer-1.0.so",
        nullptr
    };

    for (int index = 0; gst_paths[index]; index += 1) {
        handle = dlopen(gst_paths[index], RTLD_LAZY | RTLD_GLOBAL);
        if (handle) {
            break;
        }
    }

    if (!handle) {
        std::fprintf(stderr, "[Audio] Failed to load libgstreamer-1.0.so\n");
        return;
    }

#define LOAD_GST(symbol) symbol = reinterpret_cast<decltype(symbol)>(dlsym(handle, #symbol))
    LOAD_GST(gst_init);
    LOAD_GST(gst_parse_launch);
    LOAD_GST(gst_element_set_state);
    LOAD_GST(gst_object_unref);
    LOAD_GST(gst_element_seek_simple);
    LOAD_GST(gst_element_query_position);
    LOAD_GST(gst_element_query_duration);
    LOAD_GST(gst_element_get_state);
    LOAD_GST(gst_element_get_bus);
    LOAD_GST(gst_bus_timed_pop_filtered);
    LOAD_GST(gst_bus_pop);
    LOAD_GST(gst_message_unref);
    LOAD_GST(gst_mini_object_unref);
    LOAD_GST(gst_bin_get_by_name);
    LOAD_GST(gst_message_parse_error);
#undef LOAD_GST

    const char* glib_paths[] = {
        "libglib-2.0.so.0",
        "libglib-2.0.so",
        nullptr
    };

    g_error_free = reinterpret_cast<decltype(g_error_free)>(dlsym(RTLD_DEFAULT, "g_error_free"));
    g_free = reinterpret_cast<decltype(g_free)>(dlsym(RTLD_DEFAULT, "g_free"));

    if (!g_error_free || !g_free) {
        for (int index = 0; glib_paths[index]; index += 1) {
            glib_handle = dlopen(glib_paths[index], RTLD_LAZY);
            if (!glib_handle) {
                continue;
            }
            if (!g_error_free) {
                g_error_free = reinterpret_cast<decltype(g_error_free)>(dlsym(glib_handle, "g_error_free"));
            }
            if (!g_free) {
                g_free = reinterpret_cast<decltype(g_free)>(dlsym(glib_handle, "g_free"));
            }
            if (g_error_free && g_free) {
                break;
            }
        }
    }

    if (gst_init && gst_parse_launch && gst_element_set_state && gst_object_unref) {
        gst_init(nullptr, nullptr);
        loaded = true;
        std::printf("[Audio] GStreamer loaded successfully\n");
    }
}

GstLib::~GstLib() {
    if (glib_handle) {
        dlclose(glib_handle);
        glib_handle = nullptr;
    }
    if (gobject_handle) {
        dlclose(gobject_handle);
        gobject_handle = nullptr;
    }
    if (handle) {
        dlclose(handle);
        handle = nullptr;
    }
}

GstLib& GstLib::get() {
    static GstLib instance;
    return instance;
}
