"""Direitos do titular (LGPD, art. 18) e registro de consentimento.

- GET  /me/consents  -> versão vigente e se o usuário já a aceitou
- POST /me/consents  -> registra o aceite dos Termos e da Política vigentes
- GET  /me/export    -> todos os dados da conta em JSON (portabilidade/acesso)
- POST /me/delete    -> exclui a conta e os dados ligados a ela

As funções do banco (migration 20261201000000_lgpd_privacy.sql) usam
auth.uid(): cada pessoa só consegue ler, exportar ou apagar a própria conta.
"""

from datetime import datetime, timezone
from typing import Any, Dict, Tuple

import supabase_client
from account import check_current_password
from legal import DOCUMENTS, LEGAL_VERSION
from supabase_client import SupabaseError

Response = Tuple[Dict[str, object], int]

DELETE_CONFIRMATION = "EXCLUIR"


def consent_status(token: str) -> Response:
    try:
        user = supabase_client.get_auth_user(token)
        rows = supabase_client.rest_select("user_consents", token, {
            "select": "document,version,accepted_at",
            "user_id": f"eq.{user['id']}",
            "version": f"eq.{LEGAL_VERSION}",
        })
    except SupabaseError as error:
        return {"success": False, "message": error.message}, error.status
    accepted = {row.get("document") for row in rows}
    return {
        "success": True,
        "version": LEGAL_VERSION,
        "accepted": all(document in accepted for document in DOCUMENTS),
        "documents": {document: document in accepted for document in DOCUMENTS},
    }, 200


def accept_consents(token: str, payload: Dict[str, Any]) -> Response:
    if payload.get("version") != LEGAL_VERSION or payload.get("accepted") is not True:
        return {"success": False, "message": "Aceite a versão atual dos Termos de Uso e da Política de Privacidade."}, 400
    source = "mobile" if payload.get("source") == "mobile" else "web"
    try:
        user = supabase_client.get_auth_user(token)
        supabase_client.rest_upsert("user_consents", token, [
            {"user_id": user["id"], "document": document, "version": LEGAL_VERSION, "source": source}
            for document in DOCUMENTS
        ], on_conflict="user_id,document,version", ignore_duplicates=True)
    except SupabaseError as error:
        return {"success": False, "message": error.message}, error.status
    return {"success": True, "message": "Aceite registrado.", "version": LEGAL_VERSION}, 200


def export_my_data(token: str) -> Response:
    try:
        user = supabase_client.get_auth_user(token)
        data = supabase_client.rpc("export_my_data", token) or {}
    except SupabaseError as error:
        return {"success": False, "message": error.message}, error.status
    return {
        "success": True,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "account": {
            "id": user.get("id"),
            "email": user.get("email"),
            "created_at": user.get("created_at"),
            "last_sign_in_at": user.get("last_sign_in_at"),
            "email_confirmed_at": user.get("email_confirmed_at"),
        },
        "data": data,
    }, 200


def delete_my_account(token: str, payload: Dict[str, Any]) -> Response:
    """Exclui a conta de vez. Pede a senha atual e a palavra EXCLUIR."""
    if str(payload.get("confirmation") or "").strip().upper() != DELETE_CONFIRMATION:
        return {"success": False, "field": "confirmation", "message": f'Digite {DELETE_CONFIRMATION} para confirmar.'}, 400
    try:
        user = supabase_client.get_auth_user(token)
        failure = check_current_password((user.get("email") or "").lower(), payload.get("current_password"))
        if failure:
            return failure
        supabase_client.rpc("delete_my_account", token)
    except SupabaseError as error:
        return {"success": False, "message": error.message}, error.status
    return {"success": True, "message": "Sua conta e seus dados foram excluídos."}, 200
