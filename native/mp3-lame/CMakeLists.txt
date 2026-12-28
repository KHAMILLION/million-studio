# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
cmake_minimum_required(VERSION 3.18)
project(million_mp3 C CXX)
set(REPO ${CMAKE_CURRENT_SOURCE_DIR}/../..)
set(LAME ${REPO}/third_party/lame)

# LAME is LGPL. It is always a shared library of its own, never mixed into
# ours, so that anyone can swap in another build of it.
file(GLOB LAME_SOURCES ${LAME}/libmp3lame/*.c)
add_library(mp3lame SHARED ${LAME_SOURCES})
target_include_directories(mp3lame PUBLIC ${LAME}/include PRIVATE config ${LAME}/libmp3lame)
target_compile_definitions(mp3lame PRIVATE HAVE_CONFIG_H=1)
target_compile_options(mp3lame PRIVATE -w -O3)
target_link_libraries(mp3lame PRIVATE m)

if(NOT TARGET million_core)
  add_subdirectory(${REPO}/native/million-core ${CMAKE_CURRENT_BINARY_DIR}/million-core)
endif()
add_library(million_mp3 STATIC mp3_export.cpp)
target_include_directories(million_mp3 PUBLIC include)
target_compile_features(million_mp3 PUBLIC cxx_std_17)
target_compile_options(million_mp3 PRIVATE -Wall -Wextra)
set_target_properties(million_mp3 PROPERTIES POSITION_INDEPENDENT_CODE ON)
target_link_libraries(million_mp3 PUBLIC million_core PRIVATE mp3lame)

if(CMAKE_PROJECT_NAME STREQUAL "million_mp3")
  add_executable(mp3_tests tests/mp3_tests.cpp)
  target_include_directories(mp3_tests PRIVATE ${REPO}/native/million-core/tests)
  target_link_libraries(mp3_tests PRIVATE million_mp3)
endif()
