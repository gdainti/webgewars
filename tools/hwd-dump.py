#!/usr/bin/env python3
"""Dump the messages of a Hedgewars demo (.hwd): a stream of <len byte><payload> records."""
import sys
data = open(sys.argv[1], 'rb').read()
limit = int(sys.argv[2]) if len(sys.argv) > 2 else 10**9
i = n = 0
while i < len(data) and n < limit:
    l = data[i]; msg = data[i+1:i+1+l]; i += 1 + l; n += 1
    print(n, repr(msg[:120]))
print('total bytes', len(data), 'parsed to', i, file=sys.stderr)
