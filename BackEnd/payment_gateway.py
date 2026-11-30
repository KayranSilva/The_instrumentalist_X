"""Integração de cobrança do site: Pix BB + cartão hospedado Mercado Pago.

O backend nunca recebe nem salva dados de cartão. O Mercado Pago Checkout Pro
hospeda esse formulário; o navegador recebe apenas a URL segura de checkout.
"""
import base64
import hashlib
import hmac
import json
import os
import re
import ssl
import time
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from typing import Any, Dict, Optional, Tuple
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, quote, urlparse
from urllib.request import Request, urlopen

import supabase_client
from content import is_uuid
from supabase_client import SupabaseError

Response = Tuple[Dict[str, Any], int]
MP_API = "https://api.mercadopago.com"
PIX_EXPIRATION_SECONDS = int(os.getenv("BB_PIX_EXPIRATION_SECONDS", "1800"))


class PaymentError(Exception):
    def __init__(self, message: str, status: int = 502):
        super().__init__(message)
        self.status = status


def _env(name: str, default: str = "") -> str:
    return os.getenv(name, default).strip()


def _require_env(*names: str) -> None:
    missing = [name for name in names if not _env(name)]
    if missing:
        raise PaymentError("Configure estas variáveis no ambiente do servidor: " + ", ".join(missing), 503)


