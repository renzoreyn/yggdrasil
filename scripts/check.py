"""Checks this repository before it is published: expected files only, data as approved, nothing private, no broken links."""
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EXPORT = ROOT / "site" / "export"
ALLOWED = re.compile(r"README\.md|\.gitignore|\.gitattributes|\.github/workflows/pages\.yml|scripts/(check\.py|grid\.mjs)|docs/images/[a-z-]+\.(jpg|webp)"
                     r"|site/((index|observatory)\.html|\.nojekyll|css/[a-z]+\.css|js/[a-z]+\.js|export/(manifest\.json|data/[a-z]+\.json|atlas/[a-z]+\.webp|cells/[a-z]+\.gz))")
PRIVATE = {
    "key": r"-----BEGIN [A-Z ]*PRIVATE KEY|\bgh[pousr]_\w{20,}|\bgithub_pat_\w{20,}|\b(?:AKIA|ASIA)[0-9A-Z]{16}\b|\bsk-[\w-]{20,}",
    "address": r"(?i)(?<![\w.+-])[a-z0-9][\w.%+-]*@(?:[a-z0-9-]+\.)+(?:com|net|org|io|dev|studio)\b",
    "local path": r"(?i)(?<![a-z0-9])[a-z]:[\\/](?!/)\w|/(?:home|users)/[a-z0-9]",
}


def problems():
    names = subprocess.run(["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"], cwd=ROOT, check=True, capture_output=True).stdout.decode().split("\0")[:-1]
    for name in names:
        path = ROOT / name
        if not ALLOWED.fullmatch(name) or path.is_symlink():
            yield f"{name}: not a file this repository should hold"
        elif path.suffix not in (".webp", ".jpg", ".gz") and name != "scripts/check.py":
            text = path.read_text("utf8")
            for what, pattern in PRIVATE.items():
                if re.search(pattern, text):
                    yield f"{name}: looks like it contains a {what}"

    listed = {f["path"]: f["sha256"] for f in json.loads((EXPORT / "manifest.json").read_text("utf8"))["files"]}
    found = {p.relative_to(EXPORT).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in EXPORT.rglob("*") if p.is_file() and p.name != "manifest.json"}
    for name in sorted(listed.keys() | found.keys()):
        if listed.get(name) != found.get(name):
            yield f"site/export/{name}: not what the manifest lists"

    for name in ("index.html", "observatory.html"):
        page = (ROOT / "site" / name).read_text("utf8")
        ids = set(re.findall(r'\bid="([^"]+)"', page))
        for link in re.findall(r'(?:href|src)="([^"]+)"', page):
            if link.startswith("#"):
                if link[1:] not in ids:
                    yield f"{name}: no target for {link}"
            elif not re.match(r"https://|data:", link) and not (ROOT / "site" / link.partition("#")[0]).is_file():
                yield f"{name}: {link} does not exist"
    for link in re.findall(r"\]\(([^)#]+)\)|<img[^>]+src=\"([^\"]+)\"", (ROOT / "README.md").read_text("utf8")):
        link = link[0] or link[1]
        if not link.startswith("https://") and not (ROOT / link).exists():
            yield f"README.md: {link} does not exist"


found = list(problems())
print("\n".join(found) or "All checks passed")
sys.exit(bool(found))
