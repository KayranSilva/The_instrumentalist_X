"""Autenticação pelo Supabase Auth: cadastro, login, recuperação de senha,
sessão e instrumento principal.

O backend nunca guarda senhas nem a service_role key: repassa as
credenciais ao Supabase e usa o token do próprio usuário (o RLS decide).
"""

import json
import re
from typing import Any, Dict, Optional, Tuple
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlparse
from urllib.request import Request, urlopen

import supabase_client
from legal import LEGAL_VERSION
from security import password_problem
from supabase_client import SupabaseError, translate_message

Response = Tuple[Dict[str, object], int]

SUPABASE_URL = supabase_client.SUPABASE_URL
SUPABASE_ANON_KEY = supabase_client.SUPABASE_ANON_KEY


def validate_email(email: str) -> bool:
    """Valida um e-mail simples."""
    if not isinstance(email, str):
        return False
    return bool(re.fullmatch(r"^[^\s@]+@[^\s@]+\.[^\s@]+$", email.strip()))


def safe_redirect(value: Any) -> Optional[str]:
    """Aceita só URLs http(s) absolutas como destino dos links de e-mail.

    O Supabase ainda confere a URL contra a lista de "Redirect URLs"
    configurada no painel, então isso aqui é só uma primeira barreira.
    """
    if not isinstance(value, str):
        return None
    parsed = urlparse(value.strip())
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        return None
    return value.strip()


def supabase_auth_request(
    path: str, payload: Dict[str, Any], redirect_to: Optional[str] = None
) -> Tuple[bool, Dict[str, Any], int]:
    """Chama o Auth REST do Supabase sem persistir credenciais no backend."""
    if not SUPABASE_URL or not SUPABASE_ANON_KEY:
        return False, {"message": "Configure SUPABASE_URL e SUPABASE_ANON_KEY no ambiente."}, 503

    url = f"{SUPABASE_URL}/auth/v1/{path}"
    if redirect_to:
        url += ("&" if "?" in url else "?") + urlencode({"redirect_to": redirect_to})
    request = Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"apikey": SUPABASE_ANON_KEY, "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urlopen(request, timeout=15) as response:
            body = response.read().decode("utf-8")
            return True, json.loads(body) if body else {}, response.status
    except HTTPError as error:
        try:
            body = error.read().decode("utf-8")
            details = json.loads(body) if body else {}
        except (UnicodeDecodeError, json.JSONDecodeError):
            details = {}
        return False, details, error.code
    except (URLError, TimeoutError):
        return False, {"message": "Não foi possível conectar ao servidor de autenticação."}, 503


def auth_error_message(details: Dict[str, Any], default: str) -> str:
    raw = str(details.get("error_description") or details.get("msg") or details.get("message") or default)
    return translate_message(raw)


def _valid_instrument_slug(slug: str) -> bool:
    try:
        rows = supabase_client.rest_select("instruments", None, {"select": "id", "slug": f"eq.{slug}"})
    except SupabaseError:
        return False
    return bool(rows)


def register_user(
    name: str, email: str, password: str, instrument_slug: str, redirect_to: Optional[str],
    accepted_terms: Any = False, source: str = "web",
) -> Tuple[Dict[str, object], int]:
    """Cria a conta no Supabase Auth; os triggers criam o perfil, gravam o
    instrumento principal e registram o aceite dos documentos legais a partir
    dos metadados do cadastro."""
    normalized_email = (email or "").strip().lower()
    normalized_name = " ".join((name or "").split())
    slug = (instrument_slug or "").strip().lower()

    if len(normalized_name) < 2 or len(normalized_name) > 80:
        return {"success": False, "field": "name", "message": "Informe seu nome (2 a 80 caracteres)."}, 400
    if not validate_email(normalized_email):
        return {"success": False, "field": "email", "message": "E-mail inválido."}, 400
    problem = password_problem(password)
    if problem:
        return {"success": False, "field": "password", "message": problem}, 400
    if not slug or not _valid_instrument_slug(slug):
        return {"success": False, "field": "instrument", "message": "Escolha um instrumento da lista."}, 400
    if accepted_terms is not True:
        return {
            "success": False, "field": "terms",
            "message": "Para criar a conta, aceite os Termos de Uso e a Política de Privacidade.",
        }, 400

    metadata = {
        "name": normalized_name,
        "instrument": slug,
        "terms_version": LEGAL_VERSION,
        "consent_source": "mobile" if source == "mobile" else "web",
    }
    ok, details, status = supabase_auth_request(
        "signup",
        {"email": normalized_email, "password": password, "data": metadata},
        redirect_to=redirect_to,
    )
    if not ok:
        message = auth_error_message(details, "Não foi possível criar a conta.")
        field = "email" if "e-mail" in message.lower() else "password"
        return {"success": False, "field": field, "message": message}, 503 if status == 503 else 400

    has_session = bool(details.get("access_token"))
    if not has_session:
        return {
            "success": True,
            "requires_confirmation": True,
            "message": "Conta criada! Enviamos um link de confirmação para o seu e-mail.",
        }, 201

    user = details.get("user") or {}
    return {
        "success": True,
        "requires_confirmation": False,
        "message": "Conta criada com sucesso.",
        "user": {
            "email": normalized_email,
            "name": normalized_name,
            "role": "student",
            "access_token": details.get("access_token"),
            "refresh_token": details.get("refresh_token"),
            "id": user.get("id"),
        },
    }, 201


