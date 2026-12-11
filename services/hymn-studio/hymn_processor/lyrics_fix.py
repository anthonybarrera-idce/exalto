"""Offline correction of OCR'd hymn lyrics (Spanish).

OCR mistakes in lyrics are almost all spelling-level: a wrong letter ("letta"), a dropped
letter ("Gloia"), a missing accent ("musica") or two words run together ("tunombre",
"eresRey"). This fixes those with:

  * an offline Spanish dictionary (pyspellchecker), and
  * a hymn vocabulary built from the IDC Himnario lyrics (data/hymn_words.txt), which
    knows church words and verb forms the general list lacks ("traigo", "Reyes").

Every change is reported so an editor can review it; nothing here rewrites meaning.
"""

from __future__ import annotations

import re
from functools import lru_cache
from pathlib import Path

WORD = re.compile(r"[A-Za-zÁÉÍÓÚÑÜáéíóúñü]+")
VOWELS = set("aeiouáéíóúü")
STRONG = set("aeoáéíóú")  # (accented i/u also break a diphthong)
INSEPARABLE = {"bl", "br", "cl", "cr", "dr", "fl", "fr", "gl", "gr", "pl", "pr", "tr", "ch", "ll", "rr", "qu", "gu"}


@lru_cache(maxsize=1)
def _vocab() -> tuple[dict[str, int], object]:
    from spellchecker import SpellChecker

    hymn: dict[str, int] = {}
    path = Path(__file__).resolve().parent / "data" / "hymn_words.txt"
    if path.exists():
        for line in path.read_text().splitlines():
            if line and not line.startswith("#"):
                w, n = line.rsplit(" ", 1)
                hymn[w] = int(n)
    spell = SpellChecker(language="es")
    spell.word_frequency.load_words(hymn.keys())
    return hymn, spell


def _listed(w: str) -> bool:
    hymn, spell = _vocab()
    return w in hymn or w in spell


def is_known(word: str) -> bool:
    """In the word lists, or a regular form of a listed word: the lists have infinitives and
    singulars but lack many conjugations, plurals and diminutives ("hago", "bendigas", "guardarás",
    "firmes", "niñitos"), which were being "corrected" into other words."""
    w = word.lower()
    if _listed(w):
        return True
    if re.search(r"[a-záéíóúñü][A-ZÁÉÍÓÚÑ]", word):
        return False  # "confiO", "eresRey": a misread capital or two words, not a form of a word
    return w in IRREGULAR or _verb_form(w) or _inflected(w) or _with_pronouns(w)


def _common(w: str) -> bool:
    """Not one of the rare entries the general list is full of ("ciar", "otar", "pregar")."""
    hymn, spell = _vocab()
    return w in hymn or (w in spell and spell.word_usage_frequency(w) > 1e-7)


_ACCENTS = str.maketrans("áéíóú", "aeiou")

# Common irregular forms the conjugation rules below can't derive.
IRREGULAR = set("""
soy eres es somos sois son fui fuiste fue fuimos fuisteis fueron era eras éramos erais eran sea seas
seamos seáis sean fuera fueras fuéramos fueran sed sé voy vas va vamos vais van vaya vayas vayamos
vayan id ve iba ibas íbamos iban estoy estás está estamos estáis están estuve estuvo estuvimos
estuvieron he has ha hemos habéis han hay haya hayas hayamos hayan hube hubo hubiera hizo hice
hicimos hicieron haz tuve tuvo tuvimos tuvieron ten vine vino vinimos vinieron ven dije dijo dijimos
dijeron di supe supo pude pudo puse puso quise quiso traje trajo trajeron anduvo veo ves vemos veis
ven vi vio vimos vieron viendo visto vea veas veamos vean doy das da damos dan dio dieron dé des den
dando hecho dicho puesto vuelto muerto abierto escrito cubierto roto oyendo oyó oyeron creyó creyeron
leyó cayó huyó oigo oye oyen sabes sabe sepa sepas sepamos sepan quepa caigo traigo valgo
iré irás irá iremos iréis irán iría irías iríamos irían
huyo huyes huye huimos huyen huí huyó huyeron huya huyamos huyan huid huyendo
""".split())

_AR = ("o as a amos áis an é aste ó asteis aron aba abas ábamos abais aban e es emos éis en ara aras "
       "áramos arais aran ase ases ásemos asen ad ando ado ada ados adas").split()
