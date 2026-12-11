"""Write down the words of a sung take with Whisper, on this computer.

Used by Hymn Studio's "Sing the words" when a hymn has no lyrics yet: the composer sings along with the
notes and Studio needs the words before it can place them. The model (faster-whisper) runs here; the take
is never sent anywhere. The only network use is the one-time download of the model files, which the
composer starts from the app.

Sung words are harder to hear than spoken ones, so the result is a draft the composer reads and fixes
before it goes under the notes.
"""

from __future__ import annotations

import os
from math import gcd
from pathlib import Path

import numpy as np

# Download size in bytes (for the progress bar) per model the app offers.
MODELS = {"base": 145_000_000, "small": 484_000_000, "medium": 1_530_000_000}
DEFAULT_MODEL = "small"


def model_path(model_dir: str | Path, size: str = DEFAULT_MODEL) -> Path:
    if size not in MODELS:
        raise ValueError(f"Unknown model: {size}")
    return Path(model_dir) / f"faster-whisper-{size}"


def model_ready(model_dir: str | Path, size: str = DEFAULT_MODEL) -> bool:
    d = model_path(model_dir, size)
    # (the vocabulary is a .txt in some model versions and a .json in others)
    return (d / "model.bin").exists() and (d / "config.json").exists() and (d / ".complete").exists()


def download(model_dir: str | Path, size: str = DEFAULT_MODEL) -> Path:
    """Fetch the model files into `model_dir` (once). Returns the model's folder."""
    # The plain file download: the newer chunked transport is refused on some networks.
    os.environ.setdefault("HF_HUB_DISABLE_XET", "1")
    from faster_whisper import download_model

    d = model_path(model_dir, size)
    d.mkdir(parents=True, exist_ok=True)
    download_model(size, output_dir=str(d))
    (d / ".complete").write_text("ok")
    return d


def prepare(pcm: np.ndarray, rate: int) -> np.ndarray:
    """Mono float32 at 16 kHz, evened out to a steady loudness (what Whisper expects)."""
    x = np.asarray(pcm, dtype=np.float32).reshape(-1)
    if rate != 16000 and len(x):
        from scipy.signal import resample_poly

        g = gcd(16000, int(rate))
        x = resample_poly(x, 16000 // g, int(rate) // g).astype(np.float32)
    peak = float(np.max(np.abs(x))) if len(x) else 0.0
    return x * (0.9 / peak) if peak > 1e-4 else x


def shape(segments) -> dict:
    """Whisper's segments → the lines and timed words the app uses."""
    lines, words = [], []
    for seg in segments:
        text = (seg.text or "").strip()
        if text:
            lines.append(text)
        for w in seg.words or []:
            token = (w.word or "").strip()
            if token:
                words.append({"text": token, "start": round(float(w.start), 3), "end": round(float(w.end), 3)})
    return {"text": "\n".join(lines), "lines": lines, "words": words}


def transcribe(pcm: np.ndarray, rate: int, model_dir: str | Path, language: str = "es", size: str = DEFAULT_MODEL,
               prompt: str | None = None) -> dict:
    """The words of a take. Raises FileNotFoundError when the model has not been downloaded."""
    if not model_ready(model_dir, size):
        raise FileNotFoundError("The Whisper model has not been downloaded")
    # Loading from the folder: nothing is looked up online.
    os.environ["HF_HUB_OFFLINE"] = "1"
    from faster_whisper import WhisperModel

    model = WhisperModel(str(model_path(model_dir, size)), device="cpu", compute_type="int8")
    segments, _info = model.transcribe(
        prepare(pcm, rate),
        language=language if language in ("es", "en") else None,
        word_timestamps=True,
        # Each line of a hymn stands alone, and a long held note is not the end of the singing.
        condition_on_previous_text=False,
        vad_filter=False,
        beam_size=5,
        initial_prompt=prompt or None,
    )
    return shape(segments)
