"""Offline lyric correction for OCR'd hymn text."""

from hymn_processor.lyrics_fix import correct_line, correct_page, syllabify


def test_fixes_typical_ocr_mistakes():
    assert correct_line("Gloia a tunombre tralgó.")[0] == "Gloria a tu nombre traigo."
    assert correct_line("Tú eresRey de Reyes,")[0] == "Tú eres Rey de Reyes,"
    assert correct_line("Te adoro aTí,")[0] == "Te adoro a Tí,"
    assert correct_line("Te adoro aTíGrandioso Rey,Nadie")[0] == "Te adoro a Tí Grandioso Rey, Nadie"
    assert correct_line("Tú eres la letta y la musica.")[0] == "Tú eres la letra y la música."


def test_keeps_imperatives_and_splits_joined_words():
    assert correct_line("Y temed delante deél toda la tierra,")[0] == "Y temed delante de él toda la tierra,"
    assert correct_line("adorad a Jehová")[0] == "adorad a Jehová"


def test_leaves_correct_lyrics_alone():
    line = "Por eso ahora alabo con este mi cántico"
    assert correct_line(line) == (line, [])


def test_syllabify():
    assert syllabify("melodía") == ["me", "lo", "dí", "a"]
    assert syllabify("nombre") == ["nom", "bre"]
    assert syllabify("Salvador") == ["Sal", "va", "dor"]


def test_fixes_syllables_on_notes_when_count_matches():
    notes = [{"pitch": "A4", "dur": 1, "syllable": s, "syllabic": sy}
             for s, sy in (("le", "begin"), ("tta", "end"), ("Glo", "begin"), ("ia,", "end"))]
    page = {"lyric_lines": ["la letta"], "measures": [{"soprano": notes}]}
    changes = correct_page(page)
    assert ("letta", "letra") in changes
    assert [n["syllable"] for n in notes] == ["le", "tra", "Glo", "ria,"]


def test_keeps_prefixed_verbs_and_past_tense_whole():
    from hymn_processor.lyrics_fix import correct_word

    assert correct_word("reanima") == "reanima"  # not "re anima"
    assert correct_word("trazó") == "trazó"  # past tense of trazar, not "trazo"
    assert correct_word("venció") == "venció"


def test_lowercase_letter_misread_as_capital_mid_word():
    from hymn_processor.lyrics_fix import correct_word

    assert correct_word("traZó") == "trazó"  # z/Z look alike: not "tra Zó"
    assert correct_word("eresRey") == "eres Rey"  # a real capital still marks two words
    assert correct_word("aTí") == "a Tí"


def test_rejoins_words_that_lost_their_hyphen():
    # Más De Jesús: OCR drops the hyphen and leaves the pieces; each piece alone became a wrong word.
    page = {"lyric_lines": ["Más de Jesús deseo sab er,", "Más de su salvación g0zar,", "Más semejantea él set é,", "Más su gran nombre alab ar."], "measures": []}
    changes = correct_page(page)
    assert page["lyric_lines"] == ["Más de Jesús deseo saber,", "Más de su salvación gozar,", "Más semejante a él seré,", "Más su gran nombre alabar."]
    assert ("set é", "seré") in changes and ("sab er", "saber") in changes


def test_keeps_verbs_with_an_attached_pronoun():
    assert correct_line("Más quiero honrarle,")[0] == "Más quiero honrarle,"


def test_repairs_split_syllables_on_the_notes():
    raw = [("sa b", "single"), ("er,", "single"), ("go z", "single"), ("ar,", "single"), ("a", "begin"), ("la b", "end"), ("ar.", "single")]
    notes = [{"pitch": "A4", "dur": 1, "syllable": s, "syllabic": sy} for s, sy in raw]
    page = {"lyric_lines": ["sab er, goz ar, alab ar."], "measures": [{"soprano": notes}]}
    correct_page(page)
    assert [(n["syllable"], n["syllabic"]) for n in notes] == [
        ("sa", "begin"), ("ber,", "end"), ("go", "begin"), ("zar,", "end"), ("a", "begin"), ("la", "middle"), ("bar.", "end")]


