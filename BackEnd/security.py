"""Proteções HTTP do servidor: cabeçalhos de segurança, CORS restrito,
limite de tentativas por IP e política de senha.

Tudo em memória e só com a biblioteca padrão, como o resto do backend.
"""

import os
import re
import threading
import time
from collections import deque
from typing import Deque, Dict, Optional, Tuple

import supabase_client

# ---------- política de senha ----------

PASSWORD_MIN = 8
PASSWORD_MAX = 72  # limite do bcrypt usado pelo Supabase Auth


def password_problem(password: object) -> Optional[str]:
    """Mensagem de erro para senhas novas (cadastro, troca e redefinição)."""
    if not isinstance(password, str) or len(password) < PASSWORD_MIN:
        return f"A senha deve ter pelo menos {PASSWORD_MIN} caracteres."
    if len(password) > PASSWORD_MAX:
        return f"A senha pode ter no máximo {PASSWORD_MAX} caracteres."
    if not re.search(r"[A-Za-zÀ-ÿ]", password) or not re.search(r"\d", password):
        return "A senha precisa ter letras e números."
    return None


# ---------- cabeçalhos ----------

def _csp() -> str:
    supabase = supabase_client.SUPABASE_URL or ""
    directives = {
        "default-src": "'self'",
        # blob: = módulo do AudioWorklet da prática com microfone.
        "script-src": "'self' blob:",
        "style-src": "'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src": "'self' https://fonts.gstatic.com",
        "img-src": "'self' data: blob: https:",
        "media-src": "'self' blob: https:",
        "connect-src": f"'self' {supabase}".strip(),
        # YouTube/Vimeo e PDFs das aulas.
        "frame-src": "https:",
        "worker-src": "'self' blob:",
        "object-src": "'none'",
        "base-uri": "'self'",
        "form-action": "'self'",
        "frame-ancestors": "'none'",
    }
    return "; ".join(f"{name} {value}" for name, value in directives.items())


CONTENT_SECURITY_POLICY = _csp()

BASE_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "DENY",
    "Cross-Origin-Opener-Policy": "same-origin",
    # Microfone só na própria origem (prática); o resto desligado.
    "Permissions-Policy": "microphone=(self), camera=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
}

HSTS = "max-age=31536000; includeSubDomains"


def trust_proxy() -> bool:
    """Atrás de um proxy (Render, Railway, Nginx…) o IP real vem em X-Forwarded-For."""
    return os.getenv("TRUST_PROXY", "").strip().lower() in {"1", "true", "yes"}


def is_https(headers) -> bool:
    if os.getenv("FORCE_HTTPS", "").strip().lower() in {"1", "true", "yes"}:
        return True
    return trust_proxy() and (headers.get("X-Forwarded-Proto", "") or "").lower() == "https"


def client_ip(handler) -> str:
    if trust_proxy():
        forwarded = (handler.headers.get("X-Forwarded-For", "") or "").split(",")[0].strip()
        if forwarded:
            return forwarded
    return handler.client_address[0]


# ---------- CORS ----------

def allowed_origins() -> set:
    """Origens externas autorizadas (o próprio site é mesma origem e não precisa).

    O app mobile não usa CORS. Para desenvolvimento abrindo o HTML direto do
    disco, inclua "null" em CORS_ALLOWED_ORIGINS.
    """
    raw = os.getenv("CORS_ALLOWED_ORIGINS", "")
    return {item.strip().rstrip("/") for item in raw.split(",") if item.strip()}


def cors_origin(origin: str) -> Optional[str]:
    origin = (origin or "").strip().rstrip("/")
    return origin if origin and origin in allowed_origins() else None


# ---------- limite de tentativas ----------

class RateLimiter:
    """Janela deslizante por chave (ex.: "login:203.0.113.7")."""

    def __init__(self) -> None:
        self._hits: Dict[str, Deque[float]] = {}
        self._lock = threading.Lock()

    def hit(self, key: str, limit: int, window: int) -> Tuple[bool, int]:
        """Registra uma tentativa. Devolve (permitido, segundos até liberar)."""
        now = time.monotonic()
        with self._lock:
            hits = self._hits.setdefault(key, deque())
            while hits and now - hits[0] > window:
                hits.popleft()
            if len(hits) >= limit:
                return False, max(1, int(window - (now - hits[0])) + 1)
            hits.append(now)
            if len(self._hits) > 50_000:  # evita crescer sem limite
                self._hits = {k: v for k, v in self._hits.items() if v and now - v[-1] <= window}
            return True, 0


LIMITER = RateLimiter()

# (tentativas, janela em segundos) por grupo de rotas.
RATE_LIMITS = {
    "api": (300, 60),
    "login": (10, 300),
    "register": (5, 3600),
    "recover": (5, 900),
    "sensitive": (5, 900),  # troca de senha/e-mail, exclusão e exportação de dados
}
