import base64
import json
import logging
import re

from .. import config
from ..schemas import DISCLAIMER, LIMITATIONS, ImageAnalysis

log = logging.getLogger("rainroute.vision")

PROMPT = (
    "You analyse a street-level photo for a pedestrian rain-route app. Identify any visible hazard "
    "(waterlogging, flooding, fallen tree, damaged footpath, blocked pedestrian path, open manhole, underpass obstruction). IMPORTANT: you cannot "
    "determine water depth, authenticity or location, and must never state or imply that a path is safe. Reply with "
    "ONLY a JSON object with keys: hazard_detected (bool), category (one of waterlogging, flooding, fallen_tree, "
    "damaged_footpath, blocked_pedestrian_path, open_manhole, underpass_obstruction, other), severity (low, medium, high; based only on visible "
    "extent), confidence (0-1 self-reported), description (1-2 sentences of what is visible), visible_evidence "
    "(array of short strings, each a concrete thing visible in the image), recommended_action (cautious advice; "
    "never declare safe), water_accumulation_visible (true/false, or null if you cannot tell), path_obstructed (true/false, "
    "or null if you cannot tell), inconclusive (true if the photo is too dark, blurred, cropped or ambiguous to judge). "
    "Use hazard_detected=false when no hazard is visible; do not guess."
)
CATS = {"waterlogging", "flooding", "fallen_tree", "damaged_footpath", "blocked_pedestrian_path", "open_manhole",
        "underpass_obstruction", "other"}
SEVS = {"low", "medium", "high"}


def provider_name() -> str:
    return "anthropic" if config.ANTHROPIC_API_KEY else "demo-fallback"


def demo_fallback(reason: str | None = None) -> ImageAnalysis:
    desc = ("DEMO FALLBACK (not a real analysis): the image was not examined. Generic placeholder suggesting possible "
            "standing water on the path.")
    if reason:
        desc += f" ({reason})"
    return ImageAnalysis(hazard_detected=True, category="waterlogging", severity="medium", confidence=0.5,
                         description=desc,
                         recommended_action="Treat the area with caution, avoid it if unsure, and confirm the category/severity yourself before submitting.",
                         provider="demo-fallback", is_fallback=True, disclaimer=DISCLAIMER,
                         visible_evidence=["Nothing was extracted from the image (demo fallback)."],
                         limitations=list(LIMITATIONS))


def _clean(d: dict, model: str) -> ImageAnalysis:
    if d.get("category") == "road_obstruction":
        d["category"] = "blocked_pedestrian_path"
    cat = d.get("category") if d.get("category") in CATS else "other"
    sev = d.get("severity") if d.get("severity") in SEVS else "medium"
    try:
        conf = max(0.0, min(1.0, float(d.get("confidence", 0.5))))
    except (TypeError, ValueError):
        conf = 0.5
    action = str(d.get("recommended_action") or "Use caution and your own judgement.")
    if re.search(r"\b(is|are)\s+safe\b|safe to (walk|cross|pass)", action, re.I):
        action = "Use caution; photo analysis cannot confirm safety. Verify conditions yourself."
    def _tri(v):
        return v if isinstance(v, bool) else None
    ve = [str(x)[:200] for x in (d.get("visible_evidence") or []) if x][:8] if isinstance(d.get("visible_evidence"), list) else []
    return ImageAnalysis(hazard_detected=bool(d.get("hazard_detected", True)), category=cat, severity=sev,
                         confidence=conf, description=str(d.get("description") or "")[:1000],
                         recommended_action=action[:500], provider=f"anthropic:{model}", is_fallback=False,
                         disclaimer=DISCLAIMER, visible_evidence=ve, limitations=list(LIMITATIONS),
                         water_accumulation_visible=_tri(d.get("water_accumulation_visible")),
                         path_obstructed=_tri(d.get("path_obstructed")), inconclusive=bool(d.get("inconclusive") is True))


async def analyze_image(data: bytes, media_type: str) -> ImageAnalysis:
    if not config.ANTHROPIC_API_KEY:
        return demo_fallback("ANTHROPIC_API_KEY not set")
    try:
        from anthropic import AsyncAnthropic
        client = AsyncAnthropic(api_key=config.ANTHROPIC_API_KEY, timeout=30.0)
        msg = await client.messages.create(
            model=config.VISION_MODEL, max_tokens=500,
            messages=[{"role": "user", "content": [
                {"type": "image", "source": {"type": "base64", "media_type": media_type,
                                             "data": base64.b64encode(data).decode()}},
                {"type": "text", "text": PROMPT}]}])
        text = "".join(b.text for b in msg.content if getattr(b, "type", "") == "text")
        m = re.search(r"\{.*\}", text, re.S)
        return _clean(json.loads(m.group(0)), config.VISION_MODEL)
    except Exception as e:  # noqa
        log.warning("Vision call failed: %s", e)
        return demo_fallback(f"vision API error: {type(e).__name__}")
