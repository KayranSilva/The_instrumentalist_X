"""Indexa as fontes do chatbot no Supabase (pgvector), usando embeddings da API do NVIDIA NIM.

Uso (na raiz do projeto, depois de rodar extract_pdfs.py e a migration 20261129000000_chatbot_rag.sql):
    python tools/ingest/ingest.py --dry-run        # só conta os trechos, sem rede
    python tools/ingest/ingest.py                  # pede a senha da conta admin (INGEST_ADMIN_EMAIL)
    python tools/ingest/ingest.py --only guia-da-plataforma

Nada pesado roda localmente: o texto já foi extraído e os vetores são gerados pela API remota.
Só trechos novos ou alterados (pelo hash) são enviados ao NIM, para economizar cota.
Grava com o token do próprio admin (o RLS só deixa admins escreverem); nunca usa service_role.
"""
import argparse
import getpass
import json
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(ROOT / "BackEnd"))

import supabase_client  # noqa: E402
from chunking import build_chunks  # noqa: E402
from supabase_client import SupabaseError  # noqa: E402

FONTES_DIR = ROOT / "docs" / "chatbot-fontes"
EMBED_BATCH = 32
UPSERT_BATCH = 50
PAGE = 1000


def load_sources(only=None):
    fontes = json.loads((FONTES_DIR / "fontes.json").read_text(encoding="utf-8"))["fontes"]
    fontes = [f for f in fontes if f.get("ativo")]
    if only:
        fontes = [f for f in fontes if f["id"] == only]
    loaded = []
    for f in fontes:
        if f["tipo"] == "pdf":
            path = FONTES_DIR / "texto" / (Path(f["arquivo"]).stem + ".txt")
        else:
            path = FONTES_DIR / f["arquivo"]
        if not path.exists():
            print(f"[FALTA] {f['id']}: texto não encontrado (rode extract_pdfs.py)")
            continue
        loaded.append((f, build_chunks(f, path.read_text(encoding="utf-8"))))
    return loaded


def login(email: str) -> str:
    password = getpass.getpass(f"Senha da conta admin {email}: ")
    url = f"{supabase_client.SUPABASE_URL}/auth/v1/token?grant_type=password"
    data, _ = supabase_client._request("POST", url, body={"email": email, "password": password})
    token = (data or {}).get("access_token")
    if not token:
        sys.exit("Não foi possível entrar com essa conta.")
    if supabase_client.rpc("is_admin", token) is not True:
        sys.exit("Essa conta não é admin; a base só pode ser gravada por administradores.")
    return token


def existing_hashes(token: str, source_id: str):
    out, offset = {}, 0
    while True:
        rows = supabase_client.rest_select("rag_chunks", token, {
            "select": "chunk_index,content_hash", "source_id": f"eq.{source_id}",
            "order": "chunk_index", "limit": str(PAGE), "offset": str(offset),
        })
        for r in rows:
            out[r["chunk_index"]] = r["content_hash"]
        if len(rows) < PAGE:
            return out
        offset += PAGE


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Indexa as fontes do chatbot no Supabase.")
    parser.add_argument("--dry-run", action="store_true", help="só conta os trechos, sem rede")
    parser.add_argument("--only", help="id de uma fonte do fontes.json")
    parser.add_argument("--email", default=os.getenv("INGEST_ADMIN_EMAIL", ""))
    args = parser.parse_args(argv)

    sources = load_sources(args.only)
    total = sum(len(c) for _, c in sources)
    print(f"{len(sources)} fontes, {total} trechos")
    for fonte, chunks in sources:
        avg = sum(len(c["content"]) for c in chunks) // max(1, len(chunks))
        print(f"  {fonte['id']}: {len(chunks)} trechos (média {avg} caracteres)")
    if args.dry_run:
        print(f"Estimativa: até {-(-total // EMBED_BATCH)} chamadas de embedding (só trechos novos ou alterados são enviados).")
        return 0

    import chat_config
    import nim_client

    if chat_config.CONFIG is None:
        print("Configuração do NIM inválida: " + "; ".join(chat_config.config_errors()))
        return 2
    if not args.email:
        print("Defina INGEST_ADMIN_EMAIL no .env ou use --email.")
        return 2

    token = login(args.email)
    now = datetime.now(timezone.utc).isoformat()
    supabase_client.rest_upsert("rag_sources", token, [
        {"id": f["id"], "titulo": f["titulo"], "autor": f.get("autor", ""), "dominio": f["dominio"], "indexed_at": now}
        for f, _ in sources
    ], on_conflict="id")

    if not args.only:
        manifest_ids = {f["id"] for f, _ in sources}
        for row in supabase_client.rest_select("rag_sources", token, {"select": "id"}):
            if row["id"] not in manifest_ids:
                supabase_client.rest_delete("rag_sources", token, {"id": f"eq.{row['id']}"})
                print(f"  removida da base: {row['id']}")

    sent = 0
    rejected = []
    started = time.monotonic()
    for fonte, chunks in sources:
        known = existing_hashes(token, fonte["id"])
        todo = [c for c in chunks if known.get(c["chunk_index"]) != c["content_hash"]]
        for i in range(0, len(todo), EMBED_BATCH):
            batch = todo[i:i + EMBED_BATCH]
            try:
                pairs = list(zip(batch, nim_client.embed([c["content"] for c in batch], "passage", chat_config.CONFIG, wait_seconds=180)))
                sent += 1
            except nim_client.NimError as error:
                if error.http_code != 422:
                    raise
                # O filtro de conteúdo do NIM recusou algum trecho do lote: tenta um a um e pula só os recusados.
                pairs = []
                for c in batch:
                    try:
                        pairs.append((c, nim_client.embed([c["content"]], "passage", chat_config.CONFIG, wait_seconds=180)[0]))
                    except nim_client.NimError as single:
                        if single.http_code != 422:
                            raise
                        rejected.append((fonte["id"], c["page"], c["chunk_index"]))
                    sent += 1
            rows = [dict(c, embedding=[round(x, 6) for x in v]) for c, v in pairs]
            if not rows:
                continue
            for j in range(0, len(rows), UPSERT_BATCH):
                supabase_client.rest_upsert("rag_chunks", token, rows[j:j + UPSERT_BATCH], on_conflict="source_id,chunk_index")
        supabase_client.rest_delete("rag_chunks", token, {"source_id": f"eq.{fonte['id']}", "chunk_index": f"gte.{len(chunks)}"})
        print(f"[ok] {fonte['id']}: {len(chunks)} trechos ({len(todo)} novos/alterados)")

    print(f"\nChamadas de embedding: {sent} em {time.monotonic() - started:.0f}s")
    if rejected:
        print(f"Trechos recusados pelo filtro de conteúdo do NIM e deixados fora da base ({len(rejected)}):")
        for source_id, page, index in rejected:
            print(f"  - {source_id}, p. {page}, trecho {index}")
    print("Fontes que entraram na base:")
    for fonte, chunks in sources:
        print(f"  - {fonte['titulo']} ({fonte.get('autor', '')}): {len(chunks)} trechos")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except SupabaseError as error:
        print(f"Erro no Supabase: {error.message}")
        raise SystemExit(1)
    except KeyboardInterrupt:
        raise SystemExit(130)