def authenticate_user(email: str, password: str) -> Tuple[Dict[str, object], int]:
    """Autentica o usuário usando o Supabase Auth."""
    normalized_email = (email or "").strip().lower()

    if not validate_email(normalized_email):
        return {"success": False, "field": "email", "message": "E-mail inválido."}, 400
    if not isinstance(password, str) or not password:
        return {"success": False, "field": "password", "message": "Informe sua senha."}, 400

    ok, details, status = supabase_auth_request(
        "token?grant_type=password", {"email": normalized_email, "password": password}
    )
    if not ok:
        message = auth_error_message(details, "Não foi possível realizar o login.")
        field = "email" if "confirme seu e-mail" in message.lower() else "password"
        return {"success": False, "field": field, "message": message}, 503 if status == 503 else 401

    user = details.get("user") or {}
    metadata = user.get("user_metadata") or {}
    name = metadata.get("name") or normalized_email.split("@", 1)[0].capitalize()
    access_token = details.get("access_token")

    role = "student"
    try:
        profiles = supabase_client.rest_select(
            "profiles", access_token, {"select": "display_name,role", "id": f"eq.{user.get('id', '')}"}
        )
        if profiles:
            name = profiles[0].get("display_name") or name
            role = profiles[0].get("role") or role
    except SupabaseError:
        pass  # login continua válido mesmo se não conseguirmos ler o papel agora

    return {
        "success": True,
        "message": "Login realizado com sucesso.",
        "user": {
            "id": user.get("id"),
            "email": normalized_email,
            "name": name,
            "role": role,
            "access_token": access_token,
            "refresh_token": details.get("refresh_token"),
        },
    }, 200


def recover_account(email: str, redirect_to: Optional[str]) -> Tuple[Dict[str, object], int]:
    """Envia o e-mail de redefinição de senha do Supabase."""
    normalized_email = (email or "").strip().lower()
    if not validate_email(normalized_email):
        return {"success": False, "message": "Digite um e-mail válido."}, 400

    ok, details, status = supabase_auth_request("recover", {"email": normalized_email}, redirect_to=redirect_to)
    if not ok:
        return {"success": False, "message": auth_error_message(details, "Não foi possível iniciar a recuperação.")}, (
            503 if status == 503 else 400
        )
    return {
        "success": True,
        "message": "Se o e-mail estiver cadastrado, você receberá o link de redefinição em instantes.",
    }, 200


def update_password(token: str, password: str) -> Tuple[Dict[str, object], int]:
    problem = password_problem(password)
    if problem:
        return {"success": False, "message": problem}, 400
    try:
        supabase_client.update_auth_user(token, {"password": password})
    except SupabaseError as error:
        if error.status in {401, 403}:
            return {"success": False, "message": "O link expirou. Peça um novo link de redefinição."}, 401
        return {"success": False, "message": error.message}, error.status or 400
    return {"success": True, "message": "Senha alterada! Faça login com a nova senha."}, 200


def list_instruments() -> Tuple[Dict[str, object], int]:
    """Lista os instrumentos disponíveis (usado no cadastro e no painel)."""
    try:
        rows = supabase_client.rest_select("instruments", None, {"select": "id,name,slug", "order": "name.asc"})
    except SupabaseError as error:
        return {"success": False, "message": error.message}, error.status
    return {"success": True, "instruments": rows}, 200


def set_primary_instrument(token: str, instrument_slug: str) -> Tuple[Dict[str, object], int]:
    """Define o instrumento principal do usuário autenticado.

    Não remove o acesso a outros instrumentos: apenas marca qual é o
    principal (is_primary) em profile_instruments.
    """
    slug = (instrument_slug or "").strip().lower()
    if not slug:
        return {"success": False, "message": "Escolha um instrumento."}, 400

    try:
        user = supabase_client.get_auth_user(token)
        user_id = user["id"]

        matches = supabase_client.rest_select("instruments", token, {"select": "id", "slug": f"eq.{slug}"})
        if not matches:
            return {"success": False, "message": "Instrumento inválido."}, 400
        instrument_id = matches[0]["id"]

        supabase_client.rest_update(
            "profile_instruments",
            token,
            {"profile_id": f"eq.{user_id}", "instrument_id": f"neq.{instrument_id}"},
            {"is_primary": False},
        )
        supabase_client.rest_upsert(
            "profile_instruments",
            token,
            [{"profile_id": user_id, "instrument_id": instrument_id, "is_primary": True}],
            on_conflict="profile_id,instrument_id",
        )
    except SupabaseError as error:
        return {"success": False, "message": error.message}, error.status

    return {"success": True, "message": "Instrumento principal atualizado."}, 200


def refresh_tokens(refresh_token: str) -> Tuple[Dict[str, object], int]:
    try:
        session = supabase_client.refresh_session(refresh_token)
    except SupabaseError as error:
        return {"success": False, "message": error.message}, 401 if error.status in {400, 401, 403} else error.status
    return {
        "success": True,
        "access_token": session.get("access_token"),
        "refresh_token": session.get("refresh_token"),
    }, 200


def logout(token: str) -> Tuple[Dict[str, object], int]:
    try:
        supabase_client.sign_out(token)
    except SupabaseError:
        pass  # token já expirado/revogado: para o usuário, o resultado é o mesmo
    return {"success": True, "message": "Sessão encerrada."}, 200


def current_user(token: str) -> Tuple[Dict[str, object], int]:
    """Quem é o dono do token, com o papel lido do banco (não do navegador)."""
    try:
        user = supabase_client.get_auth_user(token)
        profiles = supabase_client.rest_select(
            "profiles", token, {"select": "display_name,role", "id": f"eq.{user['id']}"}
        )
    except SupabaseError as error:
        return {"success": False, "message": error.message}, error.status
    profile = profiles[0] if profiles else {}
    email = (user.get("email") or "").lower()
    return {
        "success": True,
        "user": {
            "id": user["id"],
            "email": email,
            "name": profile.get("display_name") or email.split("@")[0].capitalize(),
            "role": profile.get("role") or "student",
        },
    }, 200
