from hymn_processor.deck_batch import guess_bpm


def bars(durs: list[float], n: int = 8) -> list[dict]:
    return [{"soprano": [{"pitch": "C5", "dur": d} for d in durs]} for _ in range(n)]


def test_common_meters_land_on_usual_hymn_tempos():
    assert guess_bpm("4/4", bars([1, 1, 1, 1])) == 84
    assert guess_bpm("3/4", bars([1, 1, 1])) == 96
    assert guess_bpm("6/8", bars([1.5, 1.5])) == 84  # dotted quarter at 56
    assert guess_bpm("2/2", bars([2, 2])) == 128  # half note at 64


def test_busy_melody_is_slower_and_long_notes_faster():
    quarters = guess_bpm("4/4", bars([1, 1, 1, 1]))
    assert guess_bpm("4/4", bars([0.5] * 8)) < quarters
    assert guess_bpm("4/4", bars([4])) > quarters


def test_rests_and_tied_notes_are_not_counted_as_sung_notes():
    tied = [{"soprano": [{"pitch": "C5", "dur": 1}, {"pitch": "C5", "dur": 1, "tie": "stop"},
                         {"pitch": "REST", "dur": 1}, {"pitch": "D5", "dur": 1}]}] * 8
    assert guess_bpm("4/4", tied) >= guess_bpm("4/4", bars([1, 1, 1, 1]))


def test_odd_input_still_gives_a_sane_tempo():
    assert 48 <= guess_bpm("bad", []) <= 160
    assert guess_bpm("4/4", []) == 84
