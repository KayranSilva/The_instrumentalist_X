"""Gestão de usuários pelo administrador (papéis aluno/professor/admin).

As funções do banco admin_list_users/admin_set_user_role conferem o papel
de quem chama; aqui só validamos a entrada.
"""

from typing import Dict, Tuple

import supabase_client
from content import is_uuid
from supabase_client import SupabaseError

VALID_ROLES = {"student", "teacher", "admin"}

def admin_list_users(token: str) -> Tuple[Dict[str, object], int]:
    try:
        rows = supabase_client.rpc("admin_list_users", token) or []
    except SupabaseError as error:
        if error.status in {401, 403}:
            return {"success": False, "message": "Apenas administradores podem gerenciar usuários."}, 403
        return {"success": False, "message": error.message}, error.status
    return {"success": True, "users": rows}, 200


def admin_set_role(token: str, user_id: str, role: str) -> Tuple[Dict[str, object], int]:
    if not is_uuid(user_id):
        return {"success": False, "message": "Usuário não encontrado."}, 404
    if role not in VALID_ROLES:
        return {"success": False, "message": "Papel inválido."}, 400
    try:
        supabase_client.rpc("admin_set_user_role", token, {"p_user_id": user_id, "p_role": role})
    except SupabaseError as error:
        return {"success": False, "message": error.message}, error.status
    return {"success": True, "message": "Papel atualizado."}, 200