def test_keeps_verb_forms_plurals_and_diminutives_the_word_lists_lack():
    # Conmigo sé / Cristo ama a los niñitos: right words were "corrected" into other words.
    from hymn_processor.lyrics_fix import correct_word

    for w in ("hago", "atrevo", "bendigas", "guardarás", "confrontado", "Viendo", "Deseas", "Rinden",
              "Sabemos", "Venimos", "pasaron", "firmes", "Postrados", "naciones", "niñitos", "Amparada",
              "Abreme", "Mostróme", "Oigo", "tendréis", "dijo", "llevado"):
        assert correct_word(w) == w, w


def test_still_fixes_misreads_that_look_like_words():
    from hymn_processor.lyrics_fix import correct_word

    assert correct_word("Estáss") == "Estás"
    assert correct_word("siemprete") == "siempre te"  # not "siempre" + pronoun
    assert correct_word("dela") == "de la"
    assert correct_word("Brilando") == "Brillando"
    assert correct_word("guia") == "guía"  # a missing accent
    assert correct_word("confiO") != "confiO"  # a misread capital is still fixed


def test_leaves_english_lyrics_alone():
    line = "And put your armor on, the Lord of hosts is God"
    assert correct_line(line) == (line, [])
    page = {"lyric_lines": ["Stand up, stand up for Jesus,", "Ye soldiers of the cross"], "measures": []}
    assert correct_page(page) == []
    assert page["lyric_lines"] == ["Stand up, stand up for Jesus,", "Ye soldiers of the cross"]


def test_rejoin_lowercases_a_capital_read_for_a_small_letter():
    from hymn_processor.lyrics_fix import rejoin_fragments
    assert rejoin_fragments("Y salv O por la fe.")[0] == "Y salvo por la fe."
    assert rejoin_fragments("Porque Cristo me salv Ó;")[0] == "Porque Cristo me salvó;"


def test_two_unknown_pieces_join_before_correcting():
    from hymn_processor.lyrics_fix import correct_line, rejoin_fragments
    assert correct_line(rejoin_fragments("Y alabanzas a Jes Úús;")[0])[0] == "Y alabanzas a Jesús;"


def test_capital_i_inside_a_word_is_an_l():
    from hymn_processor.lyrics_fix import correct_word
    assert correct_word("aIlí") == "allí"
    assert correct_word("Ilena") == "Llena"
    assert correct_word("Israel") == "Israel"


def test_a_stray_accent_is_dropped_not_swapped_for_another_word():
    from hymn_processor.lyrics_fix import correct_word
    assert correct_word("morír") == "morir"
    assert correct_word("redíl") == "redil"
    assert correct_word("cantó") == "cantó"
    assert correct_word("irás") == "irás"


def test_stray_capitals_are_not_joined_into_a_word():
    # Letters read off the music above a line must not become "Infiel" or "NORA".
    from hymn_processor.lyrics_fix import rejoin_fragments
    assert rejoin_fragments("Ó N Fiel y muy fuerte,")[0] == "Ó N Fiel y muy fuerte,"
    assert rejoin_fragments("N OR R A Es tu palabra;")[0] == "N OR R A Es tu palabra;"


def test_splits_three_or_more_words_run_together():
    from hymn_processor.lyrics_fix import correct_line
    assert correct_line("llenosdepoder")[0] == "llenos de poder"
    assert correct_line("Concelestialarmadura")[0] == "Con celestial armadura"
    assert correct_line("ydespuésdel")[0] == "y después del"
    assert correct_line("Laobscufidad")[0] == "Laobscufidad"  # an unknown piece: left for a person


def test_common_word_is_not_joined_to_a_fragment():
    from hymn_processor.lyrics_fix import rejoin_fragments
    assert rejoin_fragments("El ue quiera trabajar,")[0] == "El ue quiera trabajar,"


def test_keeps_forms_of_huir():
    from hymn_processor.lyrics_fix import correct_line
    assert correct_line("Huyo de la tempestad")[0] == "Huyo de la tempestad"
