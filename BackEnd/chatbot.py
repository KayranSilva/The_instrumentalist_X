"""Orquestração do chatbot: proteções -> cota -> cache -> busca -> rerank -> modelo -> validação.

O modelo só é chamado quando há trechos relevantes; sem eles, a resposta é o "não encontrei".
As fontes mostradas ao aluno são montadas aqui, a partir dos trechos, nunca do texto do modelo.
"""
import hashlib
import secrets
import threading
import time
from collections import OrderedDict
from typing import Any, Dict, List, Optional

import chat_guardrails as guard
import nim_client
import rag_store
from chat_prompt import build_messages, system_prompt
from nim_client import NimError
from supabase_client import SupabaseError

TOP_K = 20
MAX_SOURCES = 5
FALLBACK_SOURCES = 3
CACHE_SIZE = 500
CACHE_TTL_SECONDS = 24 * 3600


class ChatError(Exception):
    def __init__(self, message: str, status: int):
        super().__init__(message)
        self.message = message
        self.status = status


class TTLCache:
    def __init__(self, size: int = CACHE_SIZE, ttl: float = CACHE_TTL_SECONDS):
        self.size, self.ttl = size, ttl
        self.data: "OrderedDict[str, tuple]" = OrderedDict()
        self.lock = threading.Lock()

    def get(self, key: str) -> Optional[Any]:
        with self.lock:
            item = self.data.get(key)
            if not item:
                return None
            if time.monotonic() - item[0] > self.ttl:
                del self.data[key]
                return None
            self.data.move_to_end(key)
            return item[1]

    def set(self, key: str, value: Any) -> None:
        with self.lock:
            self.data[key] = (time.monotonic(), value)
            self.data.move_to_end(key)
            while len(self.data) > self.size:
                self.data.popitem(last=False)


def _source_label(chunk: Dict[str, Any]) -> Dict[str, Any]:
    out = {"titulo": chunk.get("titulo") or "", "autor": chunk.get("autor") or ""}
    if chunk.get("page"):
        out["pagina"] = chunk["page"]
    elif chunk.get("section"):
        out["secao"] = chunk["section"]
    return out


class Chatbot:
    def __init__(self, config, nim=nim_client, store=rag_store, canary: Optional[str] = None):
        self.config = config
        self.nim = nim
        self.store = store
        self.canary = canary or secrets.token_hex(8)
        self.system_prompt = system_prompt(self.canary)
        self.answers = TTLCache()
        self.vectors = TTLCache()

    def _fixed(self, kind: str, answer: str, remaining: Optional[int] = None) -> Dict[str, Any]:
        return {"kind": kind, "answer": answer, "sources": [], "remaining": remaining}

    def answer(self, token: str, question: Any, history: Any = None) -> Dict[str, Any]:
        text, error = guard.sanitize_question(question)
        if error:
            raise ChatError(error, 400)
        hist = guard.sanitize_history(history)

        # Proteções sem custo: não gastam cota nem chamam o serviço externo.
        if guard.detect_crisis(text):
            return self._fixed("crise", guard.CRISIS_ANSWER)
        if guard.detect_injection(text):
            return self._fixed("recusa", guard.INJECTION_ANSWER)
        if guard.detect_technical(text):
            return self._fixed("recusa", guard.TECHNICAL_ANSWER)

        try:
            quota = self.store.consume_quota(token, self.config.daily_limit, self.config.per_minute)
        except SupabaseError as err:
            if err.status == 401:  # token expirado: o front renova a sessão e reenvia
                raise ChatError("Sessão expirada. Faça login novamente.", 401) from err
            raise ChatError("Não foi possível verificar seu limite de uso agora. Tente de novo.", 503) from err
        remaining = quota.get("remaining")
        if not quota.get("allowed"):
            if quota.get("reason") == "minute":
                raise ChatError("Você enviou muitas mensagens seguidas. Espere um minuto e tente de novo.", 429)
            raise ChatError("Você atingiu o limite de mensagens de hoje. Volte amanhã!", 429)

        clean = guard.scrub_pii(text)
        hist = [{"role": h["role"], "content": guard.scrub_pii(h["content"])} for h in hist]
        cache_key = None
        if not hist:
            cache_key = hashlib.sha256(guard.fold(clean).encode("utf-8")).hexdigest()
            cached = self.answers.get(cache_key)
            if cached:
                return dict(cached, remaining=remaining, cached=True)

        previous = next((h["content"] for h in reversed(hist) if h["role"] == "user"), None)
        retrieval = f"{previous}\n{clean}" if previous else clean
        try:
            result = self._grounded_answer(token, clean, retrieval, previous, hist)
        except NimError as err:
            raise ChatError(err.message, 503) from err
        except SupabaseError as err:
            raise ChatError("Não foi possível consultar a base de conhecimento agora. Tente de novo.", 503) from err

        if cache_key and result["kind"] in ("resposta", "nao_encontrado"):
            self.answers.set(cache_key, result)
        return dict(result, remaining=remaining)

    def _grounded_answer(self, token, question, retrieval, previous, hist) -> Dict[str, Any]:
        vkey = hashlib.sha256(guard.fold(retrieval).encode("utf-8")).hexdigest()
        vector = self.vectors.get(vkey)
        if vector is None:
            vector = self.nim.embed([retrieval], "query", self.config)[0]
            self.vectors.set(vkey, vector)

        rows = self.store.match_chunks(token, vector, guard.route_domains(question, previous), TOP_K)
        if not rows:
            return self._fixed("nao_encontrado", guard.NOT_FOUND)
        try:
            ranked = self.nim.rerank(retrieval, [r["content"] for r in rows], self.config)
            selected = [rows[i] for i, score in ranked if score >= self.config.min_rerank_score][:MAX_SOURCES]
        except NimError:
            # Rerank lento ou fora do ar: usa os trechos mais parecidos da busca vetorial
            # (já vêm ordenados). A checagem de citação abaixo continua valendo.
            selected = rows[:FALLBACK_SOURCES]
        if not selected:
            return self._fixed("nao_encontrado", guard.NOT_FOUND)

        raw = self.nim.chat(build_messages(question, hist, selected, self.canary), self.config)
        checked = guard.validate_answer(raw, len(selected), self.canary, self.system_prompt)
        if checked["kind"] != "resposta":
            return self._fixed("nao_encontrado", guard.NOT_FOUND)
        sources = [dict(_source_label(selected[n - 1]), id=f"F{n}") for n in sorted(checked["cited"])]
        return {"kind": "resposta", "answer": checked["answer"], "sources": sources, "remaining": None}


MAX_CHAT_BODY = 16 * 1024


def handle_chat(token: str, payload: Dict[str, Any]):
    """Rota POST /chat -> (resposta JSON, status HTTP). Nada da conversa é gravado nem registrado em log."""
    bot = get_bot()
    if bot is None:
        return {"success": False, "message": "O assistente está indisponível no momento."}, 503
    try:
        result = bot.answer(token, payload.get("question"), payload.get("history"))
    except ChatError as err:
        return {"success": False, "message": err.message}, err.status
    except Exception:  # nunca devolve detalhes internos ao aluno
        return {"success": False, "message": "O assistente está indisponível no momento."}, 503
    return dict(result, success=True), 200


_bot: Optional[Chatbot] = None
_bot_lock = threading.Lock()


def get_bot() -> Optional[Chatbot]:
    """Instância única, criada na primeira mensagem; None se a configuração for inválida."""
    global _bot
    import chat_config

    if chat_config.CONFIG is None:
        return None
    with _bot_lock:
        if _bot is None:
            _bot = Chatbot(chat_config.CONFIG)
        return _bot
