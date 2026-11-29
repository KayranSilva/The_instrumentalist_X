"""Acesso do chatbot ao Supabase, sempre com o token do próprio aluno (RLS decide o resto)."""
from typing import Any, Dict, List

import supabase_client


def consume_quota(token: str, daily: int, per_minute: int) -> Dict[str, Any]:
    """{'allowed': bool, 'remaining': int, 'reason': 'daily'|'minute'|None}."""
    data = supabase_client.rpc("consume_chat_quota", token, {"p_daily": daily, "p_per_minute": per_minute})
    if not isinstance(data, dict):
        raise supabase_client.SupabaseError("Não foi possível verificar o limite de uso.", 503)
    return data


def match_chunks(token: str, embedding: List[float], domains: List[str], count: int = 20) -> List[Dict[str, Any]]:
    data = supabase_client.rpc("match_rag_chunks", token, {
        "query_embedding": embedding,
        "p_dominios": domains,
        "match_count": count,
    })
    return data if isinstance(data, list) else []
