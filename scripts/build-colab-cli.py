"""Gera o pacote do `colab` que não precisa de Python (PyInstaller, modo pasta: abre tão rápido quanto o instalado).

Uso: python scripts/build-colab-cli.py dist/colab-cli-<plataforma>.tar.gz
Instala no Python atual o PyInstaller e o google-colab-cli da release MAIS RECENTE do repositório do Google
(COLAB_CLI_REF=<tag|branch|commit> escolhe outra). Se o CLI novo não tiver o que a skill usa, o build falha.
"""
import hashlib, os, re, shutil, subprocess, sys, sysconfig, tarfile, tempfile
from importlib import metadata
from pathlib import Path

REPO = "https://github.com/googlecolab/google-colab-cli"
# comandos e opções que os scripts e o painel usam
NEEDS = {"new": ["--session", "--gpu", "--tpu", "--high-mem"], "exec": ["--session", "--timeout"], "stop": ["--session"],
         "status": ["--session"], "upload": ["--session"], "restart-kernel": ["--session"], "sessions": [], "usage": [], "run": []}


# entrada do executável. O `colab ssh` se chama de novo como `<python> -m colab_cli.cli ...`; aqui o "python" é o próprio exe
ENTRY = """import sys
from colab_cli.cli import main
if sys.argv[1:3] == ["-m", "colab_cli.cli"]:
    del sys.argv[1:3]
main()
"""


def latest_tag(ls_remote: str) -> str:
    """Maior tag vX.Y.Z da saída de `git ls-remote --tags` (pré-releases ficam de fora)."""
    tags = re.findall(r"refs/tags/(v(\d+)\.(\d+)\.(\d+))$", ls_remote, re.M)
    return max(tags, key=lambda t: tuple(map(int, t[1:])))[0]


def missing_options(help_text: str, opts: list) -> list:
    """Opções que não aparecem na ajuda. Tira as cores antes: o CI as força e elas partem o nome da opção."""
    plain = re.sub(r"\x1b\[[0-9;]*m", "", help_text)
    return [o for o in opts if o not in plain]


def package_version(cli_version: str, script: bytes) -> str:
    """Nome da pasta instalada: muda junto com o empacotamento, para um conserto não ser pulado."""
    return f"{cli_version}+{hashlib.sha256(script).hexdigest()[:8]}"


def run(*args, **kw):
    return subprocess.run([str(a) for a in args], check=True, stdin=subprocess.DEVNULL, **kw)


def main(out: Path):
    ref = os.environ.get("COLAB_CLI_REF") or latest_tag(
        run("git", "ls-remote", "--tags", "--refs", REPO, capture_output=True, text=True).stdout)
    print(f"google-colab-cli: {ref}", flush=True)
    run(sys.executable, "-m", "pip", "install", "-q", "pyinstaller", f"google-colab-cli @ git+{REPO}@{ref}")
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        (tmp / "colab_main.py").write_text(ENTRY, encoding="utf-8")
        run(sys.executable, "-m", "PyInstaller", "--onedir", "--name", "colab", "--log-level", "ERROR",
            "--collect-all", "colab_cli", "--collect-all", "jupyter_kernel_client",
            "--copy-metadata", "google-colab-cli", "colab_main.py", cwd=tmp)
        pkg = tmp / "dist" / "colab"
        exe = pkg / ("colab.exe" if sys.platform == "win32" else "colab")
        # prova de que o pacote roda sozinho e ainda tem tudo o que usamos
        run(exe, "version")
        run(exe, "-m", "colab_cli.cli", "version")   # é como o `colab ssh` se chama
        env = {**os.environ, "NO_COLOR": "1", "COLUMNS": "200", "PYTHONIOENCODING": "utf-8"}
        for cmd, opts in NEEDS.items():
            text = run(exe, cmd, "--help", capture_output=True, encoding="utf-8", env=env).stdout
            missing = missing_options(text, opts)
            if missing:
                sys.exit(f"o `colab {cmd}` de {ref} não tem mais: {', '.join(missing)}")
        (pkg / "VERSION").write_text(package_version(metadata.version("google-colab-cli"), Path(__file__).read_bytes()) + "\n",
                                     encoding="utf-8")
        # licenças do que vai junto: Python, o CLI e as dependências
        lic = pkg / "licenses"
        lic.mkdir()
        for d in metadata.distributions():
            for f in d.files or []:
                if f.name.upper().startswith(("LICENSE", "COPYING", "NOTICE")) and d.locate_file(f).is_file():
                    shutil.copy(d.locate_file(f), lic / f"{d.metadata['Name']}-{f.name}")
        for f in (Path(sys.base_prefix) / "LICENSE.txt", Path(sysconfig.get_path("stdlib")) / "LICENSE.txt"):
            if f.is_file():
                shutil.copy(f, lic / "Python-LICENSE.txt")
        out.parent.mkdir(parents=True, exist_ok=True)
        with tarfile.open(out, "w:gz") as t:
            for f in sorted(pkg.iterdir()):
                t.add(f, arcname=f.name)
    print(f"{out.name}: {out.stat().st_size / 1e6:.0f} MB")


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve())
