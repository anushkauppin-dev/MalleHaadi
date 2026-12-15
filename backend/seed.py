"""Reset a running backend to fresh demo seed data: python seed.py [base_url]  (seeds also load on every startup)."""
import sys

import httpx

base = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8010"
print(httpx.post(f"{base}/api/v1/demo/reset", timeout=30).json())
