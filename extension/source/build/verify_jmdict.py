# Compares a freshly built extension/jmdict.json with the shipped one as data (parsed JSON).
# The two files can differ byte-for-byte only in the order of keys in the "i" lookup table,
# because Python's string hashing (set iteration order) is randomized per run.
import json, sys
a = json.load(open(sys.argv[1], encoding='utf8')); b = json.load(open(sys.argv[2], encoding='utf8'))
print('identical data' if a == b else 'DIFFERENT'); sys.exit(0 if a == b else 1)
