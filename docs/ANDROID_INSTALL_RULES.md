# Android developer verification

Checked on 23 December 2026 against Google's own pages. Check again before every public release.

## What Google says

| Question | Answer | Source |
| --- | --- | --- |
| When does it go worldwide? | The global rollout "will begin in January 2027", with seven app stores: Google Play, Galaxy Store, Honor, Oppo, Xiaomi, Transsion and Vivo | [Blog, 19 November 2026][blog] |
| Does it cover direct downloads? | Not at first. It expands "to cover all installation sources" over "several months" | [Blog][blog] |
| Is there a date for Nigeria, or for direct downloads? | None is given | [Blog][blog], [overview][home] |
| Which phones? | Certified Android phones on Android 8 or newer | [FAQ][faq] |
| Can unregistered apps still be installed? | Yes, through an "advanced flow". It is set up once, with a one-day wait, and can stay on for 7 days or for good | [FAQ][faq] |
| Does a USB install need it? | No. The wait does not apply to ADB, Android's developer install by cable | [FAQ][faq] |
| Is there a free account? | Yes. Up to 50 phones, no fee and no government ID. A Google payments profile with legal name and address is needed | [Limited accounts][limited] |
| What does the full account cost? | $25 | [FAQ][faq] |

## What this means for us

- **Today:** test builds install directly on your phone. Google's FAQ says direct installs are not covered yet.
- **During 2027:** at some point a new phone will need the one-day step, unless our app is registered.
- **Beta:** the free account covers up to 50 phones.
- **Public release:** $25, or users go through the advanced flow. No money is spent without the owner's approval.

Two things were wrong or loose in our earlier plan. The January date applies to seven stores first, not to direct downloads. The one-day wait happens once per phone, not once per app.

[blog]: https://developer.android.com/blog/posts/android-developer-verification-2027
[faq]: https://developer.android.com/developer-verification/guides/faq
[home]: https://developer.android.com/developer-verification
[limited]: https://developer.android.com/developer-verification/guides/limited-distribution
