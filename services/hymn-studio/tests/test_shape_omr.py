"""Regression tests for the local shape-note reader on the sample hymn pages."""

from pathlib import Path

import pytest

from hymn_processor.deck_batch import join_split_measures
from hymn_processor.shape_omr import STEP_NAMES, ShapeNotePage, load_binary, read_page

PAGES = Path(__file__).resolve().parent.parent / "samples" / "shape_notes"
pytestmark = pytest.mark.skipif(not (PAGES / "page1.png").exists(), reason="sample pages not present")


def notes(measure, voice):
    return [f'{n["pitch"]}/{n["dur"]:g}' for n in measure[voice]]


def test_page1_first_measure_all_voices():
    m = read_page(str(PAGES / "page1.png"))["measures"][0]
    assert notes(m, "soprano") == ["A4/0.5"] * 5 + ["G4/0.5", "F4/1"]
    assert notes(m, "alto") == ["F4/0.5"] * 5 + ["D4/0.5", "C4/1"]
    assert notes(m, "tenor") == ["C4/0.5"] * 5 + ["Bb3/0.5", "A3/1"]
    assert notes(m, "bass") == ["F3/0.5"] * 6 + ["F3/1"]


def test_key_signature_and_accidental():
    d = read_page(str(PAGES / "page3.png"))
    assert d["key_fifths"] == -1
    tenor = [n["pitch"] for m in d["measures"] for n in m["tenor"]]
    assert "Eb4" in tenor  # flat sign in the measure


def test_every_measure_fills_4_4_across_pages():
    measures = [m for i in range(1, 5) for m in read_page(str(PAGES / f"page{i}.png"))["measures"]]
    joined = join_split_measures(measures, 4.0)
    assert len(joined) == 16
    for i, m in enumerate(joined, start=1):
        for v in ("soprano", "alto", "tenor", "bass"):
            assert sum(n["dur"] for n in m[v]) == 4, (i, v, notes(m, v))


def test_half_and_whole_notes():
    last = read_page(str(PAGES / "page4.png"))["measures"][-1]
    assert notes(last, "alto") == ["C4/4"]
    assert notes(last, "tenor") == ["Bb3/0.5", "A3/1.5", "A3/2"]


def test_shape_check_flags_a_misread_pitch():
    page = ShapeNotePage(load_binary(str(PAGES / "page1.png")))
    page.read()
    assert all(h.shape_ok for h in page.heads)
    # Pretend one soprano diamond (mi) was read a step lower: its shape no longer fits its degree.
    head = next(h for h in page.heads if h.staff == 0 and STEP_NAMES[h.step % 7] == "A")
    head.step -= 1
    page.check_shapes()
    assert not head.shape_ok


@pytest.mark.skipif(__import__("shutil").which("tesseract") is None, reason="tesseract not installed")
def test_lyrics_read_and_attached_to_soprano():
    d = read_page(str(PAGES / "page2.png"))
    assert d["lyric_lines"][0] == "Tú eres la melodía, Tú eres la armonía,"
    syllables = [n["syllable"] for m in d["measures"] for n in m["soprano"] if n["syllable"]]
    assert syllables[:4] == ["Tú", "e", "res", "la"]


def test_te_adoro_sharp_key_rests_and_split_measures():
    """G major (one sharp), quarter rests, seconds drawn side by side, and measures split by line breaks."""
    pages = [read_page(str(PAGES / f"te_adoro_page{i}.png")) for i in (1, 2)]
    assert all(p["key_fifths"] == 1 for p in pages)
    assert all(not p["review"] for p in pages)
    measures = join_split_measures([m for p in pages for m in p["measures"]], 4.0)
    first, *middle, last = measures
    for v in ("soprano", "alto", "tenor", "bass"):
        assert sum(n["dur"] for n in first[v]) == 1  # pickup
        assert sum(n["dur"] for n in last[v]) == 3  # completes the pickup
        for i, m in enumerate(middle, start=2):
            assert sum(n["dur"] for n in m[v]) == 4, (i, v, notes(m, v))
    pitches = [n["pitch"] for m in measures for n in m["soprano"]]
    assert "REST" in pitches and "F#4" in pitches and "F4" not in pitches