def _json_request(method: str, url: str, *, headers: Optional[dict] = None,
                  body: Optional[dict] = None, context: Optional[ssl.SSLContext] = None,
                  timeout: int = 25) -> Dict[str, Any]:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    request = Request(url, data=data, headers=headers or {}, method=method)
    try:
        with urlopen(request, timeout=timeout, context=context) as response:
            raw = response.read().decode("utf-8")
            return json.loads(raw) if raw else {}
    except HTTPError as error:
        try:
            detail = json.loads(error.read().decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            detail = {}
        # Não repassa corpo bruto do provedor, que pode conter dados sensíveis.
        message = str(detail.get("message") or detail.get("error") or "O provedor recusou a solicitação.")
        raise PaymentError(f"Falha no provedor de pagamento ({error.code}): {message}", 502) from error
    except (URLError, TimeoutError, ssl.SSLError) as error:
        raise PaymentError("Não foi possível conectar ao provedor de pagamento. Tente novamente.", 503) from error
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise PaymentError("O provedor retornou uma resposta inválida.", 502) from error


# ---------- Supabase: credencial privilegiada somente no servidor ----------
def _service_key() -> str:
    _require_env("SUPABASE_SERVICE_ROLE_KEY")
    return _env("SUPABASE_SERVICE_ROLE_KEY")


def _admin_url(path: str) -> str:
    _require_env("SUPABASE_URL")
    return f"{supabase_client.SUPABASE_URL}/rest/v1/{path}"


def _admin_headers(prefer: Optional[str] = None) -> Dict[str, str]:
    key = _service_key()
    headers = {"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"}
    if prefer:
        headers["Prefer"] = prefer
    return headers


def _admin_rpc(name: str, args: dict) -> Any:
    return _json_request("POST", _admin_url(f"rpc/{name}"), headers=_admin_headers(), body=args)


def _admin_select(table: str, query: dict) -> list[dict]:
    url = _admin_url(f"{table}?{urlencode(query)}")
    result = _json_request("GET", url, headers=_admin_headers())
    return result if isinstance(result, list) else []


def _auth_user(token: str) -> dict:
    return supabase_client.get_auth_user(token)


def _load_payment(payment_id: str) -> Optional[dict]:
    rows = _admin_select("simulated_payments", {"select": "*", "id": f"eq.{payment_id}", "limit": "1"})
    return rows[0] if rows else None


def _update_provider_data(payment_id: str, provider: str, **fields: Any) -> None:
    _admin_rpc("set_real_payment_provider_data", {
        "p_payment_id": payment_id,
        "p_provider": provider,
        "p_provider_reference": fields.get("provider_reference"),
        "p_provider_payment_id": fields.get("provider_payment_id"),
        "p_pix_txid": fields.get("pix_txid"),
        "p_pix_copy_paste": fields.get("pix_copy_paste"),
        "p_pix_qr_base64": fields.get("pix_qr_base64"),
        "p_expires_at": fields.get("expires_at"),
    })


def _finalize(payment_id: str, status: str, *, provider_payment_id: Optional[str] = None,
              method: Optional[str] = None, paid_at: Optional[str] = None) -> dict:
    return _admin_rpc("finalize_real_payment", {
        "p_payment_id": payment_id,
        "p_status": status,
        "p_provider_payment_id": provider_payment_id,
        "p_payment_method": method,
        "p_paid_at": paid_at,
    })


# ---------- Banco do Brasil Pix ----------
_bb_token_cache: dict = {"value": "", "expires": 0.0}


def _bb_context() -> ssl.SSLContext:
    _require_env("BB_CERT_PATH", "BB_CERT_KEY_PATH")
    context = ssl.create_default_context()
    try:
        context.load_cert_chain(_env("BB_CERT_PATH"), _env("BB_CERT_KEY_PATH"))
    except (OSError, ssl.SSLError) as error:
        raise PaymentError("Não foi possível abrir o certificado mTLS do BB. Confira os caminhos configurados.", 503) from error
    return context


def _bb_token() -> str:
    now = time.time()
    if _bb_token_cache_valid(now):
        return _bb_token_cache["value"]
    _require_env("BB_OAUTH_URL", "BB_CLIENT_ID", "BB_CLIENT_SECRET", "BB_CERT_PATH", "BB_CERT_KEY_PATH")
    credentials = base64.b64encode(f"{_env('BB_CLIENT_ID')}:{_env('BB_CLIENT_SECRET')}".encode()).decode()
    scope = _env("BB_OAUTH_SCOPE", "cob.read cob.write pix.read webhook.write webhook.read")
    req = Request(
        _env("BB_OAUTH_URL"),
        data=urlencode({"grant_type": "client_credentials", "scope": scope}).encode(),
        headers={"Authorization": f"Basic {credentials}", "Content-Type": "application/x-www-form-urlencoded"},
        method="POST",
    )
    try:
        with urlopen(req, timeout=25, context=_bb_context()) as response:
            data = json.loads(response.read().decode("utf-8"))
    except HTTPError as error:
        raise PaymentError(f"Autenticação Pix BB recusada ({error.code}). Confira credenciais, escopos e certificado no Portal Developers.", 502) from error
    except (URLError, TimeoutError, ssl.SSLError, OSError, json.JSONDecodeError) as error:
        raise PaymentError("Não foi possível autenticar na API Pix do BB.", 503) from error
    _bb_token_cache["value"] = data["access_token"]
    _bb_token_cache["expires"] = now + int(data.get("expires_in", 300))
    return _bb_token_cache["value"]


def _bb_token_cache_valid(now: float) -> bool:
    return bool(_bb_token_cache.get("value") and now < _bb_token_cache.get("expires", 0) - 30)


def _bb_call(method: str, path: str, body: Optional[dict] = None) -> Dict[str, Any]:
    _require_env("BB_PIX_API_BASE_URL", "BB_DEV_APP_KEY", "BB_PIX_KEY")
    base = _env("BB_PIX_API_BASE_URL").rstrip("/")
    url = f"{base}{path}"
    separator = "&" if "?" in url else "?"
    url += separator + urlencode({"gw-dev-app-key": _env("BB_DEV_APP_KEY")})
    headers = {"Authorization": f"Bearer {_bb_token()}", "Accept": "application/json"}
    if body is not None:
        headers["Content-Type"] = "application/json"
    return _json_request(method, url, headers=headers, body=body, context=_bb_context())


def _txid(payment_id: str) -> str:
    # UUID sem hífens = 32 caracteres alfanuméricos, válido como txid Pix.
    return payment_id.replace("-", "")


def _create_bb_pix(payment: dict, plan: dict) -> dict:
    txid = _txid(payment["id"])
    charge_body = {
        "calendario": {"expiracao": PIX_EXPIRATION_SECONDS},
        "valor": {"original": f"{Decimal(str(payment['amount'])):.2f}"},
        "chave": _env("BB_PIX_KEY"),
        "solicitacaoPagador": f"Plano {plan['name']} - The Instrumentalist X"[:140],
    }
    try:
        charge = _bb_call("PUT", f"/cob/{txid}", charge_body)
    except PaymentError:
        # PUT é idempotente pelo txid; se houve timeout após criação, consulta a mesma cobrança.
        try:
            charge = _bb_call("GET", f"/cob/{txid}")
        except PaymentError:
            raise
    qr = {}
    location = charge.get("loc") or {}
    if location.get("id"):
        try:
            qr = _bb_call("GET", f"/loc/{location['id']}/qrcode")
        except PaymentError:
            # O código copia-e-cola da cobrança pode continuar disponível mesmo
            # se a imagem do QR não puder ser obtida neste instante.
            qr = {}
    copy_paste = charge.get("pixCopiaECola") or qr.get("qrcode")
    if not copy_paste:
        raise PaymentError("O BB não retornou o código Pix desta cobrança.", 502)
    expires = (datetime.now(timezone.utc) + timedelta(seconds=PIX_EXPIRATION_SECONDS)).isoformat()
    _update_provider_data(
        payment["id"], "bb_pix", provider_reference=txid, pix_txid=txid,
        pix_copy_paste=copy_paste,
        pix_qr_base64=qr.get("imagemQrcode"), expires_at=expires,
    )
    return {
        "payment_id": payment["id"], "status": "pending", "method": "pix",
        "pix_copia_e_cola": charge.get("pixCopiaECola") or qr.get("qrcode"),
        "qr_code_base64": qr.get("imagemQrcode"), "expires_at": expires,
    }


def _bb_find_by_txid(txid: str) -> Optional[dict]:
    rows = _admin_select("simulated_payments", {"select": "*", "pix_txid": f"eq.{txid}", "limit": "1"})
    return rows[0] if rows else None


def _sync_bb_payment(payment: dict) -> dict:
    if not payment.get("pix_txid"):
        return payment
    charge = _bb_call("GET", f"/cob/{payment['pix_txid']}")
    amount_ok = _same_amount(charge.get("valor", {}).get("original"), payment.get("amount"))
    if charge.get("status") == "CONCLUIDA" and amount_ok:
        _finalize(payment["id"], "approved", method="pix")
        return _load_payment(payment["id"]) or payment
    if charge.get("status", "").startswith("REMOVIDA") or _expired(payment.get("expires_at")):
        _finalize(payment["id"], "expired", method="pix")
        return _load_payment(payment["id"]) or payment
    return payment


def register_bb_webhook() -> dict:
    _require_env("BB_WEBHOOK_URL")
    url = _env("BB_WEBHOOK_URL")
    if urlparse(url).scheme != "https":
        raise PaymentError("BB_WEBHOOK_URL precisa começar com https://", 400)
    return _bb_call("PUT", f"/webhook/{quote(_env('BB_PIX_KEY'), safe='')}", {"webhookUrl": url})


# ---------- Mercado Pago Checkout Pro (crédito e débito) ----------
def _mp_headers(idempotency_key: Optional[str] = None) -> dict:
    _require_env("MP_ACCESS_TOKEN")
    headers = {"Authorization": f"Bearer {_env('MP_ACCESS_TOKEN')}", "Accept": "application/json"}
    if idempotency_key:
        headers["X-Idempotency-Key"] = idempotency_key
    return headers


def _mp_request(method: str, path: str, body: Optional[dict] = None,
                idempotency_key: Optional[str] = None) -> Dict[str, Any]:
    headers = _mp_headers(idempotency_key)
    if body is not None:
        headers["Content-Type"] = "application/json"
    return _json_request(method, f"{MP_API}{path}", headers=headers, body=body)


def _mp_payment_types() -> list[str]:
    methods = _mp_request("GET", "/v1/payment_methods")
    return sorted({str(item.get("payment_type_id")) for item in methods
                   if isinstance(item, dict) and item.get("payment_type_id")})


def _create_mp_checkout(payment: dict, plan: dict, email: str, method: str) -> dict:
    _require_env("PUBLIC_APP_URL", "MP_ACCESS_TOKEN")
    if method not in ("credit_card", "debit_card"):
        raise PaymentError("Escolha crédito ou débito.", 400)
    public_url = _env("PUBLIC_APP_URL").rstrip("/")
    if urlparse(public_url).scheme != "https":
        raise PaymentError("PUBLIC_APP_URL precisa ser um endereço HTTPS público para receber notificações.", 503)
    all_types = _mp_payment_types()
    if method not in all_types:
        raise PaymentError("Esta modalidade de cartão não está habilitada na sua conta do Mercado Pago.", 503)
    excluded = [{"id": item} for item in all_types if item != method]
    payment_id = payment["id"]
    return_base = f"{public_url}/plans.html?payment_id={payment_id}"
    body = {
        "items": [{
            "id": str(plan["id"]),
            "title": str(plan["name"]),
            "description": str(plan.get("description") or "Assinatura mensal manual"),
            "quantity": 1,
            "currency_id": "BRL",
            "unit_price": float(Decimal(str(payment["amount"]))),
        }],
        "payer": {"email": email},
        "external_reference": payment_id,
        "notification_url": f"{public_url}/payments/webhook/mp",
        "back_urls": {
            "success": return_base + "&checkout=success",
            "pending": return_base + "&checkout=pending",
            "failure": return_base + "&checkout=failure",
        },
        "auto_return": "approved",
        "payment_methods": {"excluded_payment_types": excluded},
        "statement_descriptor": "INSTRUMENTALIST",
        "metadata": {"payment_id": payment_id, "method_requested": method},
    }
    preference = _mp_request("POST", "/checkout/preferences", body, idempotency_key=payment_id)
    checkout_url = preference.get("init_point")
    if _env("MP_ENV", "sandbox").lower() != "production":
        checkout_url = preference.get("sandbox_init_point") or checkout_url
    if not checkout_url:
        raise PaymentError("Mercado Pago não retornou o endereço do checkout.", 502)
    _update_provider_data(payment_id, "mercadopago", provider_reference=str(preference.get("id") or ""))
    return {"payment_id": payment_id, "status": "pending", "method": method,
            "checkout_url": checkout_url, "expires_at": None}


def _mp_get_payment(mp_id: str) -> dict:
    return _mp_request("GET", f"/v1/payments/{mp_id}")


def _mp_search_reference(reference: str) -> Optional[dict]:
    query = urlencode({"external_reference": reference, "sort": "date_created", "criteria": "desc", "limit": "10"})
    result = _mp_request("GET", f"/v1/payments/search?{query}")
    rows = result.get("results") or []
    return rows[0] if rows else None


def _mp_status(data: dict) -> str:
    status = str(data.get("status") or "").lower()
    if status == "approved": return "approved"
    if status in {"rejected", "cancelled", "canceled"}: return "rejected" if status == "rejected" else "canceled"
    if status in {"refunded", "partially_refunded"}: return "refunded"
    if status in {"charged_back", "charged_back_pending"}: return "charged_back"
    if status in {"expired"}: return "expired"
    return "pending"


def _same_amount(left: Any, right: Any) -> bool:
    try:
        return Decimal(str(left)).quantize(Decimal("0.01")) == Decimal(str(right)).quantize(Decimal("0.01"))
    except (InvalidOperation, TypeError, ValueError):
        return False


def _expired(value: Optional[str]) -> bool:
    if not value: return False
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return parsed <= datetime.now(timezone.utc)
    except (ValueError, TypeError):
        return False


def _sync_mp_payment(payment: dict, mp_data: Optional[dict] = None) -> dict:
    mp_data = mp_data or ( _mp_get_payment(str(payment["provider_payment_id"]))
                            if payment.get("provider_payment_id") else _mp_search_reference(payment["id"]) )
    if not mp_data:
        return payment
    if str(mp_data.get("external_reference") or "") != str(payment["id"]):
        raise PaymentError("A referência informada pelo Mercado Pago não confere.", 409)
    if str(mp_data.get("currency_id") or "BRL") != "BRL" or not _same_amount(mp_data.get("transaction_amount"), payment.get("amount")):
        raise PaymentError("Valor/moeda do pagamento não confere com o plano.", 409)
    status = _mp_status(mp_data)
    payment_type = mp_data.get("payment_type_id")
    method = payment_type if payment_type in ("credit_card", "debit_card", "account_money") else None
    _finalize(payment["id"], status, provider_payment_id=str(mp_data.get("id") or "") or None,
              method=method, paid_at=mp_data.get("date_approved"))
    return _load_payment(payment["id"]) or payment


# ---------- API usada pelo site e pelo app ----------
def create_purchase(token: str, payload: dict) -> Response:
    try:
        user = _auth_user(token)
        plan_id = str(payload.get("plan_id") or "")
        method = str(payload.get("payment_method") or "")
        if not is_uuid(plan_id):
            return {"success": False, "message": "Plano não encontrado.", "field": "plan_id"}, 404
        if method not in ("pix", "credit_card", "debit_card", "free"):
            return {"success": False, "message": "Escolha Pix, cartão de crédito ou cartão de débito.", "field": "payment_method"}, 400
        purchase = _admin_rpc("create_real_plan_purchase", {
            "p_user_id": user["id"], "p_plan_id": plan_id, "p_payment_method": method,
        })
        if not isinstance(purchase, dict) or not purchase.get("payment_id"):
            raise PaymentError("O banco não confirmou a criação da cobrança.", 502)
        if purchase.get("payment_status") == "approved":
            return {"success": True, "purchase": purchase, "payment": {
                "payment_id": purchase["payment_id"], "status": "approved", "method": "free"}}, 200
        payment = _load_payment(str(purchase["payment_id"]))
        if not payment:
            raise PaymentError("A cobrança foi criada, mas não foi localizada no histórico.", 502)
        plan = {"id": purchase["plan_id"], "name": purchase["plan_name"], "description": "Plano Individual"}
        try:
            if method == "pix":
                details = _create_bb_pix(payment, plan)
            else:
                details = _create_mp_checkout(payment, plan, str(user.get("email") or ""), method)
        except PaymentError:
            # Não deixa cobranças sem URL/código utilizável em estado indefinido.
            try:
                _finalize(payment["id"], "rejected", method=method)
            except Exception:
                pass
            raise
        return {"success": True, "purchase": purchase, "payment": details}, 200
    except SupabaseError as error:
        return {"success": False, "message": error.message}, error.status
    except PaymentError as error:
        return {"success": False, "message": str(error)}, error.status
    except Exception:
        return {"success": False, "message": "Não foi possível iniciar o pagamento. Verifique as configurações do servidor."}, 500


def _purchase_from_row(payment: dict) -> dict:
    subscriptions = _admin_select("user_subscriptions", {
        "select": "id,plan_id,plan_name_snapshot,amount_snapshot,billing_period_snapshot,duration_days_snapshot,status,start_date,end_date",
        "id": f"eq.{payment['subscription_id']}", "limit": "1",
    })
    sub = subscriptions[0] if subscriptions else {}
    return {
        "payment_id": payment["id"],
        "subscription_id": payment["subscription_id"],
        "plan_id": sub.get("plan_id"),
        "plan_name": sub.get("plan_name_snapshot") or "Plano",
        "amount": payment.get("amount"),
        "payment_status": payment.get("status"),
        "subscription_status": sub.get("status"),
        "start_date": sub.get("start_date"), "end_date": sub.get("end_date"),
        "payment_method": payment.get("payment_method"),
    }


def payment_status(token: str, payment_id: str) -> Response:
    try:
        user = _auth_user(token)
        if not is_uuid(payment_id):
            return {"success": False, "message": "Pagamento não encontrado."}, 404
        payment = _load_payment(payment_id)
        if not payment or payment.get("user_id") != user.get("id"):
            return {"success": False, "message": "Pagamento não encontrado."}, 404
        if payment.get("status") == "pending":
            if payment.get("provider") == "bb_pix":
                payment = _sync_bb_payment(payment)
            elif payment.get("provider") == "mercadopago":
                payment = _sync_mp_payment(payment)
        return {"success": True, "payment": {
            "payment_id": payment["id"], "status": payment.get("status"),
            "method": payment.get("payment_method"), "expires_at": payment.get("expires_at"),
        }, "purchase": _purchase_from_row(payment)}, 200
    except SupabaseError as error:
        return {"success": False, "message": error.message}, error.status
    except PaymentError as error:
        return {"success": False, "message": str(error)}, error.status
    except Exception:
        return {"success": False, "message": "Não foi possível consultar este pagamento."}, 500


def handle_bb_webhook(secret: str, payload: dict) -> Response:
    expected = _env("BB_WEBHOOK_SECRET")
    if not expected or not hmac.compare_digest(secret or "", expected):
        return {"success": False, "message": "Notificação não autorizada."}, 403
    try:
        items = payload.get("pix") if isinstance(payload, dict) else None
        for item in items or []:
            txid = str(item.get("txid") or "")
            payment = _bb_find_by_txid(txid)
            if payment and payment.get("status") in {"pending", "canceled"}:
                # Nunca confia no corpo recebido: consulta a cobrança diretamente ao BB.
                _sync_bb_payment(payment)
        return {"success": True}, 200
    except (PaymentError, SupabaseError):
        return {"success": False, "message": "Não foi possível validar a notificação do BB."}, 503


def _valid_mp_signature(signature: str, request_id: str, data_id: str, secret: str) -> bool:
    parts = {}
    for component in (signature or "").split(","):
        if "=" in component:
            key, value = component.strip().split("=", 1)
            parts[key] = value
    ts, received = parts.get("ts"), parts.get("v1")
    if not ts or not received or not request_id or not data_id:
        return False
    manifest = f"id:{data_id.lower()};request-id:{request_id};ts:{ts};"
    expected = hmac.new(secret.encode(), manifest.encode(), hashlib.sha256).hexdigest()
    return hmac.compare_digest(received, expected)


def handle_mp_webhook(signature: str, request_id: str, data_id: str, payload: dict) -> Response:
    secret = _env("MP_WEBHOOK_SECRET")
    if not secret or not _valid_mp_signature(signature, request_id, data_id, secret):
        return {"success": False, "message": "Notificação não autorizada."}, 403
    try:
        if str((payload or {}).get("type") or "") not in ("payment", ""):
            return {"success": True}, 200
        mp_data = _mp_get_payment(str(data_id))
        reference = str(mp_data.get("external_reference") or "")
        if not is_uuid(reference):
            return {"success": True}, 200
        payment = _load_payment(reference)
        if payment and payment.get("status") in {"pending", "canceled"} and payment.get("provider") == "mercadopago":
            _sync_mp_payment(payment, mp_data)
        return {"success": True}, 200
    except (PaymentError, SupabaseError):
        return {"success": False, "message": "Não foi possível validar a notificação do Mercado Pago."}, 503


def webhook_bb_url() -> str:
    return _env("BB_WEBHOOK_URL")
