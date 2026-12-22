"""Parses Unicode's confusables.txt (untrusted) into a plain ASCII list for the generator.

Output: '# version <text>' and '# date <text>' lines (letters, digits, dots, dashes, colons, commas, spaces only),
then one line per single-code-point source: '<SRC> <PROTO> [<PROTO>...]', all hex code points.
"""
import re
import sys

HEX = re.compile(r'^[0-9A-F]{4,6}$')
SAFE = re.compile(r'^[A-Za-z0-9 .:,\-]{1,80}$')

src_path, out_path = sys.argv[1], sys.argv[2]
version = date = None
rows = []
with open(src_path, encoding='utf-8', errors='strict') as f:
    for raw in f:
        if raw.startswith('# Version:') and version is None:
            version = raw[len('# Version:'):].strip()
        if raw.startswith('# Date:') and date is None:
            date = raw[len('# Date:'):].strip()
        line = raw.split('#', 1)[0].strip()
        if not line:
            continue
        parts = [p.strip() for p in line.split(';')]
        if len(parts) < 3:
            raise SystemExit('bad line: %r' % raw[:80])
        src = parts[0].split()
        proto = parts[1].split()
        if not all(HEX.match(x) for x in src + proto) or not proto:
            raise SystemExit('bad code point: %r' % raw[:80])
        if any(int(x, 16) > 0x10FFFF for x in src + proto):
            raise SystemExit('out of range: %r' % raw[:80])
        if len(src) == 1:
            rows.append((src[0], proto))
if not (version and date and SAFE.match(version) and SAFE.match(date)):
    raise SystemExit('missing or odd version/date line')
with open(out_path, 'w', encoding='ascii') as out:
    out.write('# version %s\n# date %s\n' % (version, date))
    for src, proto in rows:
        out.write('%s %s\n' % (src, ' '.join(proto)))
print(len(rows), 'single sources;', version, ';', date)
