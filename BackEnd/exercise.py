"""Gabarito de notas das aulas com reconhecimento de áudio (lesson_exercises).

A detecção das notas roda no navegador (FrontEnd/src/pitch.ts); aqui só
validamos e gravamos o gabarito revisado pelo professor. Como no resto do
backend, o token do usuário é repassado ao Supabase e o RLS decide.
"""

import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

import supabase_client
from content import (
    LESSON_EXTENSIONS, MAX_UPLOAD_MB, STORAGE_BUCKET, _asset_type, _friendly_error, _upload_to_storage, is_uuid,
)
from supabase_client import SupabaseError

NOTE_PATTERN = re.compile(r"^(C|C#|D|D#|E|F|F#|G|G#|A|A#|B)[0-8]$")
MAX_NOTES = 200
STORAGE_MARKER = f"/storage/v1/object/public/{STORAGE_BUCKET}/"
REFERENCE_MODES = {"keep", "main", "upload"}

# Exercícios de acordes: mesmas regras de FrontEnd/src/chord-theory.ts (validateChordSpec).
CHORD_INSTRUMENTS = {"violao", "guitarra", "ukulele", "piano"}
CHORD_KINDS = {"chords_free", "chords_song"}
EXERCISE_KINDS = {"notes"} | CHORD_KINDS
CHORD_NAME_PATTERN = re.compile(r"(C|C#|D|D#|E|F|F#|G|G#|A|A#|B)(m|7|m7|maj7|sus2|sus4|dim|aug)?")
STRUM_PATTERN = re.compile(r"[DU-]+")
MAX_FREE_CHORDS = 64
MAX_SONG_BARS = 200
CHORD_LEVELS = ("facil", "medio", "dificil")


def _public_url(storage_path: str) -> str:
    return f"{supabase_client.SUPABASE_URL}{STORAGE_MARKER}{storage_path}"


def _main_storage_path(external_url: Optional[str]) -> Optional[str]:
    """Caminho no Storage do arquivo principal da aula (None se for link)."""
    url = external_url or ""
    return url.split(STORAGE_MARKER, 1)[1] if STORAGE_MARKER in url else None


def exercise_ids(token: str) -> Set[str]:
    """IDs das aulas com gabarito visíveis para o usuário (vazio se a migration não existir)."""
    try:
        rows = supabase_client.rest_select("lesson_exercises", token, {"select": "content_item_id"})
    except SupabaseError:
        return set()
    return {row["content_item_id"] for row in rows if row.get("content_item_id")}


def parse_notes(raw: Any) -> Tuple[Optional[List[str]], Optional[str]]:
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except json.JSONDecodeError:
            return None, "Gabarito inválido."
    if not isinstance(raw, list) or not raw:
        return None, "O gabarito precisa ter pelo menos uma nota."
    if len(raw) > MAX_NOTES:
        return None, f"O gabarito pode ter no máximo {MAX_NOTES} notas."
    notes = [str(note).strip() for note in raw]
    invalid = next((note for note in notes if not NOTE_PATTERN.match(note)), None)
    if invalid is not None:
        return None, f"Nota inválida no gabarito: \"{invalid}\". Use o formato A3, C#4…"
    return notes, None


def _pattern_error(pattern: Any, meter: str, label: str) -> Optional[str]:
    slots = 6 if meter == "3/4" else 8
    if not isinstance(pattern, str) or not STRUM_PATTERN.fullmatch(pattern):
        return f"{label} deve usar só D (para baixo), U (para cima) e - (pausa)."
    if len(pattern) != slots:
        return f"{label} precisa ter {slots} casas no compasso {meter}."
    if "D" not in pattern and "U" not in pattern:
        return f"{label} precisa ter pelo menos uma batida."
    return None


def _is_whole(value: Any) -> bool:
    if isinstance(value, bool):
        return False
    return isinstance(value, int) or (isinstance(value, float) and value.is_integer())


