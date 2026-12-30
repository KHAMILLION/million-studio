# Licence audit report

Made by `tools/licence_audit.py`. Do not edit by hand.

**Result: no problems found**

| Part | Items | Status |
| --- | --- | --- |
| npm packages, direct and indirect | 461 | checked |
| of those, inside the app | 33 | checked |
| Our source files carrying the MPL notice | 112 | checked |
| Vendored native code | 5 | checked |
| Components inside ready-made Android binaries | 16 | versions and texts recorded by hand |
| Android libraries, direct and indirect |  | NOT CHECKED in this run |
| Binaries, fonts and sounds in the APK |  | NOT CHECKED in this run |
| Fonts bundled | 0 | checked |
| Sound libraries bundled | 0 | checked |
| Own icons, samples and test files | 10 | origin recorded |

Versions are fixed by `app/package-lock.json`, SHA-256 `f2f1016fa9c5564d58adfbfb0f45b19ed09634470994056366a92cf56ec7ca8d`. Every npm package with its exact version is in `licences/npm-packages.csv`.

## Exceptions to the licence policy

**LAME**, LGPL-2.0-or-later. By the owner on 2026-12-28, for MP3 export on Android.

- Stays a separate library (libmp3lame.so) that anyone can replace
- Its complete source, unchanged, is in third_party/lame, and the app's download page points to it
- The LGPL text and credit to LAME with a link are inside the app
- Needs a new decision before an iPhone version, because the App Store may not allow replacing a library

## npm licences

| Licence | Packages |
| --- | --- |
| MIT | 407 |
| ISC | 23 |
| BSD-2-Clause | 9 |
| BSD-3-Clause | 5 |
| Apache-2.0 | 5 |
| BlueOak-1.0.0 | 3 |
| MPL-2.0 | 3 |
| Unlicense | 2 |
| Python-2.0 | 1 |
| CC-BY-4.0 | 1 |
| 0BSD | 1 |
| CC0-1.0 | 1 |

## npm packages inside the app

| Package | Version | Licence |
| --- | --- | --- |
| @expo/cli | 58.1.27 | MIT |
| @expo/dom-webview | 58.0.2 | MIT |
| @expo/log-box | 58.0.16 | MIT |
| @react-native/asset-utils | 0.88.2 | MIT |
| @react-native/js-polyfills | 0.88.2 | MIT |
| @react-native/normalize-colors | 0.88.2 | MIT |
| @react-native/virtualized-lists | 0.88.2 | MIT |
| @ungap/structured-clone | 1.4.0 | ISC |
| base64-js | 1.5.1 | MIT |
| expo | 58.1.5 | MIT |
| expo-asset | 58.0.21 | MIT |
| expo-constants | 58.0.16 | MIT |
| expo-document-picker | 58.0.5 | MIT |
| expo-file-system | 58.0.18 | MIT |
| expo-font | 58.0.12 | MIT |
| expo-keep-awake | 58.0.4 | MIT |
| expo-modules-core | 58.2.4 | MIT |
| expo-sharing | 58.0.25 | MIT |
| expo-splash-screen | 58.0.16 | MIT |
| flow-enums-runtime | 0.0.6 | MIT |
| invariant | 2.2.4 | MIT |
| memoize-one | 5.2.1 | MIT |
| nullthrows | 1.1.1 | MIT |
| promise | 8.3.0 | MIT |
| react | 19.3.0 | MIT |
| react-native | 0.88.2 | MIT |
| react-native-safe-area-context | 5.11.1 | MIT |
| react-native-svg | 15.16.0 | MIT |
| regenerator-runtime | 0.13.11 | MIT |
| scheduler | 0.28.0 | MIT |
| stacktrace-parser | 0.1.11 | MIT |
| whatwg-fetch | 3.6.20 | MIT |
| whatwg-url-minimum | 0.2.0 | MIT |

## MPL-2.0 packages

