"""Registra/atualiza o webhook Pix do BB depois de publicar o backend."""
import json

import payment_gateway


if __name__ == "__main__":
    try:
        result = payment_gateway.register_bb_webhook()
        print(json.dumps(result, ensure_ascii=False, indent=2))
        print("Webhook BB registrado. Confirme no Portal Developers e no servidor HTTPS/mTLS.")
    except payment_gateway.PaymentError as error:
        raise SystemExit(f"Não foi possível registrar o webhook: {error}")
