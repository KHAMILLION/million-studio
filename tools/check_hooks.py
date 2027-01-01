#!/usr/bin/env python3
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
"""React asks for the same hooks every time a screen is drawn. One that comes
after an early return breaks the whole app the moment that return is not taken.
This looks for such places."""
import pathlib, re, sys
bad = []
for f in sorted((pathlib.Path(__file__).resolve().parent.parent / 'app' / 'src').rglob('*.tsx')):
    name, left = '', 0
    for i, line in enumerate(f.read_text().splitlines(), 1):
        if line[:1] not in (' ', '', '}'):
            m = re.match(r'(?:export )?(?:default )?(?:const \w+ = memo\()?function (\w+)', line) or re.match(r'(?:export )?const (\w+) = \(.*=> \{$', line)
            name, left = (m.group(1) if m else ''), 0
        if not name or not re.match(r'  \S', line):
            continue
        if left and re.search(r'(?<![\w.])use[A-Z]\w*\(', line):
            bad.append(f'{f.name}:{i} {name}: a hook after the way out in line {left}')
        if re.match(r'  if \(.*\) return\b', line) or re.match(r'  if \(.*\) \{.*return [^;]*; \}$', line):
            left = left or i
print('\n'.join(bad) if bad else 'Hooks: none comes after an early return')
sys.exit(1 if bad else 0)
