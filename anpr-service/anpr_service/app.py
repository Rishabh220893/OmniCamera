"""HTTP API: POST a JPEG/PNG, get back the license plates in it."""
import base64
import hmac
import logging
import os
import time
from contextlib import asynccontextmanager
from typing import Callable

import cv2
import numpy as np
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from starlette.concurrency import run_in_threadpool

from .engine import PlateEngine, build_default_engine

log = logging.getLogger("anpr")
MAX_IMAGE_BYTES = int(os.environ.get("ANPR_MAX_IMAGE_BYTES", str(12 * 1024 * 1024)))


CROP_MAX_WIDTH = 240   # px; enough to see the plate as read, small enough to store with a log entry (~4-8 KB)


def plate_crop_b64(frame: np.ndarray, bbox: tuple[int, int, int, int]) -> str | None:
    """The plate (with a little margin) as a small JPEG, base64. None if the box is empty."""
    h, w = frame.shape[:2]
    x1, y1, x2, y2 = bbox
    mx, my = max(2, int((x2 - x1) * 0.06)), max(2, int((y2 - y1) * 0.15))
    x1, y1, x2, y2 = max(0, x1 - mx), max(0, y1 - my), min(w, x2 + mx), min(h, y2 + my)
    if x2 - x1 < 2 or y2 - y1 < 2:
        return None
    crop = frame[y1:y2, x1:x2]
    if crop.shape[1] > CROP_MAX_WIDTH:
        k = CROP_MAX_WIDTH / crop.shape[1]
        crop = cv2.resize(crop, (CROP_MAX_WIDTH, max(1, int(crop.shape[0] * k))), interpolation=cv2.INTER_AREA)
    ok, buf = cv2.imencode(".jpg", crop, [cv2.IMWRITE_JPEG_QUALITY, 80])
    return base64.b64encode(buf.tobytes()).decode("ascii") if ok else None


def create_app(engine_factory: Callable[[], PlateEngine] = build_default_engine, api_key: str | None = None) -> FastAPI:
    key = api_key if api_key is not None else os.environ.get("ANPR_API_KEY") or None

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if not key:
            log.warning("ANPR_API_KEY is not set: /v1/anpr accepts requests from anyone who can reach this "
                        "service. Fine on localhost; set a key before exposing it to the internet.")
        app.state.engine = engine_factory()  # loads models once, at startup
        yield

    app = FastAPI(title="OmniSee ANPR service", lifespan=lifespan)

    def require_key(x_anpr_key: str | None = Header(default=None)):
        if key and not (x_anpr_key and hmac.compare_digest(x_anpr_key, key)):
            raise HTTPException(status_code=401, detail="Missing or invalid X-ANPR-Key header")

    @app.get("/healthz")
    def healthz():
        engine: PlateEngine = app.state.engine
        return {"status": "ok", "device": engine.device, "auth_required": bool(key), **engine.description}

    # Inference runs in a worker thread so concurrent requests overlap on the
    # ONNX sessions instead of blocking the event loop.
    @app.post("/v1/anpr", dependencies=[Depends(require_key)])
    async def anpr(request: Request, crops: int = 0):
        body = await request.body()
        if not body:
            raise HTTPException(status_code=400, detail="Request body must be a JPEG or PNG image")
        if len(body) > MAX_IMAGE_BYTES:
            raise HTTPException(status_code=413, detail=f"Image larger than {MAX_IMAGE_BYTES} bytes")
        frame = cv2.imdecode(np.frombuffer(body, dtype=np.uint8), cv2.IMREAD_COLOR)
        if frame is None:
            raise HTTPException(status_code=400, detail="Could not decode image")

        engine: PlateEngine = app.state.engine
        started = time.perf_counter()
        reads = await run_in_threadpool(engine.read, frame)
        elapsed_ms = round((time.perf_counter() - started) * 1000, 1)
        return {
            "plates": [
                {
                    "text": r.text, "raw_text": r.raw_text, "confidence": round(r.confidence, 4),
                    "min_char_confidence": round(r.min_char_confidence, 4),
                    "detection_confidence": round(r.detection_confidence, 4),
                    "bbox": list(r.bbox), "region": r.region,
                    "format_valid": r.format_valid, "corrected": r.corrected,
                    # How many pixels the plate really occupied in the image we were given: this, not the
                    # camera's nominal resolution, decides whether a plate can be read.
                    "width_px": int(r.bbox[2] - r.bbox[0]), "height_px": int(r.bbox[3] - r.bbox[1]),
                    **({"crop": plate_crop_b64(frame, r.bbox)} if crops else {}),
                }
                for r in reads
            ],
            "image": {"width": int(frame.shape[1]), "height": int(frame.shape[0])},
            "elapsed_ms": elapsed_ms,
            "device": engine.device,
        }

    return app
