# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
cmake_minimum_required(VERSION 3.22.1)
project(millionengine C CXX)

set(REPO ${CMAKE_CURRENT_SOURCE_DIR}/../../../../../../..)
add_subdirectory(${REPO}/third_party/oboe ${CMAKE_CURRENT_BINARY_DIR}/oboe)
add_subdirectory(${REPO}/native/million-core ${CMAKE_CURRENT_BINARY_DIR}/million-core)

add_subdirectory(${REPO}/native/mp3-lame ${CMAKE_CURRENT_BINARY_DIR}/mp3-lame)

add_library(millionengine SHARED bridge.cpp ${REPO}/native/device-android/oboe_device.cpp)
target_include_directories(millionengine PRIVATE ${REPO}/native/device-android)
target_compile_features(millionengine PRIVATE cxx_std_17)
target_compile_options(millionengine PRIVATE -Wall -Wextra -fvisibility=hidden)
target_link_libraries(millionengine PRIVATE million_core million_mp3 oboe log)
# Newer phones use 16 KB memory pages and refuse libraries built without this.
target_link_options(millionengine PRIVATE "-Wl,-z,max-page-size=16384")
target_link_options(mp3lame PRIVATE "-Wl,-z,max-page-size=16384")
