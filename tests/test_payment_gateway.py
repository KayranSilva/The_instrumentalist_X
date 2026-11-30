import hashlib
import hmac
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "BackEnd"))

import payment_gateway


class PaymentGatewayTests(unittest.TestCase):
    def test_pix_txid_is_alphanumeric_and_valid_length(self):
        value = payment_gateway._txid("12345678-1234-4abc-8def-123456789012")
        self.assertEqual(value, "1234567812344abc8def123456789012")
        self.assertEqual(len(value), 32)
        self.assertTrue(value.isalnum())

    def test_amount_uses_two_decimal_places(self):
        self.assertTrue(payment_gateway._same_amount("29.99", "29.990"))
        self.assertFalse(payment_gateway._same_amount("29.98", "29.99"))
        self.assertFalse(payment_gateway._same_amount("not-money", "29.99"))

    def test_marketplace_status_mapping(self):
        self.assertEqual(payment_gateway._mp_status({"status": "approved"}), "approved")
        self.assertEqual(payment_gateway._mp_status({"status": "in_process"}), "pending")
        self.assertEqual(payment_gateway._mp_status({"status": "rejected"}), "rejected")
        self.assertEqual(payment_gateway._mp_status({"status": "refunded"}), "refunded")

    def test_mercado_pago_webhook_hmac_manifest(self):
        secret = "test-secret"
        request_id = "request-42"
        data_id = "123456"
        timestamp = "1700000000"
        manifest = f"id:{data_id};request-id:{request_id};ts:{timestamp};"
        digest = hmac.new(secret.encode(), manifest.encode(), hashlib.sha256).hexdigest()
        self.assertTrue(payment_gateway._valid_mp_signature(
            f"ts={timestamp},v1={digest}", request_id, data_id, secret
        ))
        self.assertFalse(payment_gateway._valid_mp_signature(
            "ts=1,v1=bad", request_id, data_id, secret
        ))


if __name__ == "__main__":
    unittest.main()
