"""Servidor HTTP da plataforma: serve o FrontEnd/ e a API usada pelo site e
pelo app. Só biblioteca padrão.

Rotas: veja a tabela ROUTES abaixo. Cada rota diz o método, o caminho
(texto exato ou regex), se exige sessão e o grupo de limite de tentativas.

Como rodar:  python BackEnd/server.py   (porta 8001 ou $PORT)
"""

import json
import mimetypes
import os
import re
import traceback
from dataclasses import dataclass
from email import policy
from email.parser import BytesParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Pattern, Tuple, Union
from urllib.parse import parse_qs, urlparse

import account
import auth
import chatbot
import community as community_api
import payment_gateway as payments_api
import plans as plans_api
import privacy
import security
import supabase_client
import users
from content import MAX_UPLOAD_MB, create_content, delete_content, is_uuid, list_content, list_teachers, update_content
from exercise import delete_exercise, get_exercise, record_practice, save_exercise
from homepage import complete_content, get_homepage_data
from supabase_client import bearer_token_from_header

Response = Tuple[Dict[str, object], int]


# ---------- tabela de rotas ----------

@dataclass
class Request:
    token: str
    payload: Dict[str, Any]
    upload: Optional[Tuple[str, bytes]]
    query: Dict[str, List[str]]
    params: Tuple[str, ...]
    headers: Any

    def arg(self, name: str, default: str = "") -> str:
        return self.query.get(name, [default])[0]


@dataclass
class Route:
    method: str
    path: Union[str, Pattern[str]]
    handler: Callable[[Request], Response]
    auth: bool = True
    limit: Optional[str] = None  # grupo em security.RATE_LIMITS
    max_body: Optional[int] = None  # recusa corpos maiores antes de ler

    def matches_path(self, route: str) -> Optional[Tuple[str, ...]]:
        if isinstance(self.path, str):
            return () if route == self.path else None
        found = self.path.fullmatch(route)
        return found.groups() if found else None


def _status_from_body(result: Dict[str, Any]) -> Response:
    """homepage.py devolve o status dentro do próprio dicionário."""
    return result, 200 if result.get("success") else int(result.pop("status", 500) or 500)


def _complete(req: Request) -> Response:
    content_id = req.params[0]
    if not is_uuid(content_id):
        return {"success": False, "message": "Conteúdo não encontrado."}, 404
    return _status_from_body(complete_content(req.token, content_id))


def _mp_webhook(req: Request) -> Response:
    data_id = req.arg("data.id") or str((req.payload.get("data") or {}).get("id") or "")
    return payments_api.handle_mp_webhook(
        req.headers.get("x-signature", ""), req.headers.get("x-request-id", ""), data_id, req.payload,
    )


def _register(req: Request) -> Response:
    p = req.payload
    return auth.register_user(
        p.get("name", ""), p.get("email", ""), p.get("password", ""), p.get("instrument_slug", ""),
        auth.safe_redirect(p.get("redirect_to")), p.get("accepted_terms"), str(p.get("source") or "web"),
    )


ID = r"([^/]+)"

