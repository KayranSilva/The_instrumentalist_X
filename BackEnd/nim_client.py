"""Cliente mínimo da API do NVIDIA NIM (compatível com OpenAI), só com a biblioteca padrão.

- embed(): vetores dos textos (input_type "passage" na ingestão, "query" na pergunta).
- rerank(): nota de relevância (logit) de cada trecho para a pergunta.
- chat(): resposta do modelo de linguagem.

Um limitador global (token bucket) mantém o total de chamadas abaixo do limite do trial
(NIM_GLOBAL_RPM). Erros viram NimError com mensagem genérica: nada de URL, modelo ou chave.
"""
import json
import threading
import time
from typing import Any, Dict, List, Optional, Sequence, Tuple
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

RETRY_STATUS = {429, 500, 502, 503, 504}
MAX_RETRIES = 2
# O rerank do trial às vezes leva ~50 s para "acordar": desiste cedo e o chatbot
# segue com a ordem da busca vetorial, em vez de deixar o aluno esperando.
RERANK_TIMEOUT_SECONDS = 12
TIMEOUT_SECONDS = 30


class NimError(Exception):
    def __init__(self, message: str = "O assistente está indisponível no momento. Tente de novo em instantes.", status: int = 503,
                 http_code: int = 0):
        super().__init__(message)
        self.message = message
        self.status = status
        self.http_code = http_code  # código devolvido pelo NIM (ex.: 422 = recusado pelo filtro de conteúdo)


class RateLimiter:
    """Token bucket thread-safe: até `per_minute` chamadas por minuto."""

    def __init__(self, per_minute: int):
        self.capacity = float(per_minute)
        self.tokens = float(per_minute)
        self.rate = per_minute / 60.0
        self.updated = time.monotonic()
        self.lock = threading.Lock()

    def acquire(self, wait_seconds: float = 10.0) -> bool:
        deadline = time.monotonic() + wait_seconds
        while True:
            with self.lock:
                now = time.monotonic()
                self.tokens = min(self.capacity, self.tokens + (now - self.updated) * self.rate)
                self.updated = now
                if self.tokens >= 1:
                    self.tokens -= 1
                    return True
                missing = (1 - self.tokens) / self.rate
            if time.monotonic() + missing > deadline:
                return False
            time.sleep(min(missing, 1.0))


_limiters: Dict[int, RateLimiter] = {}
_limiters_lock = threading.Lock()


def _limiter(per_minute: int) -> RateLimiter:
    with _limiters_lock:
        if per_minute not in _limiters:
            _limiters[per_minute] = RateLimiter(per_minute)
        return _limiters[per_minute]


def _post(url: str, body: Dict[str, Any], config, wait_seconds: float = 10.0,
          timeout: float = TIMEOUT_SECONDS, retries: int = MAX_RETRIES) -> Dict[str, Any]:
    data = json.dumps(body).encode("utf-8")
    headers = {
        "Authorization": f"Bearer {config.api_key}",
        "Content-Type": "application/json",
        "Accept": "application/json",
    }
    limiter = _limiter(config.global_rpm)
    for attempt in range(retries + 1):
        if not limiter.acquire(wait_seconds):
            raise NimError("Muitas pessoas estão usando o assistente agora. Tente de novo em instantes.", 503)
        try:
            with urlopen(Request(url, data=data, headers=headers, method="POST"), timeout=timeout) as response:
                return json.loads(response.read().decode("utf-8"))
        except HTTPError as error:
            if error.code in RETRY_STATUS and attempt < retries:
                retry_after = error.headers.get("Retry-After") if error.headers else None
                try:
                    delay = min(float(retry_after), 5.0) if retry_after else 1.5 * (attempt + 1)
                except ValueError:
                    delay = 1.5 * (attempt + 1)
                time.sleep(delay)
                continue
            raise NimError(status=503 if error.code >= 500 or error.code == 429 else 502, http_code=error.code) from error
        except (URLError, TimeoutError, json.JSONDecodeError) as error:
            if attempt < retries:
                time.sleep(1.5 * (attempt + 1))
                continue
            raise NimError() from error
    raise NimError()


def embed(texts: Sequence[str], input_type: str, config, wait_seconds: float = 10.0) -> List[List[float]]:
    if input_type not in ("query", "passage"):
        raise ValueError("input_type deve ser 'query' ou 'passage'")
    result = _post(f"{config.base_url}/embeddings", {
        "model": config.embed_model,
        "input": list(texts),
        "input_type": input_type,
        "encoding_format": "float",
        "dimensions": config.embed_dimensions,
        "truncate": "END",
    }, config, wait_seconds)
    items = sorted(result.get("data", []), key=lambda d: d.get("index", 0))
    vectors = [item.get("embedding") for item in items]
    if len(vectors) != len(texts) or any(not v or len(v) != config.embed_dimensions for v in vectors):
        raise NimError()
    return vectors


def rerank(query: str, passages: Sequence[str], config) -> List[Tuple[int, float]]:
    """[(índice do trecho, logit)], do mais relevante para o menos."""
    if not passages:
        return []
    result = _post(config.rerank_url, {
        "model": config.rerank_model,
        "query": {"text": query},
        "passages": [{"text": p} for p in passages],
        "truncate": "END",
    }, config, timeout=RERANK_TIMEOUT_SECONDS, retries=0)
    rankings = result.get("rankings")
    if not isinstance(rankings, list):
        raise NimError()
    out = [(int(r["index"]), float(r["logit"])) for r in rankings if 0 <= int(r.get("index", -1)) < len(passages)]
    return sorted(out, key=lambda pair: pair[1], reverse=True)


def chat(messages: List[Dict[str, str]], config, max_tokens: int = 450) -> str:
    result = _post(f"{config.base_url}/chat/completions", {
        "model": config.chat_model,
        "messages": messages,
        "temperature": 0.1,
        "top_p": 0.7,
        "max_tokens": max_tokens,
        "seed": 7,
        "stream": False,
    }, config)
    try:
        content: Optional[str] = result["choices"][0]["message"].get("content")
    except (KeyError, IndexError, TypeError, AttributeError) as error:
        raise NimError() from error
    if not content or not content.strip():
        raise NimError()
    return content.strip()
