"""Divide o texto das fontes em trechos (chunks) com metadados. Funções puras, só biblioteca padrão.

- PDFs (texto com [[p. N]]): trechos de ~TARGET caracteres com OVERLAP de sobreposição, cortando em
  parágrafo e depois em frase, sem atravessar páginas (a citação "p. N" fica exata).
- Markdown (guia da plataforma): um trecho por seção "##" (dividido só se a seção for longa).
"""
import hashlib
import re
from typing import Dict, Iterable, List, Optional, Tuple

from text_clean import parse_pages

TARGET = 1200
OVERLAP = 200
MIN_CHARS = 150
MAX_CHARS = 3800  # o banco aceita até 4000

SENTENCE_END = re.compile(r"(?<=[.!?…:;])\s+(?=[\"“(\[]?[A-ZÁÉÍÓÚÂÊÔÃÕÇÀ0-9])")
BULLET = re.compile(r"^(?:[-•●▪◦*Ø]|\d{1,3}[.)]|[a-z][.)])\s+")
NUMBERED_HEADING = re.compile(r"^(?:cap[íi]tulo\s+\w+|parte\s+[ivxlc\d]+|\d{1,2}(?:\.\d{1,2}){0,3}[.)]?\s+\S)", re.IGNORECASE)


def is_heading(line: str) -> bool:
    """Título provável: linha curta toda em maiúsculas, ou 'Capítulo X', 'PARTE II', '2.1 Escalas'."""
    text = line.strip()
    if not 4 <= len(text) <= 80 or text.endswith((",", ";", ".")):
        return False
    letters = [c for c in text if c.isalpha()]
    if len(letters) < 3:
        return False
    if all(not c.islower() for c in letters):
        return True
    return bool(NUMBERED_HEADING.match(text)) and len(text.split()) <= 10 and not text.endswith(".")


def _paragraphs(text: str, section: Optional[str]) -> Tuple[List[Tuple[str, Optional[str]]], Optional[str]]:
    """[(parágrafo, seção vigente)] e a seção ao final do texto. Linhas de um parágrafo são unidas."""
    out: List[Tuple[str, Optional[str]]] = []
    buf: List[str] = []

    def flush():
        if buf:
            out.append((" ".join(buf), section))
            buf.clear()

    for raw in text.split("\n"):
        line = raw.strip()
        if not line:
            flush()
            continue
        if is_heading(line):
            flush()
            section = line[:300]
            out.append((line, section))
            continue
        if BULLET.match(line):
            flush()
        buf.append(line)
    flush()
    return out, section


def _split_long(unit: str) -> List[str]:
    if len(unit) <= TARGET:
        return [unit]
    parts: List[str] = []
    for sentence in SENTENCE_END.split(unit):
        if len(sentence) <= TARGET:
            parts.append(sentence)
            continue
        words, cur = sentence.split(" "), ""
        for w in words:
            if cur and len(cur) + 1 + len(w) > TARGET:
                parts.append(cur)
                cur = w
            else:
                cur = f"{cur} {w}" if cur else w
        if cur:
            parts.append(cur)
    return parts


def _tail(text: str, size: int = OVERLAP) -> str:
    """Últimos ~size caracteres, começando numa frase (ou palavra) inteira."""
    if len(text) <= size:
        return text
    tail = text[-size:]
    m = SENTENCE_END.search(tail)
    if m and m.end() < len(tail) - 40:
        return tail[m.end():]
    space = tail.find(" ")
    return tail[space + 1:] if space != -1 else tail


def pack(units: List[Tuple[str, Optional[str]]]) -> List[Tuple[str, Optional[str]]]:
    """Agrupa unidades (parágrafos/frases) em trechos de até TARGET, com sobreposição."""
    pieces: List[Tuple[str, Optional[str]]] = []
    for text, section in units:
        for part in _split_long(text):
            pieces.append((part, section))

    chunks: List[Tuple[str, Optional[str]]] = []
    cur, cur_section, fresh = "", None, False
    for part, section in pieces:
        if cur and len(cur) + 1 + len(part) > TARGET and fresh:
            chunks.append((cur, cur_section))
            cur = _tail(cur)
            fresh = False
            cur_section = section
        if not cur:
            cur_section = section
        cur = f"{cur}\n{part}" if cur else part
        fresh = True
    if cur and fresh:
        chunks.append((cur, cur_section))

    # Trecho final curto demais: junta ao anterior.
    if len(chunks) >= 2 and len(chunks[-1][0]) < MIN_CHARS:
        last, _ = chunks.pop()
        prev, prev_section = chunks.pop()
        overlap = _tail(prev)
        extra = last[len(overlap):].lstrip() if last.startswith(overlap) else last
        chunks.append((f"{prev}\n{extra}"[:MAX_CHARS], prev_section))
    return [(c[:MAX_CHARS], s) for c, s in chunks]


def chunk_pages(pages: Iterable[Tuple[int, str]]) -> List[Dict[str, object]]:
    """Trechos de um PDF já extraído: [(página, texto)] -> [{page, section, content}]."""
    out: List[Dict[str, object]] = []
    section: Optional[str] = None
    for page, text in pages:
        paragraphs, section_after = _paragraphs(text, section)
        for content, sec in pack(paragraphs):
            out.append({"page": page, "section": sec, "content": content})
        section = section_after
    return out


def chunk_markdown(md: str) -> List[Dict[str, object]]:
    """Um trecho por seção '##'. O texto antes da 1ª seção vira 'Introdução'."""
    sections: List[Tuple[str, str]] = []
    title, buf = "Introdução", []
    for line in md.split("\n"):
        if line.startswith("## "):
            if "".join(buf).strip():
                sections.append((title, "\n".join(buf).strip()))
            title, buf = line[3:].strip(), []
        elif line.startswith("# "):
            continue
        else:
            buf.append(line)
    if "".join(buf).strip():
        sections.append((title, "\n".join(buf).strip()))

    out: List[Dict[str, object]] = []
    for title, body in sections:
        body = re.sub(r"\s*\n\s*", " ", body).strip()
        for content, _ in pack([(f"{title}. {body}", title)]) if len(body) > TARGET else [(f"{title}. {body}", title)]:
            out.append({"page": None, "section": title[:300], "content": content})
    return out


def content_hash(page: Optional[int], section: Optional[str], content: str) -> str:
    return hashlib.sha256(f"{page}|{section}|{content}".encode("utf-8")).hexdigest()


def build_chunks(fonte: Dict[str, object], text: str) -> List[Dict[str, object]]:
    """Trechos prontos para o banco (sem o embedding)."""
    raw = chunk_markdown(text) if fonte["tipo"] == "markdown" else chunk_pages(parse_pages(text))
    out = []
    for i, c in enumerate(raw):
        out.append({
            "source_id": fonte["id"],
            "dominio": fonte["dominio"],
            "page": c["page"],
            "section": c["section"],
            "chunk_index": i,
            "content": c["content"],
            "content_hash": content_hash(c["page"], c["section"], c["content"]),
        })
    return out