_ER_IR = ("o es e emos imos éis ís en í iste ió imos isteis ieron ía ías íamos íais ían a as amos áis "
          "an iera ieras iéramos ierais ieran iese ieses iésemos iesen ed id iendo ido ida idos idas "
          "yendo yó yeron").split()
_FUTURE = "é ás á emos éis án ía ías íamos íais ían".split()
# Irregular stems -> the infinitive's stem ("hag-o" -> "hac-er", "bendig-as" -> "bendec-ir").
_STEMS = (("dig", "dec"), ("hag", "hac"), ("hic", "hac"), ("teng", "ten"), ("veng", "ven"),
          ("pong", "pon"), ("salg", "sal"), ("traig", "tra"), ("oig", "o"), ("caig", "ca"),
          ("zc", "c"), ("qu", "c"), ("gu", "g"), ("gü", "gu"), ("j", "g"), ("c", "z"), ("y", "i"))
_FUTURE_STEMS = {"tendr": "tener", "pondr": "poner", "saldr": "salir", "vendr": "venir", "podr": "poder",
                 "sabr": "saber", "habr": "haber", "querr": "querer", "har": "hacer", "dir": "decir",
                 "valdr": "valer", "cabr": "caber"}


def _stems(stem: str):
    """The stem itself and its regular spelling and stem-vowel changes undone
    ("quier" -> "quer", "pued" -> "pod", "rind" -> "rend", "busqu" -> "busc")."""
    out = {stem}
    for a, b in _STEMS:
        if stem.endswith(a):
            out.add(stem[: len(stem) - len(a)] + b)
    for s in list(out):
        for a, b in (("ie", "e"), ("ue", "o"), ("i", "e"), ("u", "o")):
            k = s.rfind(a)
            if k > 0:
                out.add(s[:k] + b + s[k + len(a):])
    return out


@lru_cache(maxsize=4096)
def _verb_form(w: str) -> bool:
    """A conjugated form of a listed verb (any regular tense, gerund or participle)."""
    for end in _FUTURE:  # future and conditional are built on the whole infinitive
        if w.endswith(end):
            inf = w[: -len(end)]
            if inf in _FUTURE_STEMS or (len(inf) > 3 and inf[-2:] in ("ar", "er", "ir", "ír") and _listed(inf)):
                return True
    # Short pieces of words ("cia", "prego") look like forms of rare verbs: for short words the
    # verb must be a common one.
    ok = _listed if len(w) >= 6 else _common
    for ends, infs in ((_AR, ("ar",)), (_ER_IR, ("er", "ir", "ír"))):
        for end in ends:
            if w.endswith(end) and len(w) - len(end) >= 2:
                for stem in _stems(w[: -len(end)]):
                    if any(ok(stem + i) for i in infs):
                        return True
    return False


@lru_cache(maxsize=1)
def _plain_words() -> frozenset[str]:
    hymn, spell = _vocab()
    return frozenset(w.translate(_ACCENTS) for w in list(hymn) + list(spell.word_frequency.keys()))


@lru_cache(maxsize=4096)
def _inflected(w: str) -> bool:
    """A plural, feminine, diminutive or -mente form of a listed word."""
    if len(w) < 4:
        return False
    plain = w.translate(_ACCENTS)
    if w.endswith("s") and w[-2] in "aeioué" and _listed(w[:-1]):
        return True  # "firmes", "nieblas"
    if w.endswith("es") and len(w) >= 5 and w[-3] not in VOWELS and plain[:-2] in _plain_words():
        return True  # "naciones", "temores"
    base = w[:-1] if w.endswith("s") else w
    if base.endswith("a") and len(base) >= 4 and base[-2] not in VOWELS and _listed(base[:-1] + "o"):
        return True  # "santas"
    m = re.match(r"^(.{2,}?)c?it([oa])$", base)
    if m and any(_listed(m.group(1) + e) for e in (m.group(2), "o", "a", "e", "")):
        return True
    return w.endswith("mente") and len(w) > 7 and _listed(w[:-5])


_PRONOUN = re.compile(r"^(.{2,}?)((?:me|te|se|nos|os|le|lo|la|les|los|las){1,2})$")


