#!/usr/bin/env python3
"""Allocate and check appstruct task keys.

A key is ``T<number>-<LANE>-<nonce>``: the number orders the work, the lane is
the area (CORE, SITE, or a component name like CACHE), and the nonce is five
Crockford Base32 characters minted at allocation so two people cannot pick the
same key in parallel. This is the system mycelium and synmergia use.

    python scripts/task_ids.py next --lane CORE
    python scripts/task_ids.py next --lane CACHE --count 3
    python scripts/task_ids.py check

`check` scans ``labs/TASKS.md``, ``lib/*/labs/TASKS.md``, ``labs/reports/`` and,
with ``--github``, open pull requests. It exits 1 on a duplicate canonical key,
two lanes claiming one number, or a report naming a key no TASKS.md lists.
"""

from __future__ import annotations

import argparse
import json
import re
import secrets
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
NONCE_LEN = 5
LANE = r"[A-Z][A-Z0-9]{1,11}"
KEY = re.compile(rf"\bT(\d{{3,}})-({LANE})-([{ALPHABET}]{{{NONCE_LEN}}})\b")
SHORT = re.compile(rf"\bT\d{{1,2}}-{LANE}-[{ALPHABET}]{{{NONCE_LEN}}}\b")


def task_files() -> list[Path]:
    files = [ROOT / "labs" / "TASKS.md"]
    files += sorted((ROOT / "lib").glob("*/labs/TASKS.md"))
    return [f for f in files if f.exists()]


def scan() -> list[tuple[str, str, str, str]]:
    """(key, number, lane, where) for every key written in the tree."""
    found = []
    for path in task_files():
        for m in KEY.finditer(path.read_text()):
            num, lane, nonce = m.group(1), m.group(2), m.group(3)
            found.append((f"T{num}-{lane}-{nonce}", num, lane, str(path.relative_to(ROOT))))
    return found


def scan_prs() -> list[tuple[str, str, str, str]]:
    if not shutil.which("gh"):
        return []
    try:
        out = subprocess.run(
            ["gh", "pr", "list", "--state", "open", "--limit", "100", "--json", "number,title,body"],
            capture_output=True, text=True, check=True,
        ).stdout
    except subprocess.CalledProcessError:
        return []
    found = []
    for pr in json.loads(out or "[]"):
        for m in KEY.finditer(f"{pr['title']}\n{pr.get('body') or ''}"):
            num, lane, nonce = m.group(1), m.group(2), m.group(3)
            found.append((f"T{num}-{lane}-{nonce}", num, lane, f"PR #{pr['number']}"))
    return found


def next_keys(lane: str, count: int, include_github: bool) -> list[str]:
    keys = scan() + (scan_prs() if include_github else [])
    numbers = [int(k[1]) for k in keys] + [0]
    start = max(numbers) + 1
    return [
        f"T{start + i:03d}-{lane}-{''.join(secrets.choice(ALPHABET) for _ in range(NONCE_LEN))}"
        for i in range(count)
    ]


def check(include_github: bool) -> int:
    keys = scan() + (scan_prs() if include_github else [])
    problems = []

    seen: dict[str, str] = {}
    for key, _, _, where in keys:
        if key in seen:
            problems.append(f"duplicate key {key}: {seen[key]} and {where}")
        seen.setdefault(key, where)

    by_number: dict[str, set[str]] = {}
    for key, num, lane, where in keys:
        by_number.setdefault(num, set()).add(f"{lane} ({where})")
    for num, lanes in sorted(by_number.items()):
        if len({l.split(" (")[0] for l in lanes}) > 1:
            problems.append(f"T{num} claimed by more than one lane: {', '.join(sorted(lanes))}")

    for path in task_files():
        for short in SHORT.findall(path.read_text()):
            problems.append(f"{path.relative_to(ROOT)}: {short} needs three digits, e.g. T001-...")

    for report in sorted((ROOT / "labs" / "reports").glob("*.md")):
        named = {m[0] for m in KEY.findall(report.read_text())}
        for key in named:
            if key not in seen:
                problems.append(f"{report.relative_to(ROOT)} names {key}, which no TASKS.md lists")

    if problems:
        for p in problems:
            print(f"task keys: {p}")
        print(f"task keys: FAIL ({len(problems)} problem(s), {len(keys)} key(s))")
        return 1
    print(f"task keys: PASS ({len(keys)} key(s))")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)

    nxt = sub.add_parser("next", help="mint the next key(s) for a lane")
    nxt.add_argument("--lane", required=True, help="CORE, SITE, or a component name")
    nxt.add_argument("--count", type=int, default=1)
    nxt.add_argument("--github", action="store_true", help="also scan open pull requests")

    chk = sub.add_parser("check", help="validate every key in the tree")
    chk.add_argument("--github", action="store_true", help="also scan open pull requests")

    args = ap.parse_args()
    if args.cmd == "next":
        if not re.fullmatch(LANE, args.lane):
            print(f"task keys: lane must match {LANE}", file=sys.stderr)
            return 2
        for key in next_keys(args.lane, args.count, args.github):
            print(key)
        return 0
    return check(args.github)


if __name__ == "__main__":
    raise SystemExit(main())
