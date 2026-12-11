"""Writing down a sung take's words with Whisper on this computer (the model itself is not needed for these)."""

import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest

from hymn_processor import sing_transcribe as st

ROOT = Path(__file__).resolve().parent.parent


def test_prepare_resamples_to_16k_and_evens_the_loudness():
    t = np.arange(48000) / 48000
    x = (0.1 * np.sin(2 * np.pi * 220 * t)).astype(np.float32)
    y = st.prepare(x, 48000)
    assert y.dtype == np.float32 and len(y) == 16000
    assert abs(float(np.max(np.abs(y))) - 0.9) < 0.02
    # silence stays silence (nothing to bring up)
    assert float(np.max(np.abs(st.prepare(np.zeros(4800, dtype=np.float32), 48000)))) == 0.0


def test_shape_keeps_lines_and_timed_words():
    seg = SimpleNamespace(text=" Cantad al Señor ", words=[SimpleNamespace(word=" Cantad", start=0.5, end=1.0), SimpleNamespace(word=" al", start=1.0, end=1.2)])
    empty = SimpleNamespace(text="  ", words=None)
    got = st.shape([seg, empty])
    assert got["text"] == "Cantad al Señor" and got["lines"] == ["Cantad al Señor"]
    assert got["words"] == [{"text": "Cantad", "start": 0.5, "end": 1.0}, {"text": "al", "start": 1.0, "end": 1.2}]


def test_a_half_downloaded_model_is_not_ready(tmp_path):
    assert not st.model_ready(tmp_path)
    d = st.model_path(tmp_path)
    d.mkdir(parents=True)
    (d / "model.bin").write_bytes(b"x")
    (d / "config.json").write_text("{}")
    assert not st.model_ready(tmp_path)
    (d / ".complete").write_text("ok")
    assert st.model_ready(tmp_path)
    with pytest.raises(ValueError):
        st.model_path(tmp_path, "huge")


def test_cli_says_so_when_the_model_is_missing(tmp_path):
    run = lambda *a, data=b"": subprocess.run([sys.executable, "-m", "hymn_processor.cli", "transcribe", "--model-dir", str(tmp_path), *a],
                                              cwd=ROOT, input=data, capture_output=True)
    assert b'"ready": false' in run("--check").stdout
    r = run(data=np.zeros(1600, dtype="<f4").tobytes())
    assert r.returncode == 3 and b"not been downloaded" in r.stderr