def test_notes_and_measures_know_where_they_are_on_the_page():
    d = read_page(str(PAGES / "page1.png"))
    w, h = d["size"]
    for m in d["measures"]:
        x0, y0, x1, y1 = m["box"]
        assert 0 <= x0 < x1 <= w and 0 <= y0 < y1 <= h
        for v in ("soprano", "alto", "tenor", "bass"):
            for n in m[v]:
                if n["pitch"] != "REST" or n.get("box"):
                    nx0, ny0, nx1, ny1 = n["box"]
                    assert x0 <= (nx0 + nx1) / 2 <= x1 and y0 <= (ny0 + ny1) / 2 <= y1


def test_system_opening_with_a_half_note_keeps_it():
    """A system whose first notes are hollow (half notes) must not lose them as "clef/key signature".

    Iglesia de Cristo, slide 2: the top system opens with a half-note chord. Only filled heads used to
    mark where the music starts, so the half notes were dropped, the measure read as 1 beat, and
    join_split_measures glued it onto the previous page's last measure (playback skipped a bar).
    """
    d = read_page(str(PAGES / "iglesia_system_opens_with_half_note.png"))
    first = d["measures"][0]
    assert notes(first, "soprano") == ["B4/2", "E4/0.5", "D4/0.5"]
    assert notes(first, "tenor") == ["G#3/2", "G#3/1"]
    assert notes(first, "bass") == ["E3/2", "E3/1"]
    for v in ("soprano", "alto", "tenor", "bass"):
        assert sum(n["dur"] for n in first[v]) == 3, (v, notes(first, v))
    # the measure box starts at the half notes, not at the eighths
    assert first["box"][0] < 360


def test_reads_the_printed_time_signature():
    assert read_page(str(PAGES / "iglesia_page1.png"))["time_signature"] == "3/4"
    d = read_page(str(PAGES / "page1.png"))
    assert (d["time_signature"], d["time_found"]) == ("4/4", True)
    # later pages print none: 4/4 is only the default there
    assert read_page(str(PAGES / "page2.png"))["time_found"] is False


def test_unison_heads_sharp_and_natural_are_not_extra_notes():
    """Iglesia de Cristo, slide 2, lower system (3/4):
    - "zó A": the "A" is a soprano/alto unison drawn as two heads side by side on one stem;
    - a sharp beside a head left a white gap between its strokes and the staff lines;
    - the inside of a natural sign looked like a whole note.
    Each used to add beats to its measure.
    """
    measures = read_page(str(PAGES / "iglesia_unison_sharp_natural.png"))["measures"]
    zo, anuncia, constante = measures[-3:]
    assert notes(zo, "soprano") == ["B4/2", "E4/1"]
    assert notes(zo, "alto") == ["E4/2", "E4/1"]
    assert notes(anuncia, "soprano") == ["E4/1", "E4/1", "F#4/1"]
    assert notes(anuncia, "alto") == ["E4/1", "E4/1", "D#4/1"]  # the sharp is printed on the alto's D
    assert notes(constante, "soprano") == ["G4/1", "G4/1", "A4/1"]  # natural: G, not G#
    for m in (zo, anuncia, constante):
        for v in ("soprano", "alto", "tenor", "bass"):
            assert sum(n["dur"] for n in m[v]) == 3, (v, notes(m, v))


def test_double_flags_and_dots_past_a_flag():
    """A La Tierra De Canaán (Finale-style compact flags): dotted eighth + sixteenth pairs.
    The double flag is barely taller than a single one, its body used to pass for a notehead
    (and the white between its strokes for a half note), and the dot sits right of the flag.
    """
    measures = read_page(str(PAGES / "canaan_double_flags.png"))["measures"]
    do_el, alma, vivira = measures
    assert notes(do_el, "soprano") == ["C5/0.75", "Bb4/0.25"]
    assert notes(do_el, "alto") == ["F4/0.75", "E4/0.25"]
    assert notes(do_el, "tenor") == ["C4/0.75", "C4/0.25"]
    assert notes(do_el, "bass") == ["A3/0.75", "G3/0.25"]
    assert notes(alma, "soprano") == ["A4/3", "G4/0.75", "A4/0.25"]
    for v in ("soprano", "alto", "tenor", "bass"):
        assert sum(n["dur"] for n in alma[v]) == 4, (v, notes(alma, v))
        assert sum(n["dur"] for n in vivira[v]) == 3


