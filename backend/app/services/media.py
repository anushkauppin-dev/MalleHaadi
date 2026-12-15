"""Image upload validation + content-addressed storage."""
import hashlib
from dataclasses import dataclass

from fastapi import HTTPException, UploadFile

from .. import config as C


@dataclass
class StoredImage:
    url: str
    data: bytes
    content_type: str
    sha256: str


async def store_upload(image: UploadFile) -> StoredImage:
    ctype = (image.content_type or "").lower()
    if ctype not in C.ALLOWED_IMAGE_TYPES:
        raise HTTPException(415, "Unsupported image type. Use JPEG, PNG or WebP.")
    data = await image.read(C.MAX_UPLOAD_BYTES + 1)
    if len(data) > C.MAX_UPLOAD_BYTES:
        raise HTTPException(413, "Image too large (max 8 MB).")
    if not data:
        raise HTTPException(400, "Empty image upload.")
    sigs = (data[:3] == b"\xff\xd8\xff", data[:8] == b"\x89PNG\r\n\x1a\n", data[:4] == b"RIFF" and data[8:12] == b"WEBP")
    if not any(sigs):
        raise HTTPException(415, "File content is not a valid JPEG, PNG or WebP image.")
    sha = hashlib.sha256(data).hexdigest()
    path = C.UPLOAD_DIR / (sha[:32] + C.ALLOWED_IMAGE_TYPES[ctype])
    if not path.exists():
        path.write_bytes(data)
    return StoredImage(f"/uploads/{path.name}", data, ctype, sha)


def load_stored(url: str | None) -> StoredImage | None:
    """Re-open an image this server stored (/uploads/<name>). Anything else (external URL, odd path) returns None."""
    if not url or not url.startswith("/uploads/"):
        return None
    name = url[len("/uploads/"):]
    if not name or "/" in name or "\\" in name or name.startswith("."):
        return None
    ext = "." + name.rsplit(".", 1)[-1].lower() if "." in name else ""
    ctype = next((k for k, v in C.ALLOWED_IMAGE_TYPES.items() if v == ext), None)
    path = C.UPLOAD_DIR / name
    if ctype is None or not path.is_file():
        return None
    data = path.read_bytes()
    return StoredImage(url, data, ctype, hashlib.sha256(data).hexdigest())
