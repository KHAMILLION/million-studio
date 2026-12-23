# Project requirements

Set by the project owner on 23 December 2026. A change that breaks one of these is not accepted, whatever else it improves.

| # | Requirement | How it is kept |
| --- | --- | --- |
| 1 | The Android verification rollout is described as happening during 2027. Nigeria's date is not confirmed. Limited Distribution allows up to 50 authorised devices | [ANDROID_INSTALL_RULES.md](ANDROID_INSTALL_RULES.md) |
| 2 | The 24-hour wait belongs to switching on the advanced flow. ADB installs are not subject to it. A cable without ADB changes nothing | [ANDROID_INSTALL_RULES.md](ANDROID_INSTALL_RULES.md) |
| 3 | Google Play's $25 registration and the Android Developer Console's $25 Full Distribution account are separate things, and nobody needs both | [ANDROID_INSTALL_RULES.md](ANDROID_INSTALL_RULES.md) |
| 4 | No promise that a licence fee can never arise. Exact versions, native code, indirect packages, binaries, fonts, icons and samples are audited, and audited again before every release | `tools/licence_audit.py`, [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md) |
| 5 | Real-time audio stays in the C++ engine. JavaScript shows the screen and sends commands | `tools/check_rules.py`, the frozen-screen test |
| 6 | MP3 and M4A are their own pipeline, separate from Oboe, and are tested by content | [ARCHITECTURE.md](ARCHITECTURE.md), engine tests, self test |
| 7 | First import, record, play together, save, reopen and export WAV on the owner's phone. Nothing beyond that starts before it works | [STATUS.md](STATUS.md) |
| 8 | No paid dependency, subscription, cloud service, hardware or commercial licence without the owner's explicit approval | `tools/check_rules.py`, `licences/policy.json`, review |

Also standing: the first release works offline and has no accounts; the project format is documented and names no engine; effects are real sound processing; affordable phones come first; builds are repeatable.

Pitch correction on vocals is part of the first release. It must be real sound processing, tested by measuring the pitch before and after.

A working recorder matters more than a large codebase or an impressive screen.
