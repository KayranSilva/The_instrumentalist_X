"""Limpeza do texto extraído dos PDFs (funções puras, só biblioteca padrão).

Usado por extract_pdfs.py e testado em tests/test_text_clean.py.
"""
import re
import unicodedata
from collections import Counter
from typing import Dict, List, Optional, Tuple

LIGATURES = {
    "ﬀ": "ff", "ﬁ": "fi", "ﬂ": "fl", "ﬃ": "ffi", "ﬄ": "ffl", "ﬅ": "st", "ﬆ": "st",
}
INVISIBLE = dict.fromkeys(map(ord, "­​‌‍⁠﻿"), None)

# Pronomes que aparecem depois de hífen ("fazê-lo"): o hífen no fim da linha é mantido.
CLITICS = {"o", "a", "os", "as", "lo", "la", "los", "las", "no", "na", "nos", "nas", "me", "te", "se",
           "lhe", "lhes", "vos", "mo", "ma", "to", "ta", "lho", "lha"}

PAGE_NUMBER_LINE = re.compile(
    r"^\s*(?:[-–—]?\s*\d{1,4}\s*[-–—]?|p(?:á|a)g(?:ina)?\.?\s*\d{1,4}(?:\s*(?:de|/)\s*\d{1,4})?|\d{1,4}\s*(?:de|/)\s*\d{1,4})\s*$",
    re.IGNORECASE,
)
DEHYPHEN = re.compile(r"(\w)-\n(\w+)")

MIN_PAGE_CHARS = 80
MAX_BAD_RATIO = 0.05
# Medido nas fontes: prosa tem >= 70 palavras ocupando >= 72% dos caracteres; páginas de partitura/cifra
# têm <= 20 palavras ocupando 15–62%. Sumários (muitas palavras, muitos números) são mantidos.
MIN_WORDS = 15
MIN_WORD_RATIO = 0.65
MANY_WORDS = 60
WORD = re.compile(r"[^\W\d_]{3,}")
VOWEL = re.compile(r"[aeiouyáéíóúâêôãõàü]", re.IGNORECASE)


def normalize(text: str) -> str:
    """NFC, ligaduras, caracteres invisíveis e espaços."""
    text = unicodedata.normalize("NFC", text or "")
    for lig, rep in LIGATURES.items():
        text = text.replace(lig, rep)
    text = text.translate(INVISIBLE)
    # Área de uso privado do Unicode: símbolos de fontes musicais (notas, claves) que não são texto.
    text = re.sub(r"[-]+", "", text)
    text = text.replace("\r\n", "\n").replace("\r", "\n").replace(" ", " ").replace("\t", " ")
    text = re.sub(r"[  -   　]+", " ", text)
    text = "\n".join(line.strip() for line in text.split("\n"))
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def dehyphenate(text: str) -> str:
    """Junta palavras quebradas com hífen no fim da linha, preservando ênclises (fazê-lo)."""

    def join(match: "re.Match[str]") -> str:
        head, tail = match.group(1), match.group(2)
        if tail.lower() in CLITICS:
            return f"{head}-{tail}"
        return f"{head}{tail}"

    return DEHYPHEN.sub(join, text)


def _signature(line: str) -> str:
    # Comparação exata (sem trocar dígitos): linhas como "Exercício 3" / "Exercício 4" são conteúdo.
    # Números de página soltos já saem em strip_page_numbers.
    return re.sub(r"\s+", " ", line.strip().lower())


def strip_repeated_lines(pages: List[str], edge: int = 2, min_pages: int = 4, share: float = 0.5) -> List[str]:
    """Remove cabeçalhos/rodapés: linhas das bordas da página que se repetem em mais de `share` das páginas."""
    if len(pages) < min_pages:
        return pages
    counts: Counter = Counter()
    for page in pages:
        lines = [l for l in page.split("\n") if l.strip()]
        edges = set(_signature(l) for l in lines[:edge] + lines[-edge:])
        counts.update(edges)
    limit = share * len(pages)
    repeated = {sig for sig, n in counts.items() if n > limit and len(sig) <= 120}
    if not repeated:
        return pages
    out = []
    for page in pages:
        lines = page.split("\n")
        non_empty = [i for i, l in enumerate(lines) if l.strip()]
        edge_idx = set(non_empty[:edge] + non_empty[-edge:])
        out.append("\n".join(l for i, l in enumerate(lines) if not (i in edge_idx and _signature(l) in repeated)))
    return out


def strip_page_numbers(text: str) -> str:
    return "\n".join(l for l in text.split("\n") if not PAGE_NUMBER_LINE.match(l))


def page_quality(text: str) -> Tuple[bool, Optional[str]]:
    """(aproveitável, motivo). Páginas ruins ficam fora da base e vão para o relatório."""
    stripped = re.sub(r"\s+", "", text or "")
    if len(stripped) < MIN_PAGE_CHARS:
        return False, "pouco texto (imagem, partitura ou página em branco)"
    bad = stripped.count("�") + 5 * len(re.findall(r"\(cid:\d+\)", text))
    if bad / len(stripped) > MAX_BAD_RATIO:
        return False, "caracteres corrompidos na extração"
    words = [w for w in WORD.findall(text) if VOWEL.search(w)]
    if len(words) >= MANY_WORDS:
        return True, None
    if len(words) < MIN_WORDS:
        return False, "pouco texto (imagem, partitura ou página em branco)"
    if sum(map(len, words)) / len(stripped) < MIN_WORD_RATIO:
        return False, "pouco texto legível (provável cifra, tabela ou partitura)"
    return True, None


def clean_pages(raw_pages: List[str]) -> List[Dict[str, object]]:
    """Pipeline completo: normaliza, remove cabeçalhos/rodapés e números, junta hífens, avalia a página."""
    pages = [normalize(p) for p in raw_pages]
    pages = strip_repeated_lines(pages)
    result = []
    for number, page in enumerate(pages, start=1):
        text = dehyphenate(strip_page_numbers(page))
        text = re.sub(r"\n{3,}", "\n\n", text).strip()
        ok, reason = page_quality(text)
        result.append({"page": number, "text": text if ok else "", "ok": ok, "reason": reason, "chars": len(text)})
    return result


PAGE_MARKER = re.compile(r"^\[\[p\. (\d+)( ignorada)?\]\]$", re.MULTILINE)


def render_pages(pages: List[Dict[str, object]]) -> str:
    """Texto versionado: cada página começa com [[p. N]] (ou [[p. N ignorada]])."""
    parts = []
    for p in pages:
        if p["ok"]:
            parts.append(f"[[p. {p['page']}]]\n{p['text']}")
        else:
            parts.append(f"[[p. {p['page']} ignorada]]")
    return "\n\n".join(parts) + "\n"


def parse_pages(text: str) -> List[Tuple[int, str]]:
    """Inverso de render_pages: [(página, texto)] só das páginas aproveitáveis."""
    out = []
    matches = list(PAGE_MARKER.finditer(text))
    for i, m in enumerate(matches):
        end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
        if m.group(2):
            continue
        body = text[m.end():end].strip()
        if body:
            out.append((int(m.group(1)), body))
    return out
