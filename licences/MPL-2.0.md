# Handling the Mozilla Public License 2.0

The MPL works file by file. Changes to an MPL file must be shared under the MPL. Files that are only used beside it are not affected. This page is our working routine, not legal advice.

## 1. Our own code

| Duty | How we meet it | Checked by |
| --- | --- | --- |
| Every source file carries the MPL notice | Notice at the top of each file | `tools/licence_audit.py` |
| The licence text is included | `LICENSE` | Kept in the repository |
| People who get the app are told where its source is | Each release links to the exact version. The app shows its notices under "Open-source licences" | `.github/workflows/build.yml` |
| The source of every released app stays available | Releases are made only from public commits | `.github/workflows/build.yml` |
| The duties are checked again at each release | `docs/RELEASE_CHECKLIST.md` | Release checklist |
| Nobody loses the rights the MPL gives | We add no extra terms to our code | Review |

## 2. MPL code written by others

| Case | What to do |
| --- | --- |
| Used only while building | Nothing is passed on to users. It is listed in the report |
| Ships unchanged inside the app | Name it in the notices, with a link to its source |
| We change one of its files | Publish the changed file under the MPL, keep its notices, and record it in `native.json` |

At this version the only such package is `lightningcss`. It is a build tool, and none of it is inside the app. The audit report shows the current state.

## 3. Mixing with other licences

- MIT, BSD, ISC and Apache 2.0 code can sit beside ours. Their notices are included with the app.
- GPL, AGPL and LGPL code is refused by the audit. The one exception is LAME, approved by the owner and listed with its conditions in `policy.json`.
- Never paste code from another project into our files without recording where it came from.
