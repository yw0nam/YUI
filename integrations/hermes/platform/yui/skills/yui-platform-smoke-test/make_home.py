"""Create a temporary Hermes home for the yui platform smoke test and print its path."""

from __future__ import annotations

import argparse
import json
import shlex
import shutil
import subprocess
import tempfile
from pathlib import Path

PLUGIN = Path(__file__).resolve().parents[2]
CONFIG = """model:
  default: %(default)s
  provider: %(provider)s
plugins: {enabled: [yui]}
platforms: {yui: {enabled: true, host: 127.0.0.1, port: %(port)s, key: %(key)s}}
platform_toolsets: {yui: [yui, no_mcp], cron: [yui, no_mcp]}
display: {platforms: {yui: {show_reasoning: false}}}
"""


def run(argv: list[str], cwd: Path | None = None) -> str:
    result = subprocess.run(argv, cwd=cwd, capture_output=True, text=True, timeout=60, check=False)
    if result.returncode:
        detail = (result.stderr or result.stdout).strip() or f"exit {result.returncode}"
        raise SystemExit(f"make_home: {' '.join(argv[:2])} failed: {detail}")
    return result.stdout.strip()


def wrapper(home: Path, source: Path, python: str) -> str:
    q = shlex.quote
    return (
        "#!/bin/sh\n"
        f"export HERMES_HOME={q(str(home))}\n"
        f"export HERMES_INSTALL_STATE_DIR={q(str(home / 'install-state'))}\n"
        f"export PYTHONPATH={q(str(source))}\n"
        f'exec {q(python)} -m hermes_cli.main "$@"\n'
    )


def host_facts() -> tuple[Path, str, str, str]:
    version = run(["hermes", "--version"]).splitlines()
    directory = next((line for line in version if line.startswith("Install directory:")), "")
    if not directory:
        raise SystemExit("make_home: hermes --version printed no 'Install directory:' line")
    source = Path(directory.split(":", 1)[1].strip())
    model = []
    for key in ("model.default", "model.provider"):
        value = run(["hermes", "config", "get", key])
        if not value:
            raise SystemExit(f"make_home: hermes config get {key} is empty; set the host's model first")
        model.append(value)
    try:
        runtime = json.loads(run(["hermes", "--print-runtime-command"]))
    except json.JSONDecodeError as exc:
        raise SystemExit(f"make_home: hermes --print-runtime-command printed no JSON: {exc}") from exc
    if not isinstance(runtime, list) or not runtime or not isinstance(runtime[0], str):
        raise SystemExit("make_home: hermes --print-runtime-command printed no interpreter")
    code = (
        "import sys; from pathlib import Path; from pm.environments import project_python; "
        "print(project_python(Path(sys.argv[1])))"
    )
    python = run([runtime[0], "-B", "-c", code, str(source)], source)
    return source, model[0], model[1], python


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--key", required=True)
    args = parser.parse_args()
    source, default, provider, python = host_facts()
    home = Path(tempfile.mkdtemp(prefix="yui-smoke-"))
    try:
        q = json.dumps
        values = {"default": q(default), "provider": q(provider), "port": args.port, "key": q(args.key)}
        (home / "config.yaml").write_text(CONFIG % values, encoding="utf-8")
        (home / "plugins").mkdir()
        (home / "plugins" / "yui").symlink_to(PLUGIN)
        (home / "auth.json").symlink_to(Path.home() / ".hermes" / "auth.json")
        (home / "install-state").mkdir()
        launcher = home / "hermes"
        launcher.write_text(wrapper(home, source, python), encoding="utf-8")
        launcher.chmod(0o755)
    except BaseException:
        shutil.rmtree(home, ignore_errors=True)
        raise
    print(home)


if __name__ == "__main__":
    main()