def parse_chords(kind: str, raw: Any, instrument_slug: str) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    """Valida o gabarito de acordes (espelha validateChordSpec). Só aceita nomes já normalizados (sustenidos)."""
    if instrument_slug not in CHORD_INSTRUMENTS:
        return None, "Exercícios de acordes só estão disponíveis para violão, guitarra, ukulele e piano."
    if kind not in CHORD_KINDS:
        return None, "Tipo de exercício de acordes inválido."
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except json.JSONDecodeError:
            return None, "Gabarito inválido."
    if not raw or not isinstance(raw, (dict, list)):
        return None, "O gabarito de acordes está vazio."
    spec: Dict[str, Any] = raw if isinstance(raw, dict) else {}

    if kind == "chords_free":
        sequence = spec.get("sequence")
        if not isinstance(sequence, list) or len(sequence) < 1:
            return None, "Informe pelo menos 1 acorde."
        if len(sequence) > MAX_FREE_CHORDS:
            return None, f"Use no máximo {MAX_FREE_CHORDS} acordes."
        for chord in sequence:
            if not isinstance(chord, str):
                return None, "Acorde inválido."
            if not CHORD_NAME_PATTERN.fullmatch(chord):
                return None, f"Acorde inválido: {chord}."
        return {"sequence": list(sequence)}, None

    meter = spec.get("meter")
    if meter not in ("4/4", "3/4"):
        return None, "O compasso deve ser 4/4 ou 3/4."
    levels = spec.get("levels")
    if not isinstance(levels, list) or len(levels) < 1:
        return None, "Escolha pelo menos um nível."
    for level in levels:
        if not isinstance(level, str):
            return None, "Nível inválido."
        if level not in CHORD_LEVELS:
            return None, f"Nível inválido: {level}."
    pattern = spec.get("pattern")
    problem = _pattern_error(pattern, meter, "A batida")
    if problem:
        return None, problem
    bars = spec.get("bars")
    if not isinstance(bars, list) or len(bars) < 1:
        return None, "Informe pelo menos 1 acorde."
    clean: List[Dict[str, Any]] = []
    total = 0
    for bar in bars:
        if not isinstance(bar, dict) or not isinstance(bar.get("chord"), str):
            return None, "Acorde inválido."
        chord = bar["chord"]
        if not CHORD_NAME_PATTERN.fullmatch(chord):
            return None, f"Acorde inválido: {chord}."
        count = bar.get("bars")
        if not _is_whole(count) or count < 1:
            return None, f"Quantidade de compassos inválida em {chord}."
        item: Dict[str, Any] = {"chord": chord, "bars": int(count)}
        if "pattern" in bar:
            problem = _pattern_error(bar["pattern"], meter, f"A batida de {chord}")
            if problem:
                return None, problem
            item["pattern"] = bar["pattern"]
        clean.append(item)
        total += int(count)
    if total > MAX_SONG_BARS:
        return None, f"A música pode ter no máximo {MAX_SONG_BARS} compassos."
    return {"meter": meter, "levels": list(levels), "pattern": pattern, "bars": clean}, None


def _load(token: str, content_id: str) -> Tuple[Optional[Dict[str, Any]], Optional[Dict[str, Any]]]:
    """Devolve (aula, gabarito) — qualquer um pode ser None."""
    items = supabase_client.rest_select(
        "content_items", token,
        {"select": "id,type,title,published,external_url,instruments(name,slug)", "id": f"eq.{content_id}"},
    )
    exercises = supabase_client.rest_select(
        "lesson_exercises", token,
        {"select": "kind,notes,chords,reference_asset_id,content_assets(storage_path)", "content_item_id": f"eq.{content_id}"},
    )
    return (items[0] if items else None), (exercises[0] if exercises else None)


