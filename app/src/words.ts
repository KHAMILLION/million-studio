// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

/** What went wrong, in the words we wrote for it. Android and Expo put the name
 *  of the function and of the Java class in front, which helps nobody. */
export function plainly(e: unknown): string {
  const whole = e instanceof Error ? e.message : String(e), last = whole.split('Caused by:').pop()!.trim();
  if (/SecurityException|Permission Denial|FileNotFoundException|EACCES|ENOENT/.test(last)) return 'This file cannot be opened. Save it on your phone, then try again.';
  if (/ENOSPC|No space left/i.test(last)) return 'There is no space left on your phone.';
  if (/Failed to instantiate extractor|UnrecognizedInputFormat/i.test(last)) return 'This file cannot be read';
  const text = last.replace(/^(?:[a-z][\w$]*\.)+[A-Z][\w$]*(?::\s*|$)/, '').replace(/^(?:Error|CodedException):\s*/, '').trim();
  return !text || /^Call to function/.test(text) ? 'Something went wrong. Try again.' : text;
}