def test_chorus_with_a_second_line_for_the_lower_voices():
    """A La Tierra De Canaán, chorus: under "A-llí no ha-brá" the lower voices sing their own words
    in italics ("Se-pa-ra-ción a-llí no ha-brá"). The two lines touch; they used to be read as one
    garbled line. The second goes on the tenor and bass notes."""
    d = read_page(str(PAGES / "canaan_chorus_two_lines.png"))
    # (letter spacing inside a word is settled later, by lyrics_fix.rejoin_fragments)
    assert "habrá" in d["lyric_lines"][0].replace(" ", "") and "Se" not in d["lyric_lines"][0]
    lower = d["lower_lyric_lines"][0]
    assert lower.startswith("Se") and "habrá" in lower
    tenor = [n["syllable"] for m in d["measures"] for n in m["tenor"] if n.get("syllable")]
    assert tenor[:2] == ["Se", "pa"]
    assert len(tenor) > len([n for m in d["measures"] for n in m["soprano"] if n.get("syllable")])


def test_heads_centred_on_a_staff_line_are_not_lost():
    """A diamond centred on a staff line loses its side tips when the line is erased, and was then
    too narrow to pass for a head: the voice was given the other voice's head instead (soprano
    doubling the alto). And a head right after a sharp was dropped as a "fragment" of the white
    between the sign and the note, while the sharp itself was read as a quarter rest.

    Yo Volaré, slide 1: soprano diamonds on the D5 line, and a C#5 after a sharp sign. The key is
    B♭ major (two flats; the E is a fa shape, so E♭).
    """
    d = read_page(str(PAGES / "volare_heads_on_lines.png"))
    assert d["key_fifths"] == -2
    first, second = d["measures"][0], d["measures"][1]
    assert notes(first, "soprano") == ["D5/1", "Bb4/1", "F4/1", "Bb4/1"]
    assert notes(first, "alto") == ["F4/1", "D4/1", "D4/1", "D4/1"]
    assert notes(second, "soprano")[:4] == ["D5/0.75", "C#5/0.25", "D5/0.75", "Eb5/0.25"]
    assert notes(second, "alto")[:4] == ["F4/0.75", "E4/0.25", "F4/0.75", "G4/0.25"]
    assert all(n["pitch"] != "REST" for v in ("soprano", "alto") for n in second[v])
    # each voice sings its own head on the first beat
    assert first["soprano"][0]["box"] != first["alto"][0]["box"]


def test_eighth_rests_at_a_line_start_and_at_the_end_of_a_bar():
    """Eighth rests (a dot with a thin slanted stroke) used to be skipped, leaving the voice half a beat short.

    A Ti Y A Mí, slide 3: the men rest on the pickup while the women sing it (a rest before the line's
    first note, where the key signature is), and all four voices rest on the last half beat of the line.
    """
    measures = read_page(str(PAGES / "a_ti_y_a_mi_eighth_rests.png"))["measures"]
    pickup, last = measures[0], measures[4]
    assert notes(pickup, "soprano") == ["Eb4/0.5"]
    assert notes(pickup, "tenor") == notes(pickup, "bass") == ["REST/0.5"]
    for v in ("soprano", "alto", "tenor", "bass"):
        assert notes(last, v)[-1] == "REST/0.5", (v, notes(last, v))
        assert sum(n["dur"] for n in last[v]) == 3


def test_sixteenth_rest():
    """El Amor De Dios: the men wait a sixteenth (an eighth rest with a second dot) before they come in."""
    first = read_page(str(PAGES / "amor_de_dios_sixteenth_rest.png"))["measures"][0]
    assert notes(first, "tenor")[0] == notes(first, "bass")[0] == "REST/0.25"


def test_half_rests_sit_on_a_line():
    """Alcancé Salvación: half rests (a block sitting on a staff line) while another voice holds or sings."""
    measures = read_page(str(PAGES / "alcance_salvacion_half_rests.png"))["measures"]
    assert notes(measures[1], "soprano") == ["REST/2", "F4/1", "F4/1"]
    assert notes(measures[1], "bass") == ["REST/2", "Db3/1", "F3/1"]  # D♭ major: five flats
    assert notes(measures[2], "tenor") == ["C4/2", "REST/2"]