def get_exercise(token: str, content_id: str) -> Tuple[Dict[str, Any], int]:
    not_found = {"success": False, "message": "Esta aula não tem exercício com reconhecimento de áudio."}, 404
    if not is_uuid(content_id):
        return not_found
    try:
        item, exercise = _load(token, content_id)
    except SupabaseError as error:
        return _friendly_error(error, "Não foi possível carregar o exercício.")
    if not item or not exercise or item.get("type") != "lesson":
        return not_found
    asset = exercise.get("content_assets") or {}
    instrument = item.get("instruments") or {}
    return {
        "success": True,
        "kind": exercise.get("kind") or "notes",
        "notes": exercise.get("notes") or [],
        "chords": exercise.get("chords"),
        "reference_url": _public_url(asset["storage_path"]) if asset.get("storage_path") else None,
        "title": item.get("title") or "",
        "published": bool(item.get("published")),
        "instrument_slug": instrument.get("slug") or "",
        "instrument_name": instrument.get("name") or "",
    }, 200


def _validate_reference(filename: str, data: bytes) -> Optional[str]:
    if not data:
        return "O áudio de referência está vazio."
    if len(data) > MAX_UPLOAD_MB * 1024 * 1024:
        return f"O áudio de referência excede o limite de {MAX_UPLOAD_MB} MB."
    if Path(filename).suffix.lower() not in LESSON_EXTENSIONS:
        return "O áudio de referência deve ser MP3, WAV, OGG, MP4, WEBM ou MOV."
    return None


def _store_reference(token: str, content_id: str, filename: str, data: bytes) -> str:
    """Envia o áudio de referência extra e devolve o id do content_asset."""
    _, object_path, mime_type, file_size = _upload_to_storage(token, filename, data)
    rows = supabase_client.rest_upsert("content_assets", token, [{
        "content_item_id": content_id,
        "storage_path": object_path,
        "asset_type": _asset_type(Path(filename).suffix.lower()),
        "mime_type": mime_type,
        "file_size": file_size,
    }])
    if not rows:
        supabase_client.delete_storage_objects(STORAGE_BUCKET, token, [object_path])
        raise SupabaseError("Não foi possível registrar o áudio de referência.", 400)
    return rows[0]["id"]


def _main_asset_id(token: str, content_id: str, external_url: Optional[str]) -> Optional[str]:
    path = _main_storage_path(external_url)
    if not path:
        return None
    rows = supabase_client.rest_select(
        "content_assets", token,
        {"select": "id", "content_item_id": f"eq.{content_id}", "storage_path": f"eq.{path}"},
    )
    return rows[0]["id"] if rows else None


def _discard_reference(token: str, exercise: Optional[Dict[str, Any]], external_url: Optional[str], keep_id: Optional[str]) -> None:
    """Apaga o áudio de referência antigo, a menos que seja o arquivo da aula (best effort)."""
    if not exercise or not exercise.get("reference_asset_id") or exercise["reference_asset_id"] == keep_id:
        return
    path = (exercise.get("content_assets") or {}).get("storage_path")
    if not path or path == _main_storage_path(external_url):
        return
    try:
        supabase_client.delete_storage_objects(STORAGE_BUCKET, token, [path])
        supabase_client.rest_delete("content_assets", token, {"id": f"eq.{exercise['reference_asset_id']}"})
    except SupabaseError:
        pass


