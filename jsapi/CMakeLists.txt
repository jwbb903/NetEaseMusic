cmake_minimum_required(VERSION 3.10)
set(CMAKE_LINK_DEPENDS_USE_COMPILER FALSE)
project(jsapi_sixi C CXX)
set(CMAKE_DEPEND_INFO_SKIP 1)
set(CMAKE_LINK_DEPENDS_USE_LINKER 0)
set(LIB_NAME jsapi_sixi)
set(MID_LIB_NAME iot_sdk_lib)

if(NOT DEFINED ENV{CROSS_TOOLCHAIN_PREFIX})
    set(CMAKE_C_COMPILER "/root/miniapp/jsapi/toolchains/aarch64--glibc--stable-2018.11-1/bin/aarch64-buildroot-linux-gnu-gcc")
    set(CMAKE_CXX_COMPILER "/root/miniapp/jsapi/toolchains/aarch64--glibc--stable-2018.11-1/bin/aarch64-buildroot-linux-gnu-g++")
    message("Using default toolchain: aarch64-buildroot-linux-gnu")
else()
    set(CMAKE_C_COMPILER "$ENV{CROSS_TOOLCHAIN_PREFIX}gcc")
    set(CMAKE_CXX_COMPILER "$ENV{CROSS_TOOLCHAIN_PREFIX}g++")
    message("Using toolchain from environment: $ENV{CROSS_TOOLCHAIN_PREFIX}")
endif()

set(IOT_UI_SDK_PATH "${CMAKE_SOURCE_DIR}/iot-miniapp-sdk")
set(CMAKE_FIND_ROOT_PATH "${CMAKE_SOURCE_DIR}/lib")
set(CMAKE_FIND_ROOT_PATH_MODE_PROGRAM NEVER)
set(CMAKE_FIND_ROOT_PATH_MODE_LIBRARY ONLY)
set(CMAKE_FIND_ROOT_PATH_MODE_INCLUDE ONLY)

include_directories(
    ${CMAKE_SOURCE_DIR}/src/
    ${CMAKE_SOURCE_DIR}/include
    ${CMAKE_SOURCE_DIR}/lib/nlohmann/include
    ${CMAKE_SOURCE_DIR}/third_party
)
set(CURL_LIBRARY "${CMAKE_SOURCE_DIR}/lib/libcurl.so")
set(SQLITE_LIBRARY "${CMAKE_SOURCE_DIR}/lib/libsqlite3.so")
link_directories(${IOT_UI_SDK_PATH}/lib)
message("CURL_LIBRARY: ${CURL_LIBRARY}")
message("SQLITE_LIBRARY: ${SQLITE_LIBRARY}")

set(CMAKE_CXX_STANDARD 17)

add_compile_options(-Wall -Werror=return-type -Wno-psabi)
if(CMAKE_BUILD_TYPE STREQUAL "Release")
    add_compile_options(-Os)
else()
    add_compile_options(-g -O0)
    add_compile_options(-Wformat -Wformat-security -fstack-protector --param ssp-buffer-size=4)
endif()

file(GLOB_RECURSE LIB_SOURCES iot-miniapp-sdk/src/*.cpp)
add_library(${MID_LIB_NAME} STATIC ${LIB_SOURCES})
target_compile_options(${MID_LIB_NAME} PRIVATE -w)
target_include_directories(${MID_LIB_NAME} PUBLIC ${IOT_UI_SDK_PATH}/include)
set_target_properties(${MID_LIB_NAME} PROPERTIES POSITION_INDEPENDENT_CODE ON)

set(SOURCES
    src/JSAPI.cpp
    src/Audio/AudioBridge.cpp
    src/Audio/GstLib.cpp
    src/Media/MediaKeyMonitor.cpp
    src/PenAudio/PenAudioBridge.cpp
    src/PenAudio/AudioOutput.cpp
    src/PenAudio/TagReader.cpp
    src/PenAudio/JSPenAudioBridge.cpp
    src/Shell/JSShell.cpp
    src/Shell/Shell.cpp
)
# [CRITICAL FIX 2026-12-02] src/Media/MediaKeyMonitor.cpp was missing from this
# list. AudioBridge.cpp references MediaKeyMonitor::{start,stop,status,~} but the
# implementation was never compiled in; the -Wl,-unresolved-symbols=ignore-all
# below let the .so link anyway, with those symbols left undefined. On firmware
# 3.5.0 the HOST /usr/bin/miniapp exported them, so dlopen resolved them from the
# host and everything worked. The 2026-12-02 firmware update removed them, and
# the lazy PLT binding then aborted the WHOLE runtime on first call
# ("/usr/bin/miniapp: symbol lookup error: ... undefined symbol:
# _ZN15MediaKeyMonitor5startE..." in syslog) = the app "instant crash" on open
# (musicPlayerService restore -> register media keys -> boom). Always compile
# every TU our own sources reference.
add_library(${LIB_NAME} SHARED ${SOURCES})
target_link_libraries(${LIB_NAME} PRIVATE
    ${MID_LIB_NAME}
    ${CURL_LIBRARY}
    ${SQLITE_LIBRARY}
    -Wl,-unresolved-symbols=ignore-all)
