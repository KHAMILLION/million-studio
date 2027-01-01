# Million Studio

An open-source, offline music studio for Android phones. An iPhone version is planned.

**This is a test build, not the finished app.** You can import a beat, record takes over it, play drums and instruments, arrange, mix, add effects, correct the pitch, write lyrics, master and export. Very little has been confirmed on a real phone so far. See [docs/STATUS.md](docs/STATUS.md) for what is implemented, what is tested, and what is only planned.

- Works without internet and without an account. No subscription, no adverts.
- Whoever wants to can sign in with Google. The songs are then also kept in that person's own Google Drive, in a folder "Million Studio". The app can only see files it made itself, and talks to nothing else on the internet. We have no server and see nothing.
- Built with free, open-source parts. Based on the audited versions, we know of no licence fee for building or releasing it. Versions and terms can change, so the audit is repeated before every release. See [licences/REPORT.md](licences/REPORT.md).
- Needs Android 8.1 or newer.

## Install it on your phone

1. Open this repository's **Releases** page on your phone.
2. Download the `.apk` file from the newest test build.
3. Open it. Android asks once whether your browser may install apps. Allow it.
4. Open **Million Studio** and allow the microphone when asked.

Google's rules for apps installed this way are changing during 2027. No date is confirmed for Nigeria. See [docs/ANDROID_INSTALL_RULES.md](docs/ANDROID_INSTALL_RULES.md).

## Test it

1. Unplug earphones, turn the volume up, then **Settings**, **Delay fix**.
2. **Settings**, **Test the engine**. Wait about a minute, then **Share results**.
3. Try the real thing: import a beat, plug in wired earphones, record, listen, export.

## Folders

| Folder | What it holds |
| --- | --- |
| `native/million-core` | The audio engine in C++. Runs on any system, and has its own tests |
| `native/device-android` | Sound input and output on Android, through Oboe |
| `native/mp3-lame` | MP3 export, with LAME as a separate library |
| `app` | The React Native app and its Android module |
| `docs` | [Requirements](docs/REQUIREMENTS.md), architecture, project format, status, release checklist |
| `licences` | Rules, audit report and notices |
| `third_party` | Oboe, dr_mp3, LAME and Signalsmith Stretch, unchanged |
| `tools` | Audit, checks and asset generation |

## Build it yourself

Every push builds the app on GitHub for free. To run the engine tests on a computer:

```sh
cmake -S native/million-core -B build/core -DCMAKE_BUILD_TYPE=Release
cmake --build build/core && build/core/core_tests
```

To build the Android app you need Node 22.24, Java 17 and the Android SDK:

```sh
cd app && npm ci && npm run prebuild
cd android && ./gradlew :app:assembleRelease
```

## Licence

Our code is under the [Mozilla Public License 2.0](LICENSE). The Million Studio name and logo are not covered by it.

MP3 export uses [LAME](https://lame.sourceforge.io) under the LGPL. It is a separate library, `libmp3lame.so`, which you may replace with your own build. Its unchanged source is in `third_party/lame`.

## Privacy

Songs stay on the phone, or go to the user's own Google Drive if they sign in. See [PRIVACY.md](PRIVACY.md).