- [lightningcss](https://www.npmjs.com/package/lightningcss) 1.33.0: build tool only, not inside the app
- [lightningcss-linux-x64-gnu](https://www.npmjs.com/package/lightningcss-linux-x64-gnu) 1.33.0: build tool only, not inside the app
- [lightningcss-linux-x64-musl](https://www.npmjs.com/package/lightningcss-linux-x64-musl) 1.33.0: build tool only, not inside the app

## Native code

| Component | Exact version | Licence | Where |
| --- | --- | --- | --- |
| [Oboe](https://github.com/google/oboe) | 1.11.2, commit `a36d098e379b` | Apache-2.0 | third_party/oboe |
| [dr_mp3 (dr_libs)](https://github.com/mackron/dr_libs) | 0.7.5, commit `dfbebc36e7a1` | MIT-0 | third_party/dr_libs |
| [LAME](https://github.com/lameproject/lame) | 3.100.1, commit `1f5cc9487284` | LGPL-2.0-or-later | third_party/lame |
| [Signalsmith Stretch](https://github.com/Signalsmith-Audio/signalsmith-stretch) | commit 88061fd, commit `88061fd4eda5` | MIT | third_party/signalsmith-stretch |
| [Signalsmith Linear](https://github.com/Signalsmith-Audio/linear) | commit 7bb1c8f, commit `7bb1c8f36794` | MIT | third_party/signalsmith-linear |
| [React Native, native part](https://github.com/facebook/react-native) | 0.88.2 | MIT | ready-made Android binaries |
| [Hermes](https://github.com/facebook/hermes) | 260318099.0.5 | MIT | ready-made Android binaries |
| [Yoga](https://github.com/facebook/yoga) | as shipped in React Native 0.88.2 | MIT | ready-made Android binaries |
| [Folly](https://github.com/facebook/folly) | 2024.11.18.00 | Apache-2.0 | ready-made Android binaries |
| [fbjni](https://github.com/facebookincubator/fbjni) | 0.7.0 | Apache-2.0 | ready-made Android binaries |
| [Boost](https://github.com/boostorg/boost) | 1.83.0 | BSL-1.0 | ready-made Android binaries |
| [double-conversion](https://github.com/google/double-conversion) | 1.1.6 | BSD-3-Clause | ready-made Android binaries |
| [fast_float](https://github.com/fastfloat/fast_float) | 8.0.0 | MIT | ready-made Android binaries |
| [fmt](https://github.com/fmtlib/fmt) | 12.1.0 | MIT | ready-made Android binaries |
| [glog](https://github.com/google/glog) | 0.3.5 | BSD-3-Clause | ready-made Android binaries |
| [LLVM libc++](https://github.com/llvm/llvm-project) | Android NDK 27.1.12297006 | Apache-2.0 WITH LLVM-exception | ready-made Android binaries |
| [Fresco](https://github.com/facebook/fresco) | 3.7.0 | MIT | ready-made Android binaries |
| [libjpeg-turbo](https://github.com/libjpeg-turbo/libjpeg-turbo) | as shipped in Fresco 3.7.0 | IJG | ready-made Android binaries |
| [OkHttp](https://github.com/square/okhttp) | 4.9.2 | Apache-2.0 | ready-made Android binaries |
| [zstd-kmp](https://github.com/square/zstd-kmp) | 0.4.0 | Apache-2.0 | ready-made Android binaries |
| [Zstandard](https://github.com/facebook/zstd) | 1.5.8, commit 1dbc2e09084e | BSD-3-Clause | ready-made Android binaries |

## Icons, samples and test files

| File | Kind | Licence | Origin |
| --- | --- | --- | --- |
| app/assets/test-beat.mp3 | sample | CC0-1.0 | Generated by tools/make-assets.py from arithmetic only |
| app/assets/test-voice.mp3 | sample | CC0-1.0 | Generated by tools/make-assets.py from arithmetic only |
| app/assets/test-beat-aac.m4a | sample | CC0-1.0 | Generated by tools/make-assets.py from arithmetic only |
| app/assets/test-video.mp4 | sample | CC0-1.0 | Generated by tools/make-assets.py from arithmetic only |
| native/million-core/tests/media/*.mp3 | test file, not in the app | CC0-1.0 | Generated by tools/make-assets.py from arithmetic only |
| app/assets/logo.svg | logo | Million Studio logo, not covered by the MPL | Supplied by the owner on 2026-12-28 (the file name says it was made with Google Gemini), then traced to curves and coloured |
| app/assets/splash-logo.png | logo, opening screen | Million Studio logo, not covered by the MPL | Supplied by the owner on 2026-12-28 (the file name says it was made with Google Gemini), then traced to curves and coloured |
| app/assets/icon.png | icon | Million Studio logo, not covered by the MPL | Supplied by the owner on 2026-12-28 (the file name says it was made with Google Gemini), then traced to curves and coloured |
| app/assets/icon-foreground.png | icon | Million Studio logo, not covered by the MPL | Supplied by the owner on 2026-12-28 (the file name says it was made with Google Gemini), then traced to curves and coloured |
| app/assets/units/*.webp | pictures of the Milli units and preset covers | MPL-2.0 | Our own designs, drawn by the scripts in art/ with Blender. Letters come from fonts under the SIL Open Font License and are only drawn into the pictures. No font is in the app |
