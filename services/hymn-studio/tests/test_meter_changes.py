"""Meter changes inside one hymn: a measure's own time_signature applies from it until the next change."""

import json
import re

from hymn_processor.deck_batch import (
    apply_edits,
    build_piano_score,
    fit_verse,
    join_split_measures,
    measure_meters,
    measure_warnings,
    set_time_signature,
)
from hymn_processor.practice import build_practice

V = ("soprano", "alto", "tenor", "bass")


def n(pitch, dur=1.0, **kw):
    return {"pitch": pitch, "dur": dur, **kw}


def m(*durs, **kw):
    """A measure whose four voices sing notes of these lengths (soprano gets syllables)."""
    out = {v: [n("C4" if v != "bass" else "C3", d) for d in durs] for v in V}
    for i, x in enumerate(out["soprano"]):
        x["syllable"] = f"s{i}"
        x["syllabic"] = "single"
    out.update(kw)
    return out


def sobre_todo():
    """4/4 with one 2/4 bar ("pre-di-ca-"), then 4/4 again ("mos.")."""
    return [{
        "key_fifths": -1, "time_signature": "4/4", "tempo_bpm": 80,
        "measures": [m(4), m(2, 2), m(1, 1, time_signature="2/4"), m(4, time_signature="4/4"), m(4)],
    }]


def test_meters_carry_forward_until_the_next_change():
    ms = [m(4), m(1, 1, time_signature="2/4"), m(2), m(3, time_signature=" 3/4 "), m(3), m(4, time_signature="bad")]
    assert measure_meters(ms, "4/4") == ["4/4", "2/4", "2/4", "3/4", "3/4", "3/4"]


def test_old_files_without_changes_read_as_before():
    ms = [m(2), m(2), m(4)]  # a 4/4 bar split over a line break
    assert len(join_split_measures(ms, 4.0)) == 2
    assert measure_meters(ms, "4/4") == ["4/4"] * 3


def test_a_two_four_bar_passes_the_check_and_is_not_joined():
    pages = sobre_todo()
    joined = join_split_measures([x for p in pages for x in p["measures"]], 4.0)
    assert len(joined) == 5  # the 2-beat bar stays a measure of its own
    assert measure_warnings(pages) == []
    # Without the change it would be flagged.
    pages[0]["measures"][2].pop("time_signature")
    pages[0]["measures"][3].pop("time_signature")
    assert any("Measure 3" in w and "expected 4" in w for w in measure_warnings(pages))


def test_wrong_length_in_a_changed_bar_is_flagged_by_its_own_meter():
    pages = sobre_todo()
    pages[0]["measures"][2] = m(1, 1, 1, time_signature="2/4")
    w = measure_warnings(pages)
    assert w and all("Measure 3" in x and "expected 2" in x for x in w)


def test_split_bar_in_a_changed_meter_is_joined_by_that_meter():
    # 6/8 hymn, a 9/8 bar (4.5 beats) cut by a line break into 3 + 1.5, then 6/8 again.
    ms = [m(3), m(1.5, 1.5, time_signature="9/8"), m(1.5), m(3, time_signature="6/8"), m(1.5), m(1.5)]
    joined = join_split_measures(ms, 3.0)
    assert [sum(x["dur"] for x in j["soprano"]) for j in joined] == [3, 4.5, 3, 3]
    assert measure_meters(joined, "6/8") == ["6/8", "9/8", "6/8", "6/8"]
    assert measure_warnings([{"time_signature": "6/8", "measures": ms}]) == []


def test_a_piece_that_changes_the_meter_starts_a_new_measure():
    # 2 + 2 would make a 4/4 bar, but the second piece starts 2/4.
    ms = [m(4), m(2), m(2, time_signature="2/4")]
    assert len(join_split_measures(ms, 4.0)) == 3


