"""Política de senha, limite de tentativas, rotas e aceite obrigatório no cadastro."""

import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "BackEnd"))

import auth  # noqa: E402
import privacy  # noqa: E402
import security  # noqa: E402
import server  # noqa: E402


class PasswordPolicyTest(unittest.TestCase):
    def test_rejects_weak_passwords(self):
        self.assertIsNotNone(security.password_problem("abc12"))       # curta
        self.assertIsNotNone(security.password_problem("somenteletras"))
        self.assertIsNotNone(security.password_problem("12345678"))
        self.assertIsNotNone(security.password_problem("a1" * 40))     # > 72
        self.assertIsNotNone(security.password_problem(None))

    def test_accepts_letters_and_numbers(self):
        self.assertIsNone(security.password_problem("violao2026"))
        self.assertIsNone(security.password_problem("Música e 1 acorde"))


class RateLimiterTest(unittest.TestCase):
    def test_blocks_after_limit(self):
        limiter = security.RateLimiter()
        for _ in range(3):
            self.assertTrue(limiter.hit("login:1.2.3.4", 3, 60)[0])
        allowed, retry = limiter.hit("login:1.2.3.4", 3, 60)
        self.assertFalse(allowed)
        self.assertGreater(retry, 0)
        self.assertTrue(limiter.hit("login:5.6.7.8", 3, 60)[0])  # outro IP não é afetado


class RoutesTest(unittest.TestCase):
    def test_exact_and_param_routes(self):
        route, params, _ = server.find_route("PATCH", "/admin/content/abc")
        self.assertIsNotNone(route)
        self.assertEqual(params, ("abc",))
        route, params, _ = server.find_route("DELETE", "/admin/content/abc/exercise")
        self.assertEqual(params, ("abc",))
        self.assertEqual(route.method, "DELETE")

    def test_wrong_method_is_detected(self):
        route, _, other_method = server.find_route("DELETE", "/login")
        self.assertIsNone(route)
        self.assertTrue(other_method)

    def test_public_routes_are_explicit(self):
        public = {r.path for r in server.ROUTES if not r.auth}
        self.assertEqual(public, {
            "/instruments", "/register", "/login", "/recover", "/refresh", "/payments/webhook/bb", "/payments/webhook/mp",
        })

    def test_sensitive_routes_are_rate_limited(self):
        limited = {r.path: r.limit for r in server.ROUTES if r.limit}
        for path in ("/login", "/register", "/recover", "/me/password", "/me/email", "/me/delete", "/me/export"):
            self.assertIn(path, limited)


class RegisterConsentTest(unittest.TestCase):
    def test_requires_terms(self):
        with mock.patch.object(auth, "_valid_instrument_slug", return_value=True), \
             mock.patch.object(auth, "supabase_auth_request") as request:
            body, status = auth.register_user("Ana Souza", "ana@exemplo.com", "violao2026", "violao", None, False)
        self.assertEqual(status, 400)
        self.assertEqual(body["field"], "terms")
        request.assert_not_called()

    def test_sends_terms_version(self):
        with mock.patch.object(auth, "_valid_instrument_slug", return_value=True), \
             mock.patch.object(auth, "supabase_auth_request", return_value=(True, {}, 200)) as request:
            _, status = auth.register_user("Ana Souza", "ana@exemplo.com", "violao2026", "violao", None, True, "mobile")
        self.assertEqual(status, 201)
        metadata = request.call_args[0][1]["data"]
        self.assertEqual(metadata["terms_version"], auth.LEGAL_VERSION)
        self.assertEqual(metadata["consent_source"], "mobile")


class DeleteAccountTest(unittest.TestCase):
    def test_requires_confirmation_word(self):
        body, status = privacy.delete_my_account("token", {"confirmation": "sim", "current_password": "x"})
        self.assertEqual(status, 400)
        self.assertEqual(body["field"], "confirmation")


if __name__ == "__main__":
    unittest.main()
