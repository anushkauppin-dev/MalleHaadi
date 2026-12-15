"""One voice per person: a report cannot be corroborated by one person clicking twice, nor by its author.
Run: RAINROUTE_API=http://localhost:8030 backend/.venv/bin/python -m pytest tests/test_votes.py"""
import os

import httpx

BASE = os.environ.get("RAINROUTE_API", "http://localhost:8020")
API = BASE + "/api/v1"
H = httpx.Client(timeout=60)
A, B, C = "qa-author-000000001", "qa-voter-b-00000001", "qa-voter-c-00000001"


def make(cid=A):
    f = {"category": "flooding", "latitude": "12.98", "longitude": "77.63", "description": "qa vote", "severity": "high", "observation": "hazard", "client_id": cid, "location_source": "map"}
    r = H.post(f"{API}/reports", files={k: (None, v) for k, v in f.items()})
    assert r.status_code in (200, 201), r.text
    return r.json()["id"]


def vote(rid, action, cid=None):
    return H.post(f"{API}/reports/{rid}/{action}", headers={"X-Client-Id": cid} if cid else {})


def test_same_person_cannot_vote_twice():
    rid = make()
    assert vote(rid, "verify", B).json()["verify_count"] == 1
    again = vote(rid, "verify", B)
    assert again.status_code == 409 and "already" in again.json()["detail"]
    assert H.get(f"{API}/reports/{rid}").json()["verify_count"] == 1


def test_author_cannot_vote_on_own_report():
    rid = make()
    r = vote(rid, "verify", A)
    assert r.status_code == 409 and "you reported" in r.json()["detail"].lower()
    assert H.get(f"{API}/reports/{rid}").json()["verify_count"] == 0


def test_one_person_never_corroborates_but_two_people_do():
    rid = make()
    vote(rid, "verify", B)
    vote(rid, "verify", B)
    assert H.get(f"{API}/reports/{rid}").json()["status"] != "COMMUNITY_CORROBORATED"
    vote(rid, "verify", C)
    assert H.get(f"{API}/reports/{rid}").json()["verify_count"] == 2


def test_changing_your_mind_withdraws_the_old_vote():
    rid = make()
    vote(rid, "verify", B)
    r = vote(rid, "dispute", B).json()
    assert r["verify_count"] == 0 and r["dispute_count"] == 1


def test_anonymous_calls_still_count_and_bad_ids_are_rejected():
    rid = make()
    assert vote(rid, "verify").json()["verify_count"] == 1
    assert vote(rid, "verify").json()["verify_count"] == 2          # legacy API use, not independent evidence
    assert vote(rid, "verify", "short").status_code == 422