def test_whole_rest_for_one_voice_lasts_the_measure():
    """Mi Fe Espera En Ti: the tenor rests whole measures (a block hanging from a line, drawn mid-measure)
    while the bass sings. The rest is the tenor's whole measure, not a beat in the middle of the bass line."""
    measures = read_page(str(PAGES / "mi_fe_espera_whole_rests.png"))["measures"]
    for m in measures[:4]:
        assert notes(m, "tenor") == ["REST/4"]
        assert m["tenor"][0]["bar_rest"] is True
        assert sum(n["dur"] for n in m["bass"]) == 4 and all(n["pitch"] != "REST" for n in m["bass"])


def test_whole_rest_takes_the_length_of_the_measure():
    """In 3/4 a whole rest is three beats: its length follows the hymn's time signature."""
    from hymn_processor.deck_batch import set_time_signature

    rest = {"pitch": "REST", "dur": 4.0, "bar_rest": True}
    pages = [{"measures": [{"soprano": [{"pitch": "C4", "dur": 3.0}], "alto": [], "tenor": [rest], "bass": []}]}]
    set_time_signature(pages, "3/4")
    assert rest["dur"] == 3


@pytest.mark.parametrize("name, fifths", [("bauticese_three_flats.png", -3), ("cuidara_five_flats.png", -5)])
def test_key_signature_with_flats_packed_together(name, fifths):
    """Flats packed tightly touch each other's stems, so only the first passed for a flat sign and
    E♭ / D♭ major were read as F / B♭ major (every A, D, G a half step off). Each flat's upright
    stroke is counted. Bautícese Cada Uno (3 flats), Él Cuidará De Mí (5 flats)."""
    assert read_page(str(PAGES / name))["key_fifths"] == fifths


@pytest.mark.parametrize("name, fifths", [("aun_por_mi_two_sharps.png", 2), ("cuan_grandioso_three_sharps.png", 3),
                                          ("fia_en_jehova_one_flat.png", -1)])
def test_key_signature_signs_the_strokes_miss(name, fifths):
    """Sharps with thick crossbars aren't free-standing strokes (Aún Por Mí read as C major); a
    signature's first sharp can sit a little left of where the clef seems to end (¡Cuán Grandioso!
    read 2 sharps of 3); a lone flat that isn't recognised as a flat sign (Fía En Jehová read as C)."""
    assert read_page(str(PAGES / name))["key_fifths"] == fifths


def test_time_signature_six_is_not_a_note():
    """The loop of the "6" in 6/4, with its stroke, passed for an eighth note in every voice
    (Cariñoso Salvador, Ángeles Cantan, Tal Como Soy)."""
    d = read_page(str(PAGES / "carinoso_six_four.png"))
    assert d["time_signature"] == "6/4"
    assert notes(d["measures"][0], "soprano")[:4] == ["A4/2", "A4/1", "A4/2", "F4/1"]


def test_flat_sign_in_a_bar_is_not_a_quarter_rest():
    """The flat before "zad" was read as a quarter rest too (Cantad, Oh Peregrinos chorus)."""
    d = read_page(str(PAGES / "cantad_flat_in_bar.png"))
    assert notes(d["measures"][2], "soprano") == ["C5/2", "B4/0.75", "C5/0.25", "D5/0.75", "C5/0.25"]


def test_time_signature_nine_is_not_read_as_three():
    """Tesseract reads the bold 9 of 9/4 as 3 once the staff lines are erased from it; the 9's
    closed loop tells them apart (Haz Lo Que Quieras)."""
    d = read_page(str(PAGES / "haz_nine_four.png"))
    assert d["time_signature"] == "9/4"


def test_dynamic_above_the_staff_is_not_a_whole_note():
    """The "pp" over "paz!" was read as a whole B5 in the soprano; a note that high needs a
    ledger line, a dynamic has none (Maestro, Ruge la Tempestad)."""
    d = read_page(str(PAGES / "maestro_pp_dynamic.png"))
    assert notes(d["measures"][4], "soprano") == ["E4/1.5", "E4/1.5"]
