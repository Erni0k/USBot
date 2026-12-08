"""Źródła odpowiedzi: model cytuje numery fragmentów, adresy dokleja kod.

Gdy model przepisywał adresy z kontekstu, 8% podanych URL-i nie istniało, a trafną stronę
wskazywał w około połowie przypadków (docs/testy.md, 6.7). Numer można sprawdzić: numer
spoza kontekstu jest usuwany ze strumienia, a adres zawsze pochodzi z wyników wyszukiwania.
"""
import re
from collections.abc import Sequence
from datetime import date, datetime
from typing import TypedDict

from usbot.core.models import Chunk, Message

FOOTER_HEADING = "Źródła:"

_CITATION = re.compile(r"\[\s*(\d{1,2}(?:\s*,\s*\d{1,2})*)\s*\]")
# Otwarty nawias na końcu kawałka tekstu: może to być początek numeru, poczekaj na resztę
_OPEN_CITATION = re.compile(r"\[[\d\s,]*$")
_FOOTER = re.compile(rf"\n*{FOOTER_HEADING}\n(?:\[\d+\] [^\n]+\n?)+\s*$")
_ANY_CITATION = re.compile(r" ?\[\d{1,2}(?:, ?\d{1,2})*\]")
OUTDATED_HEADING = "**Uwaga:**"
_OUTDATED_NOTE = re.compile(r"\n*\*\*Uwaga:\*\* [^\n]*nieaktualne[^\n]*\s*$")
_MONTHS = ("stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca", "sierpnia",
           "września", "października", "listopada", "grudnia")
_KINDS = {"news": "komunikat", "event": "wydarzenie"}
# Od ilu dni komunikat w odpowiedzi dostaje ostrzeżenie
OUTDATED_DAYS = 365


FAQ_SCHEME = "faq://"
FAQ_LABEL = "FAQ (wpis sprawdzony ręcznie)"


def source_label(url: str) -> str:
    """Tekst źródła w stopce: adres strony albo oznaczenie wpisu FAQ (`faq://f01#<strona>`)."""
    if not url.startswith(FAQ_SCHEME):
        return url
    page = url.partition("#")[2]
    return f"{FAQ_LABEL}: {page}" if page else FAQ_LABEL


class Source(TypedDict):
    url: str
    title: str | None
    page_type: str | None
    published_at: str | None   # ISO 8601
    dist: float
    rerank: float | None
    outdated: bool             # stary komunikat lub wydarzenie, o którym trzeba ostrzec


def pages(chunks: Sequence[Chunk]) -> list[Chunk]:
    """Każda strona raz (jej najlepszy fragment), w kolejności wyników; numer = pozycja + 1."""
    first: dict[str, Chunk] = {}
    for c in chunks:
        first.setdefault(c.url, c)
    return list(first.values())


def source_numbers(chunks: Sequence[Chunk]) -> dict[str, int]:
    """Numer każdej strony (od 1); fragmenty jednej strony dzielą numer."""
    return {c.url: n for n, c in enumerate(pages(chunks), 1)}


def sources(chunks: Sequence[Chunk], today: date, *, warn_outdated: bool) -> list[Source]:
    """Lista źródeł odpowiedzi: n-te źródło to [n] w tekście (source_numbers()).

    `outdated` dostają stare komunikaty (is_outdated()) tylko przy `warn_outdated` — przy
    pytaniu o przeszłość stary komunikat jest właśnie tym, o co chodzi.
    """
    return [{
        "url": c.url, "title": c.title, "page_type": c.page_type,
        "published_at": c.published_at.isoformat() if c.published_at else None,
        "dist": float(c.dist), "rerank": c.rerank,
        "outdated": warn_outdated and is_outdated(c, today),
    } for c in pages(chunks)]


class CitationFilter:
    """Filtr strumienia odpowiedzi: przepuszcza numery istniejące i zapamiętuje użyte.

    Tokeny mogą przeciąć numer w dowolnym miejscu, więc otwarty nawias czeka na resztę.
    """

    def __init__(self, n_sources: int) -> None:
        self.n_sources = n_sources
        self.cited: list[int] = []
        self._pending = ""

    def _replace(self, match: re.Match) -> str:
        valid = [n for n in map(int, match[1].split(",")) if 1 <= n <= self.n_sources]
        self.cited.extend(n for n in valid if n not in self.cited)
        return f"[{', '.join(map(str, dict.fromkeys(valid)))}]" if valid else ""

    def feed(self, text: str) -> str:
        text = self._pending + text
        self._pending = ""
        tail = _OPEN_CITATION.search(text)
        if tail:
            self._pending = text[tail.start():]
            text = text[:tail.start()]
        return _CITATION.sub(self._replace, text)

    def flush(self) -> str:
        text, self._pending = self._pending, ""
        return _CITATION.sub(self._replace, text)


def sources_footer(cited: Sequence[int], srcs: Sequence[Source]) -> str:
    """Lista cytowanych stron dopisywana po odpowiedzi; pusta, gdy model nic nie zacytował."""
    lines = [f"[{n}] {source_label(srcs[n - 1]['url'])}" for n in sorted(cited)]
    return f"\n\n{FOOTER_HEADING}\n" + "\n".join(lines) if lines else ""


def is_outdated(chunk: Chunk, today: date) -> bool:
    """Komunikat albo wydarzenie opublikowane ponad rok temu.

    Granica „sprzed bieżącego roku akademickiego” oznaczałaby też aktualne komunikaty z lata
    (nabór do akademików na nowy rok). Daty stron informacyjnych to daty utworzenia, więc ich
    nie liczymy.
    """
    return (chunk.page_type in _KINDS and chunk.published_at is not None
            and (today - chunk.published_at.date()).days > OUTDATED_DAYS)


def outdated_note(cited: Sequence[int], srcs: Sequence[Source]) -> str:
    """Ostrzeżenie dopisywane przed stopką, gdy odpowiedź cytuje źródła z `outdated`.

    Prompt każe modelowi podawać rok takich komunikatów, ale robi to nieregularnie
    (docs/testy.md, 6.14), więc ostrzeżenie dopisuje kod. Pusty tekst, gdy nic starego.
    """
    old = [n for n in sorted(cited) if srcs[n - 1]["outdated"]]
    if not old:
        return ""

    def describe(n: int) -> str:
        s = srcs[n - 1]
        d = datetime.fromisoformat(s["published_at"]).date()
        return f"[{n}] ({_KINDS[s['page_type']]} z {d.day} {_MONTHS[d.month - 1]} {d.year} r.)"

    subject = (f"źródło {describe(old[0])} ma" if len(old) == 1
               else "źródła " + ", ".join(map(describe, old)) + " mają")
    return (f"\n\n{OUTDATED_HEADING} {subject} ponad rok, więc informacje mogą być nieaktualne. "
            "Sprawdź je na us.edu.pl.")


def without_citations(history: Sequence[Message]) -> list[Message]:
    """Historia dla LLM-a bez numerów i stopki: numery z poprzedniej tury znaczą co innego."""
    def clean(text: str) -> str:
        return _ANY_CITATION.sub("", _OUTDATED_NOTE.sub("", _FOOTER.sub("", text))).strip()

    return [{**m, "content": clean(m["content"])} if m["role"] == "assistant" else m for m in history]