def save_exercise(
    token: str, content_id: str, payload: Dict[str, Any], upload: Optional[Tuple[str, bytes]] = None,
) -> Tuple[Dict[str, Any], int]:
    """PUT: grava o gabarito. `reference` = keep | main | upload (arquivo em `resource`)."""
    if not is_uuid(content_id):
        return {"success": False, "message": "Aula não encontrada."}, 404
    kind = str(payload.get("kind") or "notes").strip().lower()
    if kind not in EXERCISE_KINDS:
        return {"success": False, "message": "Tipo de exercício inválido."}, 400
    is_chords = kind != "notes"
    notes: Optional[List[str]] = None
    if not is_chords:
        notes, problem = parse_notes(payload.get("notes"))
        if problem:
            return {"success": False, "message": problem}, 400
    mode = str(payload.get("reference", "") or ("upload" if upload else "keep")).strip().lower()
    if mode not in REFERENCE_MODES:
        return {"success": False, "message": "Origem do áudio de referência inválida."}, 400
    if mode == "upload":
        if not upload:
            return {"success": False, "message": "Envie o áudio de referência."}, 400
        problem = _validate_reference(*upload)
        if problem:
            return {"success": False, "message": problem}, 400

    try:
        item, exercise = _load(token, content_id)
    except SupabaseError as error:
        return _friendly_error(error, "Não foi possível carregar a aula.")
    if not item:
        return {"success": False, "message": "Aula não encontrada."}, 404
    if item.get("type") != "lesson":
        return {"success": False, "message": "Só aulas podem ter exercício com reconhecimento de áudio."}, 400
    external_url = item.get("external_url")

    chords: Optional[Dict[str, Any]] = None
    if is_chords:
        slug = (item.get("instruments") or {}).get("slug") or ""
        chords, problem = parse_chords(kind, payload.get("chords"), slug)
        if problem:
            return {"success": False, "message": problem}, 400

    try:
        if mode == "upload":
            reference_id = _store_reference(token, content_id, *upload)  # type: ignore[misc]
        elif mode == "keep" and exercise and exercise.get("reference_asset_id"):
            reference_id = exercise["reference_asset_id"]
        else:
            reference_id = _main_asset_id(token, content_id, external_url)
            if not reference_id and not is_chords:
                return {"success": False, "message": "Esta aula usa link: envie um áudio de referência para o exercício."}, 400

        saved = supabase_client.rest_upsert("lesson_exercises", token, [{
            "content_item_id": content_id,
            "kind": kind,
            "notes": notes,
            "chords": chords,
            "reference_asset_id": reference_id,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }], on_conflict="content_item_id")
    except SupabaseError as error:
        return _friendly_error(error, "Não foi possível salvar o gabarito.")
    if not saved:
        return {"success": False, "message": "Você não tem permissão para editar este exercício."}, 403

    _discard_reference(token, exercise, external_url, reference_id)
    if kind == "chords_song":
        message = f"Gabarito salvo ({sum(bar['bars'] for bar in (chords or {}).get('bars', []))} compassos)."
    elif kind == "chords_free":
        message = f"Gabarito salvo ({len((chords or {}).get('sequence', []))} acordes)."
    else:
        message = f"Gabarito salvo ({len(notes or [])} notas)."
    return {"success": True, "message": message}, 200


def record_practice(token: str, content_id: str, payload: Dict[str, Any]) -> Tuple[Dict[str, Any], int]:
    """Registra uma sessão concluída; o banco calcula e limita o XP."""
    if not is_uuid(content_id):
        return {"success": False, "message": "Exercício não encontrado."}, 404

    duration = payload.get("duration_seconds")
    accuracy = payload.get("accuracy_percent")
    on_time = payload.get("on_time_percent")
    if any(type(value) is not int for value in (duration, accuracy, on_time)):
        return {"success": False, "message": "Dados da prática inválidos."}, 400
    if not 0 <= duration <= 3600 or not 0 <= accuracy <= 100 or not 0 <= on_time <= 100:
        return {"success": False, "message": "Dados da prática fora do intervalo permitido."}, 400

    try:
        result = supabase_client.rpc("award_practice_xp", token, {
            "p_content_id": content_id,
            "p_duration_seconds": duration,
            "p_accuracy_percent": accuracy,
            "p_on_time_percent": on_time,
        })
    except SupabaseError as error:
        return _friendly_error(error, "Não foi possível registrar sua prática.")

    if not isinstance(result, dict):
        return {"success": False, "message": "Resposta inválida ao registrar a prática."}, 502
    return {"success": True, **result}, 200


def delete_exercise(token: str, content_id: str) -> Tuple[Dict[str, Any], int]:
    if not is_uuid(content_id):
        return {"success": False, "message": "Aula não encontrada."}, 404
    try:
        item, exercise = _load(token, content_id)
        supabase_client.rest_delete("lesson_exercises", token, {"content_item_id": f"eq.{content_id}"})
    except SupabaseError as error:
        return _friendly_error(error, "Não foi possível remover o exercício.")
    _discard_reference(token, exercise, (item or {}).get("external_url"), None)
    return {"success": True, "message": "Exercício removido da aula."}, 200