ROUTES: List[Route] = [
    # --- públicas ---
    Route("GET", "/instruments", lambda r: auth.list_instruments(), auth=False),
    Route("POST", "/register", _register, auth=False, limit="register"),
    Route("POST", "/login", lambda r: auth.authenticate_user(r.payload.get("email", ""), r.payload.get("password", "")),
          auth=False, limit="login"),
    Route("POST", "/recover", lambda r: auth.recover_account(r.payload.get("email", ""), auth.safe_redirect(r.payload.get("redirect_to"))),
          auth=False, limit="recover"),
    Route("POST", "/refresh", lambda r: auth.refresh_tokens(r.payload.get("refresh_token", "")), auth=False, limit="login"),
    Route("POST", "/payments/webhook/bb", lambda r: payments_api.handle_bb_webhook(r.arg("key"), r.payload), auth=False),
    Route("POST", "/payments/webhook/mp", _mp_webhook, auth=False),

    # --- sessão e conta ---
    Route("GET", "/me", lambda r: auth.current_user(r.token)),
    Route("POST", "/logout", lambda r: auth.logout(r.token)),
    Route("POST", "/password", lambda r: auth.update_password(r.token, r.payload.get("password", "")), limit="sensitive"),
    Route("POST", "/profile/instrument", lambda r: auth.set_primary_instrument(r.token, r.payload.get("instrument_slug", ""))),
    Route("GET", "/me/account", lambda r: account.get_my_account(r.token)),
    Route("POST", "/me/profile", lambda r: account.update_my_profile(r.token, r.payload)),
    Route("POST", "/me/password", lambda r: account.change_my_password(r.token, r.payload), limit="sensitive"),
    Route("POST", "/me/email", lambda r: account.change_my_email(r.token, r.payload), limit="sensitive"),

    # --- privacidade (LGPD) ---
    Route("GET", "/me/consents", lambda r: privacy.consent_status(r.token)),
    Route("POST", "/me/consents", lambda r: privacy.accept_consents(r.token, r.payload)),
    Route("GET", "/me/export", lambda r: privacy.export_my_data(r.token), limit="sensitive"),
    Route("POST", "/me/delete", lambda r: privacy.delete_my_account(r.token, r.payload), limit="sensitive"),

    # --- aulas, progresso e prática ---
    Route("POST", "/homepage", lambda r: _status_from_body(get_homepage_data(r.token))),
    Route("POST", re.compile(rf"/content/{ID}/complete"), _complete),
    Route("POST", re.compile(rf"/content/{ID}/practice"), lambda r: record_practice(r.token, r.params[0], r.payload)),
    Route("GET", re.compile(rf"/content/{ID}/exercise"), lambda r: get_exercise(r.token, r.params[0])),

    # --- comunidade ---
    Route("GET", "/community", lambda r: community_api.dashboard(r.token)),
    Route("GET", "/community/profile", lambda r: community_api.user_profile(r.token, r.arg("id"))),
    Route("POST", "/community/posts", lambda r: community_api.create_post(r.token, r.payload)),
    Route("POST", "/community/follow", lambda r: community_api.follow(r.token, r.payload)),
    Route("POST", "/community/comments", lambda r: community_api.create_comment(r.token, r.payload)),
    Route("POST", "/community/likes", lambda r: community_api.toggle_like(r.token, r.payload)),
    Route("POST", "/community/groups", lambda r: community_api.create_group(r.token, r.payload)),
    Route("POST", "/community/groups/join", lambda r: community_api.join_group(r.token, r.payload)),
    Route("POST", "/community/groups/posts", lambda r: community_api.create_group_post(r.token, r.payload)),
    Route("POST", "/community/announcements", lambda r: community_api.create_announcement(r.token, r.payload)),

    # --- assistente (SAC) ---
    Route("POST", "/chat", lambda r: chatbot.handle_chat(r.token, r.payload), max_body=chatbot.MAX_CHAT_BODY),

    # --- planos e pagamentos ---
    Route("GET", "/plans", lambda r: plans_api.list_active_plans(r.token)),
    Route("POST", "/plans/purchase", lambda r: payments_api.create_purchase(r.token, r.payload)),
    Route("GET", re.compile(rf"/payments/{ID}"), lambda r: payments_api.payment_status(r.token, r.params[0])),
    Route("GET", "/my/subscriptions", lambda r: plans_api.my_subscriptions(r.token)),
    Route("GET", "/my/payments", lambda r: plans_api.my_payments(r.token)),
    Route("POST", "/my/subscriptions/cancel", lambda r: plans_api.cancel_my_subscription(r.token, r.payload)),

    # --- painel (professores e administradores) ---
    Route("GET", "/admin/content", lambda r: list_content(r.token)),
    Route("POST", "/admin/content", lambda r: create_content(r.token, r.payload, r.upload)),
    Route("PUT", re.compile(rf"/admin/content/{ID}/exercise"), lambda r: save_exercise(r.token, r.params[0], r.payload, r.upload)),
    Route("DELETE", re.compile(rf"/admin/content/{ID}/exercise"), lambda r: delete_exercise(r.token, r.params[0])),
    Route("PATCH", re.compile(rf"/admin/content/{ID}"), lambda r: update_content(r.token, r.params[0], r.payload, r.upload)),
    Route("DELETE", re.compile(rf"/admin/content/{ID}"), lambda r: delete_content(r.token, r.params[0])),
    Route("GET", "/admin/teachers", lambda r: list_teachers(r.token)),
    Route("GET", "/admin/users", lambda r: users.admin_list_users(r.token)),
    Route("POST", re.compile(rf"/admin/users/{ID}/role"),
          lambda r: users.admin_set_role(r.token, r.params[0], str(r.payload.get("role", "")))),
    Route("GET", "/admin/plans", lambda r: plans_api.admin_list_plans(r.token)),
    Route("POST", "/admin/plans", lambda r: plans_api.create_plan(r.token, r.payload)),
    Route("PATCH", re.compile(rf"/admin/plans/{ID}"), lambda r: plans_api.update_plan(r.token, r.params[0], r.payload)),
    Route("GET", "/admin/subscriptions", lambda r: plans_api.admin_list_subscriptions(r.token)),
    Route("GET", "/admin/payments", lambda r: plans_api.admin_list_payments(r.token)),
]


