"""Built-in gazetteer of well-known Bengaluru areas (area-centre coordinates, approximate)."""
import re

BMSIT_FALLBACK = (13.1337434, 77.5681741)  # Nominatim result (Doddaballapur Road, Avalahalli)

# name, lat, lng, area
_RAW = [
    ("BMSIT", 13.1337434, 77.5681741, "Yelahanka"),
    ("Yelahanka", 13.10073, 77.59632, "Yelahanka"),
    ("Yeshwanthpur", 13.03006, 77.54047, "Yeshwanthpur"),
    ("Hebbal", 13.04022, 77.5888, "Hebbal"),
    ("Jakkur", 13.0770, 77.6080, "Jakkur"),
    ("Mathikere", 13.0330, 77.5630, "Mathikere"),
    ("Rajajinagar", 12.9910, 77.5550, "Rajajinagar"),
    ("Malleshwaram", 13.0030, 77.5710, "Malleshwaram"),
    ("Majestic", 12.9774, 77.5726, "Majestic"),
    ("MG Road", 12.9755264, 77.6067902, "MG Road"),
    ("Indiranagar", 12.9784, 77.6408, "Indiranagar"),
    ("Koramangala", 12.9352, 77.6245, "Koramangala"),
    ("HSR Layout", 12.9116, 77.6474, "HSR Layout"),
    ("BTM Layout", 12.9166, 77.6101, "BTM Layout"),
    ("Electronic City", 12.8452, 77.6602, "Electronic City"),
    ("Whitefield", 12.9698, 77.7500, "Whitefield"),
    ("Marathahalli", 12.9569, 77.7011, "Marathahalli"),
    ("Bellandur", 12.9260, 77.6762, "Bellandur"),
    ("Sarjapur Road", 12.9100, 77.6870, "Sarjapur Road"),
    ("Banashankari", 12.9255, 77.5468, "Banashankari"),
    ("Jayanagar", 12.9250, 77.5938, "Jayanagar"),
    ("Vijayanagar", 12.9719, 77.5300, "Vijayanagar"),
    ("Peenya", 13.0285, 77.5197, "Peenya"),
    ("Kengeri", 12.9177, 77.4833, "Kengeri"),
    ("KR Puram", 13.0070, 77.6960, "KR Puram"),
    ("Silk Board", 12.9159792, 77.623947, "Silk Board"),
    ("Varthur", 12.9406, 77.7470, "Varthur"),
]

FULL_NAMES = {"BMSIT": "BMS Institute of Technology and Management, Yelahanka"}

# ids of the ~14 weather sampling locations
WEATHER_LOCATION_NAMES = ["BMSIT", "Hebbal", "Yeshwanthpur", "Rajajinagar", "Majestic", "MG Road", "Indiranagar",
                          "Koramangala", "HSR Layout", "Silk Board", "Bellandur", "Whitefield", "Electronic City",
                          "Kengeri"]


def slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", s.lower()).strip("_")


PLACES = [{"id": slug(n), "name": n, "display_name": FULL_NAMES.get(n, f"{n}, Bengaluru"), "latitude": la,
           "longitude": lo, "area": a, "is_approximate": n != "BMSIT"} for n, la, lo, a in _RAW]
BY_ID = {p["id"]: p for p in PLACES}
# area-only list for nearest-area lookups (BMSIT is a landmark, not an area)
AREAS = [(p["name"], p["latitude"], p["longitude"]) for p in PLACES if p["id"] != "bmsit"]
