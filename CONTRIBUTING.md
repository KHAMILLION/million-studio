# Contributing

Thank you for helping. Small, tested changes are the easiest to accept.

1. Start each new source file with the MPL notice used in the other files.
2. Add a test for engine or format changes. Sound claims need a measurement.
3. Never allocate memory, lock, or touch files in code the audio thread runs.
4. Do not add a dependency without asking first. It must be free, allow commercial use and pass `python3 tools/licence_audit.py`. Nothing that costs money, now or later, is accepted without the owner's approval.
5. Update `docs/STATUS.md`. "Implemented" is not "tested".
6. Sign off each commit with `git commit -s`. This confirms that you wrote the change or may share it under the MPL 2.0 ([Developer Certificate of Origin](https://developercertificate.org/)).
