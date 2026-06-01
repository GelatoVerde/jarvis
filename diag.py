#!/usr/bin/env python3
"""Quick diagnostic — run with: ./venv/bin/python diag.py"""
import sys

results = []

def check(name, fn):
    try:
        fn()
        results.append(f"✓ {name}")
    except Exception as e:
        results.append(f"✗ {name}: {e}")

check("python version", lambda: results.append(f"  python {sys.version}"))
check("pydantic", lambda: __import__("pydantic"))
check("fastapi", lambda: __import__("fastapi"))
check("openai", lambda: __import__("openai"))
check("faster_whisper", lambda: __import__("faster_whisper"))
check("elevenlabs", lambda: __import__("elevenlabs"))
check("config.py", lambda: __import__("config"))
check("db.py", lambda: __import__("db"))

# Try importing server without loading whisper model
try:
    import config
    import db
    db.init_db()
    results.append("✓ db.init_db()")
except Exception as e:
    results.append(f"✗ db init: {e}")

# Write results to a file since stdout might not be captured
with open("/Users/dev/Jarvis/diag_results.txt", "w") as f:
    f.write("\n".join(results) + "\n")

print("\n".join(results))
