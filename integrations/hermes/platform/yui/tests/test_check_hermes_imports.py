"""The host check names the first plugin module that cannot import on a bare Hermes root."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "check_hermes_imports.py"


def test_the_check_names_the_first_module_that_cannot_import(tmp_path):
    result = subprocess.run(
        [sys.executable, "-I", str(SCRIPT), str(tmp_path)],
        capture_output=True,
        text=True,
        check=False,
    )

    assert result.returncode == 1
    assert result.stdout.splitlines()[0] == (
        "FAIL yui.src.asks.clarify: ModuleNotFoundError: No module named 'agent'"
    )