@lru_cache(maxsize=4096)
def _with_pronouns(w: str) -> bool:
    """A verb with pronouns attached ("ábreme", "mostróme", "dignóse", "llévalos")."""
    m = _PRONOUN.match(w)
    if not m:
        return False
    for base in {m.group(1), m.group(1).translate(_ACCENTS)}:
        # The base must be a verb form: "siempre te", "Cristo me", "de la" are two words.
        if base in IRREGULAR or _verb_form(base) or (base.endswith(("ar", "er", "ir")) and _listed(base)):
            return True
    return False


@lru_cache(maxsize=1)
def _accented() -> dict[str, str]:
    """Words of the lists by their spelling without accents, for a word OCR read without one."""
    hymn, spell = _vocab()
    out: dict[str, str] = {}
    for w in sorted(set(hymn) | set(spell.word_frequency.keys()), key=lambda w: (-hymn.get(w, 0), w)):
        if w != w.translate(_ACCENTS):
            out.setdefault(w.translate(_ACCENTS), w)
    return out


@lru_cache(maxsize=1)
def _english() -> object:
    from spellchecker import SpellChecker

    return SpellChecker(language="en")


def is_english(text: str) -> bool:
    """Mostly English words (a bilingual slide or an English hymn): those aren't corrected."""
    words = [w.lower() for w in WORD.findall(text) if len(w) > 1]
    # Three letters or more: OCR pieces of Spanish words ("er", "ar") are English words too.
    english = [w for w in words if len(w) > 2 and w in _english() and not is_known(w)]
    return len(english) >= 2 and len(english) * 3 >= len(words)


def _match_case(src: str, new: str) -> str:
    if src.isupper() and len(src) > 1:
        return new.upper()
    if src[:1].isupper():
        return new[:1].upper() + new[1:]
    return new


def _split(word: str) -> str | None:
    """'tunombre' -> 'tu nombre', 'eresRey' -> 'eres Rey' (both halves must be real words)."""
    hymn, spell = _vocab()
    m = re.match(r"^([a-záéíóúñü]+)([A-ZÁÉÍÓÚÑ][a-záéíóúñü]+)$", word)
    if m and is_known(m.group(1)) and is_known(m.group(2)):
        return f"{m.group(1)} {m.group(2)}"
    best = None
    for i in range(1, len(word)):
        a, b = word[:i], word[i:]
        if is_known(a) and is_known(b) and len(b) > 1:
            score = hymn.get(a.lower(), 0) + hymn.get(b.lower(), 0)
            if best is None or score > best[0]:
                best = (score, f"{a} {b}")
    if best and best[0] > 0:
        return best[1]
    return _segment(word)


def _segment(word: str) -> str | None:
    """Three or more words OCR ran together ("elmundoa" -> "el mundo a", "llenosdepoder" ->
    "llenos de poder"). Every piece must be a word hymns use; fewest pieces wins, then the
    split whose rarest piece is most common."""
    if len(word) < 7:
        return None
    hymn = _vocab()[0]

    def ok(piece: str) -> int:
        low = piece.lower()
        if len(low) == 1:
            return hymn.get(low, 0) if low in "yaoe" else 0
        if len(low) == 2 and (hymn.get(low, 0) < 20 or re.fullmatch(r"[ivx]+", low)):
            return 0  # "iv", "al el": short pieces must be everyday words
        return hymn.get(low, 0) if hymn.get(low, 0) >= 2 and is_known(piece) else 0

    # best[i] = (pieces, -rarest count, words) for word[:i]
    best: list = [None] * (len(word) + 1)
    best[0] = (0, -(10**9), [])
    for i in range(1, len(word) + 1):
        for j in range(max(0, i - 16), i):
            if best[j] is None:
                continue
            f = ok(word[j:i])
            if not f:
                continue
            cand = (best[j][0] + 1, max(best[j][1], -f), best[j][2] + [word[j:i]])
            if best[i] is None or cand[:2] < best[i][:2]:
                best[i] = cand
    got = best[-1]
    if got is None or not 3 <= got[0] <= 6:
        return None
    return " ".join(got[2])


# Prefixes that make a real word from a known one: "reanima", "renace", "desata". The word lists
# lack many of these forms, and "re" on its own is a word too, so they were split ("re anima").
PREFIXES = ("re", "des", "in", "con", "sobre", "ante")


