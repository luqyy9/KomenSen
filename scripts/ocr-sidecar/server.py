# Local replacement for the ppu-paddle-ocr Docker sidecar (docker-compose.yml).
# Same contract: POST /v1/ocr with raw image bytes + Bearer secret ->
# { status, data: { text, lines: [{text, confidence}], confidence } }.
# Windows CPU PaddlePaddle 3.x needs mkldnn off (pir attribute crash otherwise).
# Mobile det/rec models: ~4x faster than the medium defaults on CPU with
# near-identical receipt accuracy.
import os

os.environ.setdefault("FLAGS_use_mkldnn", "0")
os.environ.setdefault("OMP_NUM_THREADS", "4")

import time
import io

from fastapi import FastAPI, Request, HTTPException
from fastapi.responses import JSONResponse
from PIL import Image

from paddleocr import PaddleOCR

SECRET_KEY = os.environ.get("SECRET_KEY", "dev-ocr-secret")
MAX_UPLOAD_BYTES = int(os.environ.get("MAX_UPLOAD_BYTES", 10 * 1024 * 1024))
MIN_CONFIDENCE = float(os.environ.get("MIN_CONFIDENCE", "0.5"))
OCR_MODELS = os.environ.get("OCR_MODELS", "mobile")  # mobile | medium

app = FastAPI()
_ocr = None


def get_ocr():
    global _ocr
    if _ocr is None:
        if OCR_MODELS == "medium":
            det_name = rec_name = None  # paddlex defaults (PP-OCRv6_medium_*)
        else:
            det_name, rec_name = "PP-OCRv5_mobile_det", "PP-OCRv5_mobile_rec"
        _ocr = PaddleOCR(
            text_detection_model_name=det_name,
            text_recognition_model_name=rec_name,
            use_doc_orientation_classify=False,
            use_doc_unwarping=False,
            use_textline_orientation=False,
            enable_mkldnn=False,
        )
    return _ocr


@app.get("/healthz")
def healthz():
    return {"status": "ok", "model_loaded": _ocr is not None}


@app.post("/v1/ocr")
async def ocr(request: Request):
    auth = request.headers.get("authorization", "")
    if SECRET_KEY and auth != f"Bearer {SECRET_KEY}":
        raise HTTPException(status_code=401, detail="invalid secret")

    body = await request.body()
    if not body:
        raise HTTPException(status_code=400, detail="empty body")
    if len(body) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="image too large")

    try:
        Image.open(io.BytesIO(body)).verify()
    except Exception:
        raise HTTPException(status_code=415, detail="body is not a valid image")

    # PaddleOCR needs a file path or ndarray; feed it the decoded ndarray.
    import numpy as np

    image = np.array(Image.open(io.BytesIO(body)).convert("RGB"))
    t0 = time.time()
    result = get_ocr().predict(input=image)
    lines, confidences = [], []
    for r in result:
        d = r.json["res"]
        texts = d.get("rec_texts") or ([d["rec_text"]] if d.get("rec_text") else [])
        scores = d.get("rec_scores") or ([d["rec_score"]] if d.get("rec_score") is not None else [])
        lines.extend(texts)
        confidences.extend(scores)

    avg_conf = sum(confidences) / len(confidences) if confidences else 0.0
    if avg_conf < MIN_CONFIDENCE:
        # Low confidence: report the text anyway; the app decides readability.
        pass

    return JSONResponse(
        {
            "status": "ok",
            "data": {
                "text": "\n".join(lines),
                "lines": [{"text": t, "confidence": c} for t, c in zip(lines, confidences)],
                "confidence": round(avg_conf, 4),
                "elapsed_ms": int((time.time() - t0) * 1000),
            },
        }
    )
