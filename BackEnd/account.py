"""Dados da própria conta (página "Meu perfil" e aba Conta do app).

Edição de nome/foto/instrumento, troca de e-mail e senha e os direitos do
titular da LGPD (art. 18): exportar os dados, excluir a conta e registrar
o aceite dos Termos de Uso e da Política de Privacidade.
"""

from typing import Any, Dict, Optional, Tuple
from urllib.parse import urlparse

import supabase_client
from auth import auth_error_message, set_primary_instrument, supabase_auth_request, validate_email
from security import password_problem
from supabase_client import SupabaseError

Response = Tuple[Dict[str, object], int]


MAX_AVATAR_URL = 500


def _primary_instrument_slug(token: str, user_id: str) -> str:
    rows = supabase_client.rest_select(
        "profile_instruments",
        token,
        {"select": "instruments(slug)", "profile_id": f"eq.{user_id}", "is_primary": "eq.true", "limit": "1"},
    )
    if rows and isinstance(rows[0].get("instruments"), dict):
        return rows[0]["instruments"].get("slug") or ""
    return ""


def get_my_account(token: str) -> Tuple[Dict[str, object], int]:
    """Dados editáveis do usuário logado (lidos do banco, não do navegador)."""
    try:
        user = supabase_client.get_auth_user(token)
        profiles = supabase_client.rest_select(
            "profiles", token, {"select": "display_name,avatar_url,role", "id": f"eq.{user['id']}"}
        )
        instrument = _primary_instrument_slug(token, user["id"])
    except SupabaseError as error:
        return {"success": False, "message": error.message}, error.status
    profile = profiles[0] if profiles else {}
    return {
        "success": True,
        "account": {
            "id": user["id"],
            "email": (user.get("email") or "").lower(),
            "pending_email": (user.get("new_email") or "").lower() or None,
            "display_name": profile.get("display_name") or "",
            "avatar_url": profile.get("avatar_url") or "",
            "role": profile.get("role") or "student",
            "instrument_slug": instrument,
        },
    }, 200


def _normalize_avatar_url(value: Any) -> Tuple[Optional[str], Optional[str]]:
    """Retorna (url_normalizada, erro). String vazia remove a foto."""
    raw = (value or "").strip() if isinstance(value, str) else ""
    if not raw:
        return None, None
    if len(raw) > MAX_AVATAR_URL:
        return None, f"O link da foto pode ter no máximo {MAX_AVATAR_URL} caracteres."
    parsed = urlparse(raw)
    if parsed.scheme != "https" or not parsed.netloc:
        return None, "Use um link de imagem que comece com https://."
    return raw, None


def update_my_profile(token: str, payload: Dict[str, Any]) -> Tuple[Dict[str, object], int]:
    """Atualiza nome, foto e instrumento principal do próprio usuário.

    O banco só permite ao usuário alterar display_name e avatar_url da
    própria linha (grant por coluna + RLS), então papel e XP ficam fora.
    """
    name = " ".join(str(payload.get("display_name") or "").split())
    if len(name) < 2 or len(name) > 80:
        return {"success": False, "field": "display_name", "message": "Informe seu nome (2 a 80 caracteres)."}, 400
    avatar_url, avatar_error = _normalize_avatar_url(payload.get("avatar_url"))
    if avatar_error:
        return {"success": False, "field": "avatar_url", "message": avatar_error}, 400
    slug = str(payload.get("instrument_slug") or "").strip().lower()

    try:
        user = supabase_client.get_auth_user(token)
        updated = supabase_client.rest_update(
            "profiles", token, {"id": f"eq.{user['id']}"}, {"display_name": name, "avatar_url": avatar_url}
        )
        if not updated:
            return {"success": False, "message": "Perfil não encontrado."}, 404
        if slug and slug != _primary_instrument_slug(token, user["id"]):
            response, status = set_primary_instrument(token, slug)
            if status != 200:
                response["field"] = "instrument_slug"
                return response, status
    except SupabaseError as error:
        return {"success": False, "message": error.message}, error.status

    return {
        "success": True,
        "message": "Perfil atualizado com sucesso.",
        "profile": {"display_name": name, "avatar_url": avatar_url or "", "instrument_slug": slug},
    }, 200


def check_current_password(email: str, password: Any) -> Optional[Tuple[Dict[str, object], int]]:
    """Confirma a senha atual antes de mudanças sensíveis (e-mail/senha)."""
    if not isinstance(password, str) or not password:
        return {"success": False, "field": "current_password", "message": "Informe sua senha atual."}, 400
    ok, details, status = supabase_auth_request("token?grant_type=password", {"email": email, "password": password})
    if ok:
        return None
    if status == 503:
        return {"success": False, "message": auth_error_message(details, "Serviço indisponível.")}, 503
    return {"success": False, "field": "current_password", "message": "Senha atual incorreta."}, 400


def change_my_password(token: str, payload: Dict[str, Any]) -> Tuple[Dict[str, object], int]:
    new_password = payload.get("new_password")
    problem = password_problem(new_password)
    if problem:
        return {"success": False, "field": "new_password", "message": problem}, 400
    try:
        user = supabase_client.get_auth_user(token)
        failure = check_current_password((user.get("email") or "").lower(), payload.get("current_password"))
        if failure:
            return failure
        supabase_client.update_auth_user(token, {"password": new_password})
    except SupabaseError as error:
        return {"success": False, "field": "new_password", "message": error.message}, error.status or 400
    return {"success": True, "message": "Senha alterada com sucesso."}, 200


def change_my_email(token: str, payload: Dict[str, Any]) -> Tuple[Dict[str, object], int]:
    new_email = str(payload.get("email") or "").strip().lower()
    if not validate_email(new_email):
        return {"success": False, "field": "email", "message": "E-mail inválido."}, 400
    try:
        user = supabase_client.get_auth_user(token)
        current_email = (user.get("email") or "").lower()
        if new_email == current_email:
            return {"success": False, "field": "email", "message": "Este já é o seu e-mail atual."}, 400
        failure = check_current_password(current_email, payload.get("current_password"))
        if failure:
            return failure
        supabase_client.update_auth_user(token, {"email": new_email})
    except SupabaseError as error:
        return {"success": False, "field": "email", "message": error.message}, error.status or 400
    return {
        "success": True,
        "message": "Enviamos um link de confirmação. O e-mail só muda depois que você confirmar.",
        "pending_email": new_email,
    }, 200
