"""Configuração do chatbot (beta), lida do .env e validada na inicialização.

As mensagens de erro citam o NOME da variável, nunca o valor: a chave da NVIDIA não aparece em log.
Se a configuração estiver inválida, o site continua funcionando e a rota /chat responde 503.
"""
import os
import re
from dataclasses import dataclass
from typing import List, Optional
from urllib.parse import urlparse

import supabase_client  # noqa: F401  (carrega o .env)


@dataclass(frozen=True)
class ChatConfig:
    api_key: str
    base_url: str
    chat_model: str
    embed_model: str
    embed_dimensions: int
    rerank_model: str
    rerank_url: str
    daily_limit: int
    per_minute: int
    global_rpm: int
    min_rerank_score: float


DEFAULTS = {
    "NIM_BASE_URL": "https://integrate.api.nvidia.com/v1",
    "NIM_CHAT_MODEL": "nvidia/nemotron-3.5-bolt-e4b",
    "NIM_EMBED_MODEL": "nvidia/nemotron-3.5-embed-1b",
    "NIM_EMBED_DIMENSIONS": "1024",
    "NIM_RERANK_MODEL": "nvidia/nemotron-3.5-rerank-8b",
    "NIM_RERANK_URL": "https://ai.api.nvidia.com/v1/retrieval/nvidia/nemotron-3.5-rerank-8b/reranking",
    "CHAT_DAILY_LIMIT": "20",
    "CHAT_PER_MINUTE": "5",
    "NIM_GLOBAL_RPM": "30",
    "RAG_MIN_RERANK_SCORE": "-2.5",
}
MODEL_RE = re.compile(r"^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$")
EMBED_DIMENSIONS_DB = 1024  # vector(1024) na migration 20261129000000_chatbot_rag.sql


def _get(name: str, env) -> str:
    return (env.get(name) or DEFAULTS.get(name, "")).strip()


def _https(name: str, value: str, errors: List[str]) -> str:
    parsed = urlparse(value)
    if parsed.scheme != "https" or not parsed.netloc:
        errors.append(f"{name} precisa ser uma URL https.")
    return value.rstrip("/")


def _int(name: str, value: str, low: int, high: int, errors: List[str]) -> int:
    try:
        number = int(value)
    except ValueError:
        errors.append(f"{name} precisa ser um número inteiro.")
        return low
    if not low <= number <= high:
        errors.append(f"{name} precisa estar entre {low} e {high}.")
    return number


def load(env=None):
    """(ChatConfig | None, [erros])."""
    env = os.environ if env is None else env
    errors: List[str] = []

    api_key = _get("NVIDIA_API_KEY", env)
    if not api_key:
        errors.append("NVIDIA_API_KEY não definida.")
    elif not re.fullmatch(r"nvapi-[A-Za-z0-9_-]{20,}", api_key):
        errors.append("NVIDIA_API_KEY em formato inesperado (deve começar com nvapi-).")

    models = {}
    for name in ("NIM_CHAT_MODEL", "NIM_EMBED_MODEL", "NIM_RERANK_MODEL"):
        models[name] = _get(name, env)
        if not MODEL_RE.match(models[name]):
            errors.append(f"{name} inválido (formato esperado: fornecedor/modelo).")

    dims = _int("NIM_EMBED_DIMENSIONS", _get("NIM_EMBED_DIMENSIONS", env), 1, 4096, errors)
    if dims != EMBED_DIMENSIONS_DB:
        errors.append(f"NIM_EMBED_DIMENSIONS precisa ser {EMBED_DIMENSIONS_DB} (igual ao vector da migration).")

    try:
        score = float(_get("RAG_MIN_RERANK_SCORE", env))
    except ValueError:
        errors.append("RAG_MIN_RERANK_SCORE precisa ser um número.")
        score = 0.0

    config = ChatConfig(
        api_key=api_key,
        base_url=_https("NIM_BASE_URL", _get("NIM_BASE_URL", env), errors),
        chat_model=models["NIM_CHAT_MODEL"],
        embed_model=models["NIM_EMBED_MODEL"],
        embed_dimensions=dims,
        rerank_model=models["NIM_RERANK_MODEL"],
        rerank_url=_https("NIM_RERANK_URL", _get("NIM_RERANK_URL", env), errors),
        daily_limit=_int("CHAT_DAILY_LIMIT", _get("CHAT_DAILY_LIMIT", env), 1, 200, errors),
        per_minute=_int("CHAT_PER_MINUTE", _get("CHAT_PER_MINUTE", env), 1, 30, errors),
        global_rpm=_int("NIM_GLOBAL_RPM", _get("NIM_GLOBAL_RPM", env), 1, 40, errors),
        min_rerank_score=score,
    )
    return (None if errors else config), errors


CONFIG: Optional[ChatConfig]
CONFIG, ERRORS = load()


def config_errors() -> List[str]:
    return list(ERRORS)
