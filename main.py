"""ASGI entrypoint when running uvicorn from the project root.

Usage:
    uvicorn main:app --reload --reload-dir backend --port 8000
"""
import importlib.util
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent / "backend"
sys.path.insert(0, str(BACKEND_DIR))

_spec = importlib.util.spec_from_file_location("backend_main", BACKEND_DIR / "main.py")
_backend = importlib.util.module_from_spec(_spec)
sys.modules["backend_main"] = _backend
_spec.loader.exec_module(_backend)

app = _backend.app
