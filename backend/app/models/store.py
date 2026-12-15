"""In-memory state."""
import itertools
from collections import OrderedDict
from datetime import datetime, timezone

from ..schemas import Report

reports: dict[str, Report] = {}
hash_index: dict[str, str] = {}           # image sha256 -> first report id
hash_analysis: dict = {}                  # image sha256 -> ImageAnalysis (avoid re-analysing identical images)
journeys: "OrderedDict[str, dict]" = OrderedDict()   # journey_id -> {request, routes, response, fingerprint}
_counter = itertools.count(1)
server_start = datetime.now(timezone.utc)


def next_report_id() -> str:
    return f"rep_{next(_counter):03d}"


def skip_ids(existing) -> None:
    global _counter
    used = [int(i[4:]) for i in existing if i.startswith("rep_") and i[4:].isdigit()]
    _counter = itertools.count(max(used, default=0) + 1)