def correct_word(word: str) -> str:
    """Best correction for one word (may become two words), or the word unchanged."""
    lower = word.lower()
    if _listed(lower):
        return word
    # A missing accent ("guia", "afan", "lavame"): the listed word that only adds accents. A form
    # the rules know ("dijo", "llevado") keeps its spelling unless a hymn word only adds an
    # accent before its last letter ("guía", "lávame", not "dijó").
    accented = _accented().get(lower) if lower == lower.translate(_ACCENTS) else None
    if accented and (not is_known(word) or (_vocab()[0].get(accented, 0) >= 3 and accented[-1] not in "áéíóú")):
        return _match_case(word, accented)
    if is_known(word):
        return word
    # OCR reads some lowercase letters as their capitals, which look the same but bigger
    # ("traZó" for "trazó"). Other capitals mid-word mark two words run together ("eresRey").
    if re.search(r"(?<=[a-záéíóúñü])[COSVWXZÓ]", word):
        fixed = word[0] + re.sub(r"(?<=[a-záéíóúñü])[COSVWXZÓ]", lambda m: m.group(0).lower(), word[1:])
        if not re.search(r"[a-záéíóúñü][A-ZÁÉÍÓÚÑÜ]", fixed):
            return correct_word(fixed)
    # An accent OCR added or the slide misprinted ("morír", "redíl"): the same word without it.
    plain = lower.translate(_ACCENTS)
    # Not a final accent ("irás", "amó", "están"): those are verb endings, not slips.
    if plain != lower and not re.search(r"[áéíóú][sn]?$", lower) and _vocab()[0].get(plain, 0) > 0 and not _accented().get(plain):
        return _match_case(word, plain)
    # A capital I inside a word is usually an l ("aIlí" → "allí", "Ilena" → "llena").
    if "I" in word[1:] or word.startswith("Il"):
        fixed = re.sub(r"(?<=.)I", "l", word)
        if fixed.startswith("Il"):
            fixed = "L" + fixed[1:]
        if is_known(fixed):
            return fixed
    # Past tense ("trazó", "venció") isn't in most word lists: keep it when the verb is known.
    m = re.match(r"^(.+?)(i?)ó$", lower)
    if m and any(is_known(m.group(1) + end) for end in (("er", "ir") if m.group(2) else ("ar",))):
        return word
    for p in PREFIXES:
        if lower.startswith(p) and len(lower) - len(p) >= 4 and is_known(lower[len(p):]):
            return word
    # Imperatives like "temed", "adorad", "venid" aren't in most word lists: keep them when the verb is known.
    m = re.match(r"^(.+)([aei])d$", lower)
    if m and is_known(m.group(1) + m.group(2) + "r"):
        return word
    # A verb with its pronoun attached ("honrarle", "amarte", "seguirlo") is one word.
    m = re.match(r"^(.+?[aeiáéí]r)(les|los|las|nos|le|la|lo|me|te|se)$", lower)
    if m and is_known(m.group(1)):
        return word
    # A one-letter word run onto the end ("semejantea" → "semejante a") beats dropping the letter.
    if lower[-1:] in ("a", "y", "o", "e") and len(lower) > 4 and is_known(lower[:-1]):
        return f"{word[:-1]} {word[-1]}"
    # Two common words run together ("deél" → "de él") beat a one-letter change ("del").
    hymn, _ = _vocab()
    for i in range(1, len(word)):
        a, b = word[:i], word[i:]
        if hymn.get(a.lower(), 0) >= 5 and hymn.get(b.lower(), 0) >= 5 and len(b) > 1:
            return f"{a} {b}"
    # Two words run together by OCR keep their spelling and just get the space back ("aTí" -> "a Tí").
    if re.search(r"[a-záéíóúñü][A-ZÁÉÍÓÚÑ]", word):
        return " ".join(re.split(r"(?<=[a-záéíóúñü])(?=[A-ZÁÉÍÓÚÑ])", word))
    hymn, spell = _vocab()
    lower = word.lower()
    split = _split(word)
    candidates = spell.candidates(lower) or set()
    candidates = {c for c in candidates if c != lower}
    if candidates:
        # Prefer words that actually occur in hymns, then the closest and most common.
        def rank(c):
            return (c in hymn, -_distance(lower, c), hymn.get(c, 0), spell.word_usage_frequency(c))

        best = max(candidates, key=rank)
        if split and (best not in hymn or _distance(lower, best) > 1):
            return split
        return _match_case(word, best)
    return split or word


