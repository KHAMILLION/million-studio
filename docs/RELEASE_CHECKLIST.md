# Before every release

A release is any build given to someone other than the people developing it.

## Licences

- [ ] Run `python3 tools/licence_audit.py --gradle build/artifacts.json --apk <the exact APK> --write`. It must report no problems
- [ ] Every part of the report says "checked". "NOT CHECKED" is not good enough for a release
- [ ] If React Native, Expo, Oboe or dr_mp3 changed, `licences/native.json` was checked again by hand, with new licence texts
- [ ] New icons, fonts, samples or sounds have a recorded origin and licence
- [ ] The app's "Open-source licences" page shows this version's notices
- [ ] The MPL duties in [licences/MPL-2.0.md](../licences/MPL-2.0.md) are met, and the release links to its exact source code
- [ ] Any dependency that changed its licence since the last release was looked at by a person

## Android

- [ ] Google's current rules were read again, and [ANDROID_INSTALL_RULES.md](ANDROID_INSTALL_RULES.md) has today's date
- [ ] The app uses the internet only for the user's own Google Drive, and only after signing in (`python3 tools/check_rules.py`)
- [ ] From the beta onwards, the app is signed with the owner's private key, which is backed up in two places and never put in the repository

## Truth

- [ ] [STATUS.md](STATUS.md) matches what was really tested, and on which phone
- [ ] Nothing that costs money was added without the owner's written approval
