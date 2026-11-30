"""Atalho de compatibilidade: `python BackEnd/login.py` continua subindo o
servidor. O código foi dividido em server.py (rotas/HTTP), auth.py,
account.py, privacy.py, users.py e security.py."""

from server import run_server

if __name__ == "__main__":
    run_server()