def _distance(a: str, b: str) -> int:
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


LETTER = "A-Za-zÁÉÍÓÚÑÜáéíóúñü"


def fix_digits(text: str) -> str:
    """OCR reads an o inside a word as a zero ("g0zar")."""
    return re.sub(rf"(?<=[{LETTER}])0|0(?=[{LETTER}])", "o", text)


def _should_join(a: str, b: str) -> bool:
    """Whether two neighbouring OCR pieces are one word that lost its hyphen ("sab er", "set é")."""
    joined = a + b
    # A capital inside the word ("ÓN Fiel" → "Infiel", "N OR"): stray capitals OCR read off the
    # music or another voice's line, not a word that lost its hyphen.
    if any(c.isupper() for c in joined[1:]):
        return False
    if is_known(joined) and not (is_known(a) and is_known(b)):
        return True
    # A short unknown piece, or two unknown pieces ("Jes úús" → "Jesús", not "Es Es").
    fragment = (len(a) <= 2 and not is_known(a)) or (len(b) <= 2 and not is_known(b))
    # A common word keeps its own (" El ue quiera" is "El que quiera", not "Ele").
    if fragment and max(_vocab()[0].get(a.lower(), 0), _vocab()[0].get(b.lower(), 0)) >= 50:
        return False
    unknown_pair = not (is_known(a) or is_known(b)) and min(len(a), len(b)) >= 3
    if fragment or unknown_pair:
        fixed = correct_word(joined)
        if not fragment and _vocab()[0].get(fixed.lower(), 0) < 3:
            return False
        return " " not in fixed and fixed.lower() != joined.lower() and is_known(fixed) and _distance(joined.lower(), fixed.lower()) <= 1
    return False


def rejoin_fragments(line: str) -> tuple[str, list[tuple[str, str]]]:
    """Join the pieces of a word OCR split apart when it lost the hyphen ("sab er" → "saber",
    "goz ar" → "gozar", "set é" → "seté", which the spell check then makes "seré"). Run before
    correcting: on its own each piece would be "corrected" into a different word ("sabe el").
    Returns the line and the joins made."""
    chunks = fix_digits(line).split(" ")
    changes: list[tuple[str, str]] = []
    i = 0
    while i < len(chunks) - 1:
        a = re.fullmatch(rf"([^{LETTER}]*)([{LETTER}]+)", chunks[i])  # no punctuation after a
        b = re.fullmatch(rf"([{LETTER}]+)([^{LETTER}]*)", chunks[i + 1])  # none before b
        if a and b:
            head, tail = a.group(2), b.group(1)
            # OCR reads a lowercase letter as its capital, which looks the same but bigger ("salv O").
            if head[-1].islower() and tail[0].isupper() and not is_known(head):
                tail = tail.lower()
            if _should_join(head, tail):
                changes.append((f"{head} {b.group(1)}", head + tail))
                chunks[i : i + 2] = [chunks[i] + tail + b.group(2)]
                continue
        i += 1
    return " ".join(chunks), changes


def _fragment(s: str) -> bool:
    """A lone consonant: a piece of a word, never a word itself (unlike "a", "y", "o", "e")."""
    return len(s) == 1 and s.isalpha() and s.lower() not in "aeiouyáéíóú"


