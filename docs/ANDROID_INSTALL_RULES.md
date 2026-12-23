# Installing the app, and Google's developer verification

Checked on 23 December 2026 against Google's own pages. Check again before every release.

## The rules

| Question | Answer | Source |
| --- | --- | --- |
| When does verification go worldwide? | During 2027, in stages. It starts with a group of app stores and later covers all installation sources | [Overview][home], [blog][blog] |
| When does it reach Nigeria? | Not confirmed. Google gives no date for Nigeria | [Overview][home] |
| Are direct downloads covered today? | Not yet, according to the FAQ | [FAQ][faq] |
| Which phones? | Certified phones on Android 8 or newer | [FAQ][faq] |

## Ways to install

| Way | Who it is for | Waiting time | Cost |
| --- | --- | --- | --- |
| Open the APK on the phone | Anyone, until the rule reaches direct downloads on that phone | None | Free |
| Limited Distribution | Up to 50 authorised devices. Meant for small-scale, non-commercial sharing by students and hobbyists | None. Each person accepts an invitation | Free. No government ID, but a Google payments profile |
| Advanced flow | Someone who wants unregistered apps | 24 hours, once, while switching the flow on | Free |
| ADB | Developers and testers with a computer | None. ADB installs are not subject to the wait | Free |
| Registered app | Everyone | None | See below |

### About ADB

ADB is Google's command-line tool for developers. It needs a computer, USB debugging switched on in the phone's developer options, and a command such as:

```sh
adb install million-studio-test.apk
```

**A USB cable alone does not avoid the wait.** Copying the APK over a cable and opening it on the phone is an ordinary install. ADB also cannot shorten the wait of the advanced flow. It is simply a separate way in.

## The two $25 fees

These are different accounts. **We would need one of them, never both.**

| | Google Play Console | Android Developer Console, Full Distribution |
| --- | --- | --- |
| Fee | $25 registration | $25 |
| For | Apps on Google Play. It can also manage apps given out elsewhere | Apps given out only outside Google Play |
| Choose it if | Million Studio should be on Google Play | Million Studio will never be on Google Play |

Google says a developer with a Play Console account can use it as the single place for verification, including for apps distributed outside Play ([FAQ][faq], [guide][guides]). If Google Play is ever the goal, the Play Console is the one to pay for.

Neither will be paid for without the owner's approval.

[blog]: https://developer.android.com/blog/posts/android-developer-verification-2027
[faq]: https://developer.android.com/developer-verification/guides/faq
[guides]: https://developer.android.com/developer-verification/guides
[home]: https://developer.android.com/developer-verification