def test_musicxml_has_a_time_signature_at_each_change(tmp_path):
    score = build_piano_score("Sobre todo", [], sobre_todo(), [])
    path = tmp_path / "s.musicxml"
    score.write("musicxml", fp=str(path))
    xml = path.read_text()
    rh = xml.split("<part id=")[1]
    found = []
    for num, body in re.findall(r'<measure[^>]*number="(\d+)"[^>]*>(.*?)</measure>', rh, re.S):
        t = re.search(r"<time>\s*<beats>(\d+)</beats>\s*<beat-type>(\d+)</beat-type>", body)
        if t:
            found.append((int(num), f"{t.group(1)}/{t.group(2)}"))
    assert found == [(1, "4/4"), (3, "2/4"), (4, "4/4")]


def test_practice_json_carries_the_changes():
    p = build_practice(sobre_todo(), bpm=80)
    assert p["time"] == {"beats": 4, "beatType": 4}  # old readers still get the hymn's meter
    assert p["timeChanges"] == [{"m": 3, "beats": 2, "beatType": 4}, {"m": 4, "beats": 4, "beatType": 4}]
    ms = {x["n"]: x for x in p["measures"]}
    assert "time" not in ms[1] and "time" not in ms[2] and "time" not in ms[5]
    assert ms[3]["time"] == {"beats": 2, "beatType": 4} and ms[4]["time"] == {"beats": 4, "beatType": 4}
    assert [x["start"] for x in p["measures"]] == [0, 4, 8, 10, 14]
    assert [x["beats"] for x in p["measures"]] == [4, 4, 2, 4, 4]
    assert p["totalBeats"] == 18 and not p["measures"][0]["pickup"]


def test_practice_json_without_changes_has_no_change_list():
    pages = sobre_todo()
    for x in pages[0]["measures"]:
        x.pop("time_signature", None)
    p = build_practice(pages)
    assert "timeChanges" not in p and all("time" not in x for x in p["measures"])


def test_compound_meter_change_beams_by_its_own_beat():
    # 6/8 hymn, a 9/8 bar of eighths: beamed in threes (dotted-quarter beats).
    pages = [{"key_fifths": 0, "time_signature": "6/8", "measures": [m(*[0.5] * 6), m(*[0.5] * 9, time_signature="9/8")]}]
    p = build_practice(pages)
    sop = [x for x in p["voices"]["soprano"]["notes"] if x["m"] == 2]
    assert [x["beam"] for x in sop] == ["begin", "continue", "end"] * 3
    assert p["timeChanges"] == [{"m": 2, "beats": 9, "beatType": 8}]


def test_set_time_signature_sizes_whole_rests_by_each_bar():
    pages = [{"measures": [m(4), {**m(1), "soprano": [n("REST", 4, bar_rest=True)], "time_signature": "2/4"}]}]
    set_time_signature(pages, "4/4")
    assert pages[0]["measures"][1]["soprano"][0]["dur"] == 2


def test_aligned_verse_follows_the_scores_meter_changes():
    pages = sobre_todo()
    verse = [{"measures": [m(4), m(2, 2), m(1, 1), m(4), m(4)]}]
    assert fit_verse(pages, verse, 4.0) is None
    assert measure_meters(verse[0]["measures"], "4/4") == ["4/4", "4/4", "2/4", "4/4", "4/4"]


def test_apply_edits_keeps_the_change_and_passes_the_check(tmp_path):
    d = tmp_path / "sobre-todo"
    d.mkdir()
    (d / "transcription.json").write_text(json.dumps({"pages": sobre_todo(), "extra_verses": []}))
    (d / "review.json").write_text(json.dumps({"title": "Sobre todo", "bpm": 80, "warnings": ["Measure 3 soprano: 2 beats (expected 4) — check the transcription."]}))
    (d / "hymn.json").write_text(json.dumps({"title": "Sobre todo", "author": ""}))
    apply_edits(d, audio=False)
    review = json.loads((d / "review.json").read_text())
    assert not [w for w in review["warnings"] if w.startswith("Measure ")]
    assert review["measures"] == 5 and review["time_signature"] == "4/4"
    t = json.loads((d / "transcription.json").read_text())
    assert t["pages"][0]["measures"][2]["time_signature"] == "2/4"
    p = json.loads((d / "practice.json").read_text())
    assert p["timeChanges"][0] == {"m": 3, "beats": 2, "beatType": 4}
    assert "<beats>2</beats>" in (d / "sobre-todo.musicxml").read_text()