def find_route(method: str, route: str) -> Tuple[Optional[Route], Tuple[str, ...], bool]:
    """Devolve (rota, parâmetros, o caminho existe com outro método)."""
    other_method = False
    for item in ROUTES:
        params = item.matches_path(route)
        if params is None:
            continue
        if item.method == method:
            return item, params, True
        other_method = True
    return None, (), other_method


# ---------- servidor ----------

class RequestHandler(BaseHTTPRequestHandler):
    """Serve o frontend estático e a API usada por ele."""

    FRONTEND_DIR = Path(__file__).resolve().parent.parent / "FrontEnd"
    STATIC_TYPES = {
        ".html": "text/html; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".js": "application/javascript; charset=utf-8",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".svg": "image/svg+xml",
        ".ico": "image/x-icon",
    }
    # Folga para os campos de texto do formulário além do arquivo em si.
    MAX_BODY_SIZE = (MAX_UPLOAD_MB + 1) * 1024 * 1024
    ALLOWED_METHODS = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
    # Não anuncia a versão do Python no cabeçalho Server.
    server_version = "TheInstrumentalist"
    sys_version = ""

    # ---------- utilitários ----------

    def _route(self) -> str:
        return urlparse(self.path).path.rstrip("/") or "/"

    def _common_headers(self) -> None:
        for name, value in security.BASE_HEADERS.items():
            self.send_header(name, value)
        if security.is_https(self.headers):
            self.send_header("Strict-Transport-Security", security.HSTS)
        origin = security.cors_origin(self.headers.get("Origin", ""))
        if origin:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Methods", self.ALLOWED_METHODS)
            self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
            self.send_header("Access-Control-Max-Age", "600")
        self.send_header("Vary", "Origin")

    def _send_json(self, response: Dict[str, object], status: int = 200, extra: Optional[Dict[str, str]] = None) -> None:
        body = json.dumps(response, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self._common_headers()
        for name, value in (extra or {}).items():
            self.send_header(name, value)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _bearer_token(self) -> str:
        return bearer_token_from_header(self.headers.get("Authorization", ""))

    def _rate_limited(self, group: str) -> bool:
        """Responde 429 e devolve True quando o IP passou do limite do grupo."""
        limit, window = security.RATE_LIMITS[group]
        allowed, retry = security.LIMITER.hit(f"{group}:{security.client_ip(self)}", limit, window)
        if allowed:
            return False
        self.close_connection = True
        self._send_json(
            {"success": False, "message": "Muitas tentativas. Aguarde alguns minutos e tente de novo."},
            429, {"Retry-After": str(retry)},
        )
        return True

    def _read_request_body(self) -> Optional[bytes]:
        """Lê o corpo respeitando o limite de tamanho.

        Retorna None quando a resposta já foi enviada ao cliente.
        """
        transfer_encoding = self.headers.get("Transfer-Encoding", "").lower()

        if transfer_encoding == "chunked":
            chunks: list[bytes] = []
            total = 0

            while True:
                size_line = self.rfile.readline()

                # EOF inesperado: sem isso, readline() retornando b""
                # provocaria um loop infinito.
                if size_line == b"":
                    self._send_bad_request("Corpo chunked incompleto.")
                    return None

                size_line = size_line.strip()
                if not size_line:
                    continue

                raw_size = size_line.split(b";", 1)[0].strip()

                try:
                    size = int(raw_size, 16)
                except ValueError:
                    self._send_bad_request("Tamanho de chunk inválido.")
                    return None

                if size < 0:
                    self._send_bad_request("Tamanho de chunk inválido.")
                    return None

                if size == 0:
                    # Lê os trailers até a linha vazia.
                    while True:
                        trailer = self.rfile.readline()
                        if trailer == b"":
                            self._send_bad_request("Trailer chunked incompleto.")
                            return None
                        if trailer in {b"\r\n", b"\n"}:
                            break
                    return b"".join(chunks)

                total += size
                if total > self.MAX_BODY_SIZE:
                    self._send_too_large()
                    return None

                chunk = self.rfile.read(size)
                if len(chunk) != size:
                    self._send_bad_request("Corpo da requisição incompleto.")
                    return None

                terminator = self.rfile.read(2)
                if terminator != b"\r\n":
                    self._send_bad_request("Separador de chunk inválido.")
                    return None

                chunks.append(chunk)

        content_length_header = self.headers.get("Content-Length", "0") or "0"

        try:
            content_length = int(content_length_header)
        except ValueError:
            self._send_bad_request("Content-Length inválido.")
            return None

        if content_length < 0:
            self._send_bad_request("Content-Length inválido.")
            return None

        if content_length > self.MAX_BODY_SIZE:
            self._send_too_large()
            return None

        body = self.rfile.read(content_length)

        if len(body) != content_length:
            self._send_bad_request("Corpo da requisição incompleto.")
            return None

        return body

    def _send_too_large(self) -> None:
        self.close_connection = True
        self._send_json({"success": False, "message": f"O arquivo excede o limite de {MAX_UPLOAD_MB} MB."}, 413)

    def _send_bad_request(self, message: str = "Requisição inválida.") -> None:
        self.close_connection = True
        self._send_json(
            {
                "success": False,
                "message": message,
            },
            400,
        )

    def _parse_body(self) -> Optional[Tuple[Dict[str, Any], Optional[Tuple[str, bytes]]]]:
        raw_body = self._read_request_body()
        if raw_body is None:
            return None
        content_type = self.headers.get("Content-Type", "")
        upload = None
        payload: Dict[str, Any] = {}
        if content_type.startswith("multipart/form-data"):
            message = BytesParser(policy=policy.default).parsebytes(
                b"Content-Type: " + content_type.encode() + b"\r\n\r\n" + raw_body
            )
            for part in message.iter_parts():
                name = part.get_param("name", header="content-disposition")
                if name == "resource":
                    data = part.get_payload(decode=True) or b""
                    if part.get_filename() and data:
                        upload = (part.get_filename(), data)
                elif name:
                    raw_value = part.get_payload(decode=True) or b""
                    payload[name] = raw_value.decode(part.get_content_charset() or "utf-8", errors="replace")
        elif raw_body:
            try:
                parsed = json.loads(raw_body.decode("utf-8"))
                payload = parsed if isinstance(parsed, dict) else {}
            except (UnicodeDecodeError, json.JSONDecodeError):
                payload = {}
        return payload, upload

    def _serve_static(self, route: str) -> None:
        relative_path = "index.html" if route == "/" else route.lstrip("/")
        file_path = (self.FRONTEND_DIR / relative_path).resolve()
        if (
            self.FRONTEND_DIR not in file_path.parents
            or file_path.suffix not in self.STATIC_TYPES
            or file_path.name.startswith(".")
            or not file_path.is_file()
        ):
            self._send_json({"success": False, "message": "Página não encontrada."}, 404)
            return
        body = file_path.read_bytes()
        self.send_response(200)
        self.send_header(
            "Content-Type",
            self.STATIC_TYPES.get(file_path.suffix, mimetypes.guess_type(str(file_path))[0] or "application/octet-stream"),
        )
        # HTML/JS/CSS mudam a cada deploy: sem isso o navegador pode mostrar
        # uma versão antiga da tela depois de uma atualização.
        cache = "public, max-age=86400" if file_path.suffix in {".png", ".jpg", ".jpeg", ".svg", ".ico"} else "no-cache"
        self.send_header("Cache-Control", cache)
        if file_path.suffix == ".html":
            self.send_header("Content-Security-Policy", security.CONTENT_SECURITY_POLICY)
        self._common_headers()
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    # ---------- despacho ----------

    def _dispatch(self, method: str) -> None:
        route = self._route()
        found, params, other_method = find_route(method, route)
        if not found:
            if method == "GET" and not route.startswith(("/admin/", "/me/", "/my/")):
                self._serve_static(route)
            elif other_method:
                self._send_json({"success": False, "message": "Método não permitido."}, 405, {"Allow": self.ALLOWED_METHODS})
            else:
                self._send_json({"success": False, "message": "Rota não encontrada."}, 404)
            return

        if self._rate_limited("api"):
            return
        if found.limit and self._rate_limited(found.limit):
            return

        # Valida a sessão antes de aceitar um corpo potencialmente grande.
        token = self._bearer_token()
        if found.auth and not token:
            self._send_json({"success": False, "message": "Sessão expirada. Faça login novamente."}, 401)
            return

        if found.max_body is not None:
            try:
                length = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                length = 0
            if length > found.max_body:
                self.close_connection = True
                self._send_json({"success": False, "message": "Mensagem grande demais."}, 413)
                return

        payload: Dict[str, Any] = {}
        upload = None
        if method in {"POST", "PUT", "PATCH"}:
            parsed = self._parse_body()
            if parsed is None:
                return
            payload, upload = parsed

        request = Request(
            token=token, payload=payload, upload=upload,
            query=parse_qs(urlparse(self.path).query), params=params, headers=self.headers,
        )
        try:
            response, status = found.handler(request)
        except Exception:  # nunca devolve detalhes internos ao cliente
            traceback.print_exc()
            response, status = {"success": False, "message": "Erro interno. Tente novamente em instantes."}, 500
        self._send_json(response, status)

    # ---------- métodos HTTP ----------

    def do_OPTIONS(self):
        self.send_response(204)
        self._common_headers()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        self._dispatch("GET")

    def do_POST(self):
        self._dispatch("POST")

    def do_PUT(self):
        self._dispatch("PUT")

    def do_PATCH(self):
        self._dispatch("PATCH")

    def do_DELETE(self):
        self._dispatch("DELETE")

    def log_message(self, format, *args):
        # Sem log de requisições: evita guardar IPs, tokens em URLs e dados pessoais.
        return


def run_server(host: str = "0.0.0.0", port: Optional[int] = None):
    port = port or int(os.getenv("PORT", "8001"))
    if not supabase_client.SUPABASE_URL or not supabase_client.SUPABASE_ANON_KEY:
        print("AVISO: SUPABASE_URL/SUPABASE_ANON_KEY não configurados — copie .env.example para .env.")
    import chat_config
    chat_problems = chat_config.config_errors()
    if chat_problems:
        print("AVISO: chatbot (SAC) indisponível — revise no .env: " + "; ".join(chat_problems))
    server = ThreadingHTTPServer((host, port), RequestHandler)
    print(f"The Instrumentalist rodando em http://localhost:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServidor encerrado.")


if __name__ == "__main__":
    run_server()
