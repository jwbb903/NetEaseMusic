#pragma once

#include <cstdint>
#include <string>

struct _GError;
struct _GstElement;
struct _GstBus;
struct _GstMessage;

typedef _GError GError;
typedef _GstElement GstElement;
typedef _GstBus GstBus;
typedef _GstMessage GstMessage;
typedef std::int64_t gint64;
typedef std::uint64_t guint64;
typedef int gboolean;

enum GstState {
    GST_STATE_VOID_PENDING = 0,
    GST_STATE_NULL = 1,
    GST_STATE_READY = 2,
    GST_STATE_PAUSED = 3,
    GST_STATE_PLAYING = 4
};

enum GstStateChangeReturn {
    GST_STATE_CHANGE_FAILURE = 0,
    GST_STATE_CHANGE_SUCCESS = 1,
    GST_STATE_CHANGE_ASYNC = 2,
    GST_STATE_CHANGE_NO_PREROLL = 3
};

enum GstFormat {
    GST_FORMAT_UNDEFINED = 0,
    GST_FORMAT_DEFAULT = 1,
    GST_FORMAT_BYTES = 2,
    GST_FORMAT_TIME = 3
};

enum GstSeekFlags {
    GST_SEEK_FLAG_NONE = 0,
    GST_SEEK_FLAG_FLUSH = 1 << 0,
    GST_SEEK_FLAG_ACCURATE = 1 << 1
};

enum GstMessageType {
    GST_MESSAGE_UNKNOWN = 0,
    GST_MESSAGE_EOS = 1 << 0,
    GST_MESSAGE_ERROR = 1 << 1
};

static constexpr gint64 GST_MSECOND = 1000000LL;

class GstLib {
public:
    using gst_init_t = void (*)(int*, char***);
    using gst_parse_launch_t = GstElement* (*)(const char*, GError**);
    using gst_element_set_state_t = GstStateChangeReturn (*)(GstElement*, GstState);
    using gst_object_unref_t = void (*)(void*);
    using gst_element_seek_simple_t = gboolean (*)(GstElement*, GstFormat, GstSeekFlags, gint64);
    using gst_element_query_position_t = gboolean (*)(GstElement*, GstFormat, gint64*);
    using gst_element_query_duration_t = gboolean (*)(GstElement*, GstFormat, gint64*);
    using gst_element_get_state_t = GstStateChangeReturn (*)(GstElement*, GstState*, GstState*, guint64);
    using gst_element_get_bus_t = GstBus* (*)(GstElement*);
    using gst_bus_timed_pop_filtered_t = GstMessage* (*)(GstBus*, guint64, GstMessageType);
    using gst_bus_pop_t = GstMessage* (*)(GstBus*);
    using gst_message_unref_t = void (*)(GstMessage*);
    using gst_mini_object_unref_t = void (*)(void*);
    using gst_bin_get_by_name_t = GstElement* (*)(void*, const char*);
    using gst_message_parse_error_t = void (*)(GstMessage*, GError**, char**);
    using g_error_free_t = void (*)(GError*);
    using g_free_t = void (*)(void*);

    bool loaded = false;
    void* handle = nullptr;
    void* gobject_handle = nullptr;
    void* glib_handle = nullptr;

    gst_init_t gst_init = nullptr;
    gst_parse_launch_t gst_parse_launch = nullptr;
    gst_element_set_state_t gst_element_set_state = nullptr;
    gst_object_unref_t gst_object_unref = nullptr;
    gst_element_seek_simple_t gst_element_seek_simple = nullptr;
    gst_element_query_position_t gst_element_query_position = nullptr;
    gst_element_query_duration_t gst_element_query_duration = nullptr;
    gst_element_get_state_t gst_element_get_state = nullptr;
    gst_element_get_bus_t gst_element_get_bus = nullptr;
    gst_bus_timed_pop_filtered_t gst_bus_timed_pop_filtered = nullptr;
    gst_bus_pop_t gst_bus_pop = nullptr;
    gst_message_unref_t gst_message_unref = nullptr;
    gst_mini_object_unref_t gst_mini_object_unref = nullptr;
    gst_bin_get_by_name_t gst_bin_get_by_name = nullptr;
    gst_message_parse_error_t gst_message_parse_error = nullptr;
    g_error_free_t g_error_free = nullptr;
    g_free_t g_free = nullptr;

    GstLib();
    ~GstLib();

    static GstLib& get();
};
