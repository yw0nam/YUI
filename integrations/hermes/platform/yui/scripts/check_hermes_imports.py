"""Import every yui plugin module on a real Hermes host and name each one that fails."""

from __future__ import annotations

import importlib
import pkgutil
import sys
import traceback
from pathlib import Path

failures = 0


def report(name: str, error: BaseException) -> None:
    global failures
    failures += 1
    print(f"FAIL {name}: {type(error).__name__}: {error}", flush=True)
    traceback.print_exception(error)


def load(name: str) -> bool:
    try:
        importlib.import_module(name)
    except Exception as error:  # noqa: BLE001 - an import can raise anything, and each failure is the finding
        report(name, error)
        return False
    return True


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print(f"usage: {Path(argv[0]).name} <hermes-root>", file=sys.stderr)
        return 2
    sys.path[:0] = [str(Path(argv[1]).resolve()), str(Path(__file__).resolve().parents[2])]

    if not load("yui"):
        return 1
    yui = sys.modules["yui"]
    count = 1

    def onerror(name: str) -> None:
        # walk_packages hands over only the name: import it again for the exception it raises.
        load(name)

    for module in pkgutil.walk_packages(yui.__path__, "yui.", onerror):
        if load(module.name):
            count += 1

    if failures:
        return 1
    print(f"OK {count} modules")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
