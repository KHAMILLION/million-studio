# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
cmake_minimum_required(VERSION 3.18)
project(million_core CXX)

add_library(million_core STATIC src/align.cpp src/analysis.cpp src/effects.cpp src/engine.cpp src/drums.cpp src/import_writer.cpp src/instrument.cpp src/key.cpp src/latency_probe.cpp src/media_file.cpp src/pitch.cpp src/session.cpp src/slices.cpp src/sounds.cpp src/tempo.cpp src/timefx.cpp src/treat.cpp src/tune.cpp src/wav.cpp)
target_include_directories(million_core PUBLIC include)
target_include_directories(million_core SYSTEM PRIVATE ../../third_party/dr_libs ../../third_party)
target_compile_features(million_core PUBLIC cxx_std_17)
target_compile_options(million_core PRIVATE -Wall -Wextra)
set_target_properties(million_core PROPERTIES POSITION_INDEPENDENT_CODE ON)
find_package(Threads REQUIRED)
target_link_libraries(million_core PUBLIC Threads::Threads)

if(CMAKE_PROJECT_NAME STREQUAL "million_core")
  # cmake -DSANITIZE=address,undefined or -DSANITIZE=thread
  if(SANITIZE)
    target_compile_options(million_core PUBLIC -fsanitize=${SANITIZE} -fno-omit-frame-pointer -g)
    target_link_options(million_core PUBLIC -fsanitize=${SANITIZE})
  endif()
  add_executable(core_tests tests/core_tests.cpp)
  target_compile_definitions(core_tests PRIVATE MEDIA_DIR="${CMAKE_CURRENT_SOURCE_DIR}/tests/media")
  target_link_libraries(core_tests PRIVATE million_core)
  enable_testing()
  add_test(NAME core COMMAND core_tests)
endif()