def repair_note_syllables(notes: list[dict], line_words: set[str]) -> None:
    """Fix OCR splits on the soprano syllables, using the corrected lyric lines as the reference.

    - A stray letter inside a syllable goes where it belongs: "sa b" / "er," → "sa" / "ber,";
      "d er," → "der,".
    - Neighbouring words that form one word of the lines become one word on the notes
      ("go" "zar" → go-zar, "a-la" "bar" → a-la-bar).
    """
    for n in notes:
        n["syllable"] = fix_digits(n["syllable"])
    for k, n in enumerate(notes):
        parts = n["syllable"].split(" ")
        if len(parts) == 2 and _fragment(parts[1].strip()) and k + 1 < len(notes):
            n["syllable"] = parts[0]
            notes[k + 1]["syllable"] = parts[1].strip() + notes[k + 1]["syllable"].lstrip()
        elif len(parts) == 2 and _fragment(parts[0].strip()):
            n["syllable"] = parts[0].strip() + parts[1]

    # Words on the notes: runs of begin/middle… end, or a single.
    words: list[list[dict]] = []
    for n in notes:
        if words and words[-1][-1].get("syllabic") in ("begin", "middle") and n.get("syllabic") in ("middle", "end"):
            words[-1].append(n)
        else:
            words.append([n])
    text = lambda w: "".join(x["syllable"] for x in w)
    alpha = lambda s: re.fullmatch(rf"[^{LETTER}]*([{LETTER}]+)[^{LETTER}]*", s)
    k = 0
    while k < len(words) - 1:
        a, b = text(words[k]), text(words[k + 1])
        ma, mb = alpha(a), alpha(b)
        ok = ma and mb and re.fullmatch(rf"[^{LETTER}]*[{LETTER}]+", a)  # no punctuation between
        if ok:
            wa, wb = ma.group(1).lower(), mb.group(1).lower()
            if (wa + wb) in line_words and not (wa in line_words and wb in line_words):
                merged = words[k] + words[k + 1]
                for i, x in enumerate(merged):
                    x["syllabic"] = "begin" if i == 0 else "end" if i == len(merged) - 1 else "middle"
                words[k : k + 2] = [merged]
                continue
        k += 1


def correct_line(line: str) -> tuple[str, list[tuple[str, str]]]:
    changes: list[tuple[str, str]] = []
    if is_english(line):
        return line, changes
    line = re.sub(r"([,;:!?])(?=[A-Za-zÁÉÍÓÚÑáéíóúñ¡¿])", r"\1 ", line)  # space after punctuation
    # An opening "¡" with no closing "!": the OCR read the "!" as a letter ("¡Yo volarél").
    if "¡" in line and "!" not in line:
        m = re.search(r"([A-Za-zÁÉÍÓÚÑáéíóúñ]+)([lI1|])\s*$", line)
        if m and is_known(m.group(1)) and not is_known(m.group(1) + m.group(2)):
            changes.append((m.group(0).strip(), m.group(1) + "!"))
            line = line[: m.start()] + m.group(1) + "!"
    # A short word in capitals among lower-case words is a misread ("¡YO volaré"), not a Roman numeral.
    if re.search(r"[a-záéíóúñ]{3}", line):
        def lower(m):
            w = m.group(0)
            if re.fullmatch(r"[IVX]+", w):
                return w
            changes.append((w, w.capitalize()))
            return w.capitalize()
        line = re.sub(r"(?<![A-Za-zÁÉÍÓÚÑáéíóúñ])[A-ZÁÉÍÓÚÑ]{2,3}(?![A-Za-zÁÉÍÓÚÑáéíóúñ])", lower, line)

    def fix(m):
        old = m.group(0)
        new = correct_word(old)
        if new != old:
            changes.append((old, new))
        return new

    return WORD.sub(fix, line), changes


# --------------------------------------------------------------------------- syllables

def syllabify(word: str) -> list[str]:
    """Basic Spanish syllable split ('nombre' -> ['nom', 'bre'], 'melodía' -> ['me', 'lo', 'dí', 'a'])."""
    w = word
    low = w.lower()
    # nuclei: runs of vowels, split on hiatus (two strong vowels or an accented weak vowel)
    groups = []  # (start, end) of vowel nuclei
    i = 0
    while i < len(low):
        if low[i] in VOWELS and not (low[i] == "u" and i > 0 and low[i - 1] in "qg" and i + 1 < len(low) and low[i + 1] in "eiéí"):
            j = i + 1
            while j < len(low) and low[j] in VOWELS:
                a, b = low[j - 1], low[j]
                if (a in STRONG and b in STRONG) or b in "íú" or a in "íú":
                    break
                j += 1
            groups.append((i, j))
            i = j
        else:
            i += 1
    if len(groups) <= 1:
        return [w]
    cuts = []
    for (s1, e1), (s2, _) in zip(groups, groups[1:]):
        cons = low[e1:s2]
        n = len(cons)
        if n == 0:
            cut = e1
        elif n == 1:
            cut = e1
        elif n == 2:
            cut = e1 if cons in INSEPARABLE else e1 + 1
        else:
            cut = s2 - 2 if cons[-2:] in INSEPARABLE else s2 - 1
        cuts.append(cut)
    parts, last = [], 0
    for c in cuts:
        parts.append(w[last:c])
        last = c
    parts.append(w[last:])
    return [p for p in parts if p]


