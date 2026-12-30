"""Scan a built yui-hermes tree with Hermes's plugin scanner and name each high or critical finding."""

from __future__ import annotations

import sys
from pathlib import Path

SOURCE = "https://github.com/yw0nam/yui-hermes"


def main(argv: list[str]) -> int:
    if len(argv) != 3:
        print(f"usage: {Path(argv[0]).name} <hermes-root> <plugin-dir>", file=sys.stderr)
        return 2
    sys.path[:0] = [str(Path(argv[1]).resolve())]
    from hermes_cli.plugins_install_scan import scan_plugin

    result = scan_plugin(Path(argv[2]), SOURCE)
    for finding in result.findings:
        if finding.severity in ("high", "critical"):
            print(f"{finding.severity} {finding.pattern_id} {finding.file}:{finding.line}")
    print(f"verdict: {result.verdict}")
    return 0 if result.verdict == "safe" else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
