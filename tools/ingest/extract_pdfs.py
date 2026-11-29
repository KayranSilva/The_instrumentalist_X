"""Extrai o texto dos PDFs de docs/chatbot-fontes/ página por página.

Uso (na raiz do projeto):
    python -m pip install -r tools/requirements-ingest.txt
    python tools/ingest/extract_pdfs.py            # todas as fontes PDF do fontes.json
    python tools/ingest/extract_pdfs.py --only musica-brasileira

Saída:
    docs/chatbot-fontes/texto/<arquivo>.txt   texto limpo com [[p. N]] no início de cada página
    docs/chatbot-fontes/texto/_relatorio.json páginas, caracteres e páginas ignoradas por fonte

Nada aqui usa IA nem GPU: é só leitura de texto. Páginas sem texto aproveitável (imagem,
partitura, escaneada) ficam fora da base e aparecem no relatório; nada é completado.
"""
import argparse
import json
import logging
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from text_clean import clean_pages, render_pages  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
FONTES_DIR = ROOT / "docs" / "chatbot-fontes"
TEXTO_DIR = FONTES_DIR / "texto"
FLAG_SHARE = 0.2


def load_manifest(path: Path):
    data = json.loads(path.read_text(encoding="utf-8"))
    return data["fontes"]


def extract_pdf(path: Path):
    try:
        import pypdf
    except ImportError:
        sys.exit("pypdf não instalado. Rode: python -m pip install -r tools/requirements-ingest.txt")
    logging.getLogger("pypdf").setLevel(logging.ERROR)
    reader = pypdf.PdfReader(str(path), strict=False)
    raw, errors = [], []
    for number, page in enumerate(reader.pages, start=1):
        try:
            raw.append(page.extract_text() or "")
        except Exception as exc:  # página corrompida: segue com as outras
            raw.append("")
            errors.append({"page": number, "erro": type(exc).__name__})
    return raw, errors


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Extrai o texto dos PDFs das fontes do chatbot.")
    parser.add_argument("--fontes", default=str(FONTES_DIR / "fontes.json"))
    parser.add_argument("--only", help="id de uma fonte do fontes.json")
    args = parser.parse_args(argv)

    fontes = [f for f in load_manifest(Path(args.fontes)) if f["tipo"] == "pdf"]
    if args.only:
        fontes = [f for f in fontes if f["id"] == args.only]
        if not fontes:
            print(f"Fonte '{args.only}' não encontrada no fontes.json.")
            return 2

    TEXTO_DIR.mkdir(parents=True, exist_ok=True)
    report_path = TEXTO_DIR / "_relatorio.json"
    report = json.loads(report_path.read_text(encoding="utf-8")) if report_path.exists() and args.only else {}

    failures = 0
    for fonte in fontes:
        pdf = FONTES_DIR / fonte["arquivo"]
        entry = {"titulo": fonte["titulo"]}
        if not pdf.exists():
            entry.update(status="arquivo não encontrado")
            failures += 1
            report[fonte["id"]] = entry
            print(f"[FALTA] {fonte['id']}: arquivo não encontrado")
            continue
        try:
            raw, errors = extract_pdf(pdf)
        except Exception as exc:
            entry.update(status=f"não foi possível ler ({type(exc).__name__})")
            failures += 1
            report[fonte["id"]] = entry
            print(f"[ERRO]  {fonte['id']}: {type(exc).__name__}")
            continue

        pages = clean_pages(raw)
        error_pages = {e["page"] for e in errors}
        for p in pages:
            if p["page"] in error_pages:
                p.update(ok=False, text="", reason="erro ao ler a página")
        out = TEXTO_DIR / (Path(fonte["arquivo"]).stem + ".txt")
        out.write_text(render_pages(pages), encoding="utf-8")

        ignored = [{"pagina": p["page"], "motivo": p["reason"]} for p in pages if not p["ok"]]
        ok_pages = len(pages) - len(ignored)
        share = len(ignored) / len(pages) if pages else 1.0
        entry.update(
            status="ok" if ok_pages else "sem texto aproveitável",
            paginas=len(pages),
            paginas_com_texto=ok_pages,
            paginas_ignoradas=len(ignored),
            caracteres=sum(len(p["text"]) for p in pages),
            sinalizada=share > FLAG_SHARE,
            detalhes_ignoradas=ignored,
        )
        report[fonte["id"]] = entry
        flag = "  <-- conferir" if share > FLAG_SHARE else ""
        print(f"[ok]    {fonte['id']}: {ok_pages}/{len(pages)} páginas, {entry['caracteres']:,} caracteres{flag}")

    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\nRelatório: {report_path.relative_to(ROOT)}")
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