def join_broken_words(pages: list[dict]) -> None:
    """Join words split across systems or pages: a line ending "Evan-" takes the first word of
    the next line ("gelio que…" -> "…Evangelio" / "que…"). Run before correcting, so the spell
    check sees whole words instead of fragments ("Evan" would become "Van")."""
    refs = [(p, i) for p in pages for i in range(len(p.get("lyric_lines") or []))]
    for k, (p, i) in enumerate(refs):
        line = p["lyric_lines"][i].rstrip()
        if not re.search(r"\w-$", line):
            continue
        for q, j in refs[k + 1 :]:
            nxt = q["lyric_lines"][j].strip()
            if not nxt:
                continue
            first, _, rest = nxt.partition(" ")
            p["lyric_lines"][i] = line[:-1] + first
            q["lyric_lines"][j] = rest
            break
        else:
            p["lyric_lines"][i] = line[:-1]
    for p in pages:
        if p.get("lyric_lines"):
            p["lyric_lines"] = [l for l in p["lyric_lines"] if l.strip()]


def join_syllables_across_pages(pages: list[dict]) -> None:
    """A word that runs on from one page to the next ("a-" / "mor") keeps going on the notes:
    the next page's first syllable becomes the word's middle or end, not a new word."""
    prev = None
    for p in pages:
        notes = [n for m in p.get("measures", []) for n in m.get("soprano", []) if n.get("syllable")]
        if notes and prev in ("begin", "middle"):
            first = notes[0]
            first["syllabic"] = {"begin": "middle", "single": "end", None: "end"}.get(first.get("syllabic"), first.get("syllabic"))
        if notes:
            prev = notes[-1].get("syllabic")


def correct_page(page: dict) -> list[tuple[str, str]]:
    """Correct a transcribed page in place: lyric lines and the syllables on soprano notes.

    A corrected word replaces its syllables on the notes only when it still has the same
    number of syllables (so notes and words stay lined up); the text lines are always fixed.
    """
    changes: list[tuple[str, str]] = []
    if is_english(" ".join(page.get("lyric_lines") or [])):
        return changes  # English words would be "corrected" into Spanish ones
    fixed_lines = []
    for line in page.get("lyric_lines") or []:
        # Join printed syllables first ("Se-ñor" -> "Señor") so whole words are checked.
        line = re.sub(r"(?<=\w)\s*-\s*(?=\w)", "", line).replace("_", " ")
        joined, joins = rejoin_fragments(line)
        new, ch = correct_line(joined)
        fixed_lines.append(new)
        # Report a join that was then corrected once: "set é" → "seré", not "set é" → "seté" → "seré".
        fixed = dict(ch)
        changes += [(old, fixed.pop(mid, mid)) for old, mid in joins]
        changes += [(old, new) for old, new in ch if old in fixed]
    page["lyric_lines"] = fixed_lines

    # Rebuild words from the soprano syllables and fix them on the notes.
    notes = [n for m in page.get("measures", []) for n in m.get("soprano", []) if n.get("syllable")]
    repair_note_syllables(notes, {w.lower() for l in fixed_lines for w in WORD.findall(l)})
    i = 0
    while i < len(notes):
        j = i
        while (notes[j].get("syllabic") in ("begin", "middle") and j + 1 < len(notes)
               and notes[j + 1].get("syllabic") in ("middle", "end")):
            j += 1
        group = notes[i : j + 1]
        complete = (len(group) == 1 and group[0].get("syllabic") in (None, "single")) or (
            group[0].get("syllabic") == "begin" and group[-1].get("syllabic") == "end")
        if not complete:  # a syllable was lost; don't guess the word
            i = j + 1
            continue
        raw = "".join(n["syllable"] for n in group)
        m = re.match(r"^([¡¿\"“(]*)(.*?)([.,;:!?\"”)]*)$", raw)
        pre, word, post = m.groups()
        if word and WORD.fullmatch(word):
            new = correct_word(word)
            if new != word and _distance(word.lower(), new.replace(" ", "").lower()) <= 2:
                sylls = [s for part in new.split() for s in syllabify(part)]
                if len(sylls) == len(group):
                    sylls[0] = pre + sylls[0]
                    sylls[-1] = sylls[-1] + post
                    for n, s in zip(group, sylls):
                        n["syllable"] = s
        i = j + 1
    return changes
