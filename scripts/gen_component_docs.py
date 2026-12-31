#!/usr/bin/env python3
"""Render each component as a repo: README crosslinks, AGENTS.md, DEPLOY.md and
labs/prd-<name>.md.

Tasks are not rendered: they live in the repo store at labs/tasks/<LANE>.md, one
file per lane, so a component's work never edits a file another component's work
also edits.

Content only the author knows (purpose, what it refuses, open work) lives in
DATA. Everything else — surface, dependencies, version, test count — is read
from the package, so the docs cannot drift from the code.

    python scripts/gen_component_docs.py            # write
    python scripts/gen_component_docs.py --check    # exit 1 on drift

`npm run check` runs the `--check` form, so a hand-edit to a generated file fails
CI on the pull request that makes it instead of surviving until the next
regeneration silently deletes it. `server` lost its `./fetch` entry point from
AGENTS.md that way. Change DATA, not the file.

Two optional DATA keys cover a package whose shape the default template cannot
guess: `surface` (what `src/index.ts` is not the whole of) and `files` (extra
rows for the layout block).
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

# Which lane file owns each component. The map is data, not a convention, because
# two components do not follow the "name uppercased" rule: `payments` keeps the
# lane it already had, and `tasks` shares the repo-level CORE lane rather than
# claiming a lane of its own.
LANES = json.loads((ROOT / "labs/tasks/components.json").read_text())["components"]

SITE = "https://creadev.org"
PROJECT = "https://appstruct.creadev.org"
DOCS = "https://docs.creadev.org/appstruct"
REPO = "https://github.com/dhaupin/appstruct"

DATA = {
    "assistant": dict(
        purpose="The frame an assistant runs in: a guide in four plain files, an inbox that wakes it once per event, a toolbelt where every tool has a dry-run `plan` and a `commit` that leaves a receipt, memory with a word search and a bounded scratchpad page, a closed refusal registry, and a one-turn runner over a task store. A traveller - vant's `tr/1` envelope, a pipestruct permission set, a bridgestruct org/role policy, or a bare `can(tool)` - answers who it may speak for, what object it may touch and what it may spend, and a grant gates everything that leaves the frame. It runs with `bridgestruct`, `pipestruct` and `vant` absent, and a tool whose peer is missing refuses by name instead of failing at call time.",
        refuses=["Holding a provider, a key or a prompt format. The model is a function the caller passes, and one turn is one call to it.",
                 "Looping the model on its own. `continue` exists, but `maxContinues` and `maxDepth` default to 0, so a chain is opt-in and bounded, and a limit stops it and asks a person.",
                 "Importing appstruct, or re-exporting a peer. The dependency arrow points up, and a peer is probed at runtime, never declared.",
                 "Keeping memory durable: `snapshot()` and `restore()` are the seam, and a database is the caller's.",
                 "Treating the guide as a security boundary. A scope line that says \"may not write files\" stops nothing; the policy is the boundary.",
                 "A second copy of what \"claimable\" means: `nextTasks` from `@creadev.org/tasks` decides, through the board port.",
                 "Trusting a traveller it cannot place. An unreadable shape, a missing identity or a lease stamp that will not parse is a refusal with a code, never a quiet allow.",
                 "Deciding what a loop means. The breaker is a pure function over a turn stream and the frame only marks and stops; the thresholds are pipestruct's when it is present, and the defaults otherwise."],
        parts=[("Caps and continuation",
                """`status()` reports the turns used, the cap the provider exposed and whether the
last reply was capped. A provider that says nothing reports no cap; one that says
`finishReason: length` reports `capped: true`.

`continue()` is a `send` with a continuation flag, not a second code path. The
same policy runs, the same dry run applies, and the model sees
`continuation: true` and the depth of the chain.

Both limits are **bounded and opt-in**: `maxContinues` and `maxDepth` default to
0, which means the frame will not continue on its own, because how many rounds an
assistant may take is a policy every adopter sets differently. Every continuation
that was allowed or refused leaves a receipt. Hitting either limit stops the chain,
asks a person, and a fresh `run()` starts a new one."""),
               ("Loop breakers",
                """The breaker is a pure function over the recent turn stream,
`detectLoop(turns, { thresholds })`, and not a method on a conversation. The
reason is the dependency arrow: `bridgestruct` owns the conversation and is an
optional peer, so the frame cannot call it at runtime, and a breaker that needed
it would be a breaker an adopter without bridgestruct never gets.

It reads a rolling window and trips on two patterns: the same answer `repeats`
times (ignoring answers shorter than `minChars`, because three "ok"s are a terse
assistant and not a loop), and the same tool set `sameTools` times, because a lane
that keeps reading the same row is not making progress even when its words differ.

The runner keeps the window. On a trip the lane is marked `looping`, a receipt is
written with the pattern and the window, and in `stop` mode `continue` is refused
until a person calls `clearLoop(thread, by)`. The default is `warn`: it marks and
leaves a receipt but keeps answering, because a breaker that stops a working lane
on its first guess is a breaker an operator turns off.

Thresholds come from a pipestruct policy when one is present (`{ loop: {...} }` or
`{ thresholds: { loop: {...} } }`); anything missing falls back to the defaults,
and a policy that sets nonsense - a window of one turn - is ignored rather than
trusted into a breaker that trips on everything.""")],
        tests_file="src/*.test.ts",
        tasks=[("decide whether a turn should see its own tool results",
                "The frame returns them beside the answer and does not feed them back, so a model that needs a result has to be asked again. A second model call is `continue()` today; whether it should be the frame's is open."),
               ("prove the traveller contract against a real vant traveller",
                "The frame now reads a vant `tr/1` envelope, a pipestruct permission set and a bridgestruct policy by name, and a vant-shaped fixture goes through `traveller.test.ts`. No traveller from the real package has been pointed at it, because the package is not on the registry this repo publishes to; the contract is still a guess about a shape - named plainly, and refused when it does not fit, rather than read as allow."),
               ("decide whether memory needs a ceiling",
                "The scratchpad page is bounded (`maxChars`, 4000) and `memory.forget` removes a note completely, but the kv store itself still grows without bound and `snapshot()` copies all of it. `cache`'s `maxBytes` is the pattern if a ceiling is wanted."),
               ("decide whether the runner should retry a refused tool",
                "A turn stops at the first refusal. A transient 503 from a bridge would end a turn that a second attempt would have finished."),
               ("decide whether the breaker should read tool arguments, not just names",
                "It trips on the same tool *set*, so a lane that alternates two sets - read, write, read, write - is invisible to it. Reading arguments would catch it and would make the breaker know what each tool means."),
               ("decide whether a continuation receipt should carry usage",
                "The receipt has the turn, the depth and the outcome, not the provider's token counts. Cost accounting would want them, and a provider that exposes nothing would make the field optional anyway.")],
    ),
    "api": dict(
        purpose="A thin client over `fetch`: one base URL, one timeout, five verbs, and a result object instead of a throw. The retry policy is `qos`'s `withRetry`, the abort is `qos`'s `fetchWithTimeout`, and `Retry-After` replaces the backoff when the server sends one.",
        refuses=["Writing its own backoff — that is `qos`.", "A host allowlist — that is `network`.", "Routing or serving — that is `server`.", "Retrying an answer: a 404 is final, and only a 5xx or a 429 is worth another attempt."],
        tasks=[("decide whether it should call `network` instead of `fetch`", "It bypasses the allowlist today, so `api` and `network` disagree about which hosts are reachable."),
               ("decide whether a retried write needs an idempotency key", "A retried `POST` is a second write. The client documents the hazard and adds no key; generating one per logical request would make the retry safe by default.")],
    ),
    "auth": dict(
        purpose="Sessions and tokens: issue, verify, expire, and survive a restart. Small enough to read in one sitting, which is the point for anything holding a credential. Deadlines are monotonic durations from `qos`; the wall clock is for display, and the one wall comparison - a restored session - goes through `qos`'s clock guard.",
        refuses=["Password storage or hashing policy — that is `encrypt`.", "A user database.", "Transport security — that is the caller's TLS.",
                 "Storing the monotonic deadline in a serialized session: it is local to the process that armed it, so a restore recomputes one from the wall stamp - and refuses through a clock step rather than guessing."],
        tasks=[("document the token format", "Nothing states whether a token is opaque or self-describing, which decides whether it can be verified without state."),
               ("decide whether a token is stored or hashed", "`exportSessions` carries raw bearer tokens because `validateToken` compares them. Storing a digest would make the dump less dangerous and the compare still constant-time.")],
    ),
    "cache": dict(
        purpose="An LRU with TTL, sized, with hit/miss/eviction stats. The one thing every service needs and nobody wants to write twice.",
        refuses=["Persistence — a restart loses everything, by design.", "Cross-process sharing — that is `storage` or a real cache server.", "Eviction policies beyond LRU."],
        tasks=[("test TTL expiry, eviction order and stats", "One assertion today. `LRU` extends `Cache`; nothing proves it evicts by access rather than insertion."),
               ("decide what `LRU` adds over `Cache`", "If it is only the name, say so; if it changes eviction, test it.")],
    ),
    "config": dict(
        purpose="Reads configuration from the environment once, with defaults and coercion, so no module parses `process.env` itself.",
        refuses=["A config file format of its own — the environment is the source.", "Secret storage.", "Live reload."],
        tasks=[("test precedence and coercion", "Two assertions. Defaults versus env, numbers versus strings."),
               ("document the precedence order", "It is implied by the code and stated nowhere.")],
    ),
    "encrypt": dict(
        purpose="Hashing and symmetric ciphers behind one API, so callers do not choose a primitive per call site.",
        refuses=["Key management — keys are passed in, never stored.", "Asymmetric identity or certificates.", "Custom constructions."],
        tasks=[("test round-trip and hash vectors", "Two assertions over ten exports."),
               ("state which primitives back it", "WebCrypto and `node:crypto` differ; the README should say which is used and what happens where it is missing.")],
    ),
    "escrow": dict(
        purpose="Budgets, holds, approvals and quota windows in front of an operation, plus a circuit breaker per service. `execute` refuses before it runs.",
        refuses=["Billing or real money.", "Persisting a budget across restarts.", "Deciding who may approve — it records the approval, it does not authorise it."],
        tasks=[("test the budget, hold and quota paths", "Three assertions; `execute` is the interesting one and is barely covered."),
               ("decide what `execute` does when the operation fails", "It trips the circuit through a floating promise; whether that is enough is untested.")],
    ),
    "event": dict(
        purpose="An emitter, a queue and pub/sub in one place, so components can talk without importing each other.",
        refuses=["Persistence — the queue is in memory.", "Delivery guarantees across processes.", "Replacing a message broker."],
        tasks=[("test queue ordering and fan-out", "Two assertions; ordering and multiple subscribers are the contract.")],
    ),
    "lock": dict(
        purpose="A per-agent mutex with expiring tokens and a per-agent acquire rate limit, for the case where two agents must not do the same thing at once.",
        refuses=["Distributed locking — it is per process.", "Fairness or queueing: a refused acquire is refused, not parked.", "Persistence."],
        tasks=[("test expiry, rate limit and token mismatch", "One assertion today. These three are the whole safety story."),
               ("document that it is not distributed", "The name invites the wrong assumption.")],
    ),
    "log": dict(
        purpose="Structured logging that redacts before it writes. A key like `password` or `apiKey` is replaced by name, a token in a message or in a URL is replaced by shape, and the entry a sink receives has already been through it - so a sink cannot leak what it was never given. Levels are a threshold; `child()` carries context; a log call never throws, whatever it is handed.",
        refuses=["A transport: a file, rotation, a `fetch` to a collector. A sink is a function, and shipping is the caller's.",
                 "Sampling, tracing or metrics. This is one line per event, not a platform.",
                 "Formatting for humans: entries are JSON, and a pretty printer belongs in a terminal, not in a library.",
                 "Guessing at an unlabelled secret: a credential under a key called `id` is caught only if its shape says so."],
        tasks=[("decide whether the console sink should pretty-print on a TTY", "JSON is right for a drain and hard to read in a terminal. The answer today is a `write` override, which every caller has to know about."),
               ("prove the redaction list against a real incident log", "The patterns are the ones this family has met. A sweep over a week of production lines would say whether they are the right ones."),
               ("decide whether `child()` may override redaction per scope", "It inherits today. A per-scope `allow` has not come up yet, and inventing an escape hatch early is how it becomes a habit.")],
    ),
    "network": dict(
        purpose="Fetch with a host allowlist, a circuit breaker, a response cache and latency sampling. The egress edge.",
        refuses=["A browser shim — it uses the platform `fetch`.", "Retry policy of its own — `fetchWithRetry` wraps `qos`.", "Being optional: an empty allowlist allows every host, so callers must set one."],
        tasks=[("test the allowlist", "Two assertions over thirty-five exports. The allowlist is a security boundary and is untested."),
               ("decide whether an empty allowlist should allow or refuse", "It allows every host today. Fail-open is a choice; it should be a stated one.")],
    ),
    "qos": dict(
        purpose="Retry, timeout, bulkhead, throttler and circuit breaker. The primitives the other components build on.",
        refuses=["Knowing anything about HTTP or a domain.", "Global state — every helper is per instance.", "Silent retries: a retry is observable."],
        tasks=[("document bulkhead and throttler semantics", "The tests are good; the docs do not say what the limits count.")],
    ),
    "runtime": dict(
        purpose="The init/think/act/state loop: a component that can be told what to do, with a status surface and a refusal to act before init.",
        refuses=["Calling a model — `think` is a seam, not a provider.", "Owning a sandbox: it takes one.", "Persisting state."],
        tasks=[("decide what `think` is for", "It returns a value shaped like a decision but calls nothing. Either it becomes a seam with a documented contract or it goes."),
               ("test the state transitions", "Four assertions; the init-then-act path is covered, the failure paths are not.")],
    ),
    "sandbox": dict(
        purpose="Concurrency and quota gating around work: at most N in flight, so many reads and writes per window, counted separately.",
        refuses=["Process isolation — it gates, it does not contain. Untrusted code belongs in a sidecar.", "Real quotas across restarts.", "Enforcing a lock: `requireLock` is accepted and ignored."],
        tasks=[("enforce or remove `requireLock`", "It is stored and never read. A documented option that does nothing is worse than no option."),
               ("decide whether a failed operation spends quota", "It does today, because the counter increments before the call.")],
    ),
    "security": dict(
        purpose="The guards: path and URL sanitizers, a request firewall, rate limiting, CORS allowlists, CSP, and validation for the shapes the family passes around.",
        refuses=["Being optional at the edge: a sanitizer that returns `null` must be handled.", "Trusting proxy headers without a trusted proxy.", "Weakening a check to make a caller pass — fix the caller.",
                 "Compiling an operator-supplied pattern blind: `validatePattern` refuses the shapes that backtrack exponentially, and the opt-in still cannot accept an unparseable or over-long one."],
        tasks=[("keep a hostile-input test per sanitizer", "Every new sanitizer ships with a bypass attempt, not a happy path."),
               ("`AMBIGUOUS_ALTERNATION` is literal-only", "The scan compares alternatives as text, so `(a[0-9]|a1)+` passes it. Widening it means a real parser, not a longer regex; until then the ceiling on input length is the second line of defence.")],
    ),
    "server": dict(
        purpose="A router, a middleware set and a route table. Today it is the routing half only: `listen()` logs an address and opens no port. The middleware are thin wrappers over `security`, which owns the allowlist, the CSP and the limiter.",
        refuses=["Being a framework — no templating, no ORM, no opinions about handlers.", "Opening a socket until the transport lands.", "TLS termination.",
                 "Owning a second CORS allowlist, CSP or limiter: those are `security`'s, and a copy here would be the one that drifts."],
        surface="`src/index.ts` and `src/fetch.ts` (the `./fetch` entry point)",
        index_desc="the router, middleware and helpers",
        files=[("src/fetch.ts", "the Web Fetch transport, the `./fetch` entry point")],
        tasks=[("give `listen()` a transport or rename the package", "`createServer` returns a route table; nothing serves. Either Node's `http` behind the same surface, or the docs stop saying server."),
               ("test router matching", "Path parameters and method matching are the contract; the middleware now have behavioural tests, the router still has two.")],
    ),
    "storage": dict(
        purpose="Named stores with brain/memory/islands semantics: get, set, list, scoped per island, in memory.",
        refuses=["Persistence to disk — that is a database.", "Concurrency control beyond a map.", "Schema migration."],
        tasks=[("test get/set/list and scoping", "One assertion. Island scoping is the only interesting part and is untested.")],
    ),
}


def exports_of(name: str) -> list[str]:
    src = (ROOT / "lib" / name / "src" / "index.ts").read_text()
    names = set(re.findall(r"^export (?:async )?(?:function|const|class|interface|type|enum) ([A-Za-z_$][\w$]*)", src, re.M))
    for m in re.finditer(r"^export \{([^}]*)\}", src, re.M):
        for part in m.group(1).split(","):
            if part.strip():
                names.add(part.split(" as ")[-1].strip())
    return sorted(names)


def facts(name: str) -> dict:
    pkg = json.loads((ROOT / "lib" / name / "package.json").read_text())
    tests = sum(len(re.findall(r"\bit\(", f.read_text())) for f in (ROOT / "lib" / name).glob("src/*.test.ts"))
    return dict(version=pkg["version"], deps=pkg.get("dependencies") or {}, tests=tests, exports=exports_of(name))


def readme(name: str, d: dict) -> str:
    path = ROOT / "lib" / name / "README.md"
    text = path.read_text()
    link = (
        f"[Creadev]({SITE}) · [appstruct]({PROJECT}) · [docs]({DOCS}/{name}/) · "
        f"[npm](https://www.npmjs.com/package/@creadev.org/{name}) · "
        f"[source]({REPO}/tree/main/lib/{name})"
    )
    if link in text:
        return text
    lines = text.splitlines()
    for i, line in enumerate(lines):
        if line.startswith("> "):
            lines.insert(i + 1, "")
            lines.insert(i + 2, link)
            break
    return "\n".join(lines) + "\n"


def agents(name: str, d: dict, f: dict) -> str:
    deps = ", ".join(f"`{k}`" for k in f["deps"]) or "none"
    lane = LANES.get(name, name.upper())
    surface = d.get("surface", "`src/index.ts`")
    index_desc = d.get("index_desc", "the whole package")
    layout = "".join(f"{path:<20} {desc}\n" for path, desc in d.get("files", []))
    return f"""# AGENTS.md — @creadev.org/{name}

> Canonical guide for agents working in this package. Part of
> [appstruct]({PROJECT}); the root [AGENTS.md](../../AGENTS.md) still applies.

## TL;DR

1. This is a standalone npm package. It must work with appstruct absent, and it
   must never import appstruct. The dependency arrow points up, never down.
2. Build and test from the repo root: `npm run build:lib` builds every declared
   package in dependency order, `npx vitest run lib/{name}` runs this one.
3. A sibling `@creadev.org/*` is imported through its published entry point,
   never through its `src/`. Sibling dependencies here: {deps}.
4. Public surface: {surface}.
   Adding an export is additive; changing a return type is a release note item.
5. Every new behaviour gets a test that can fail. `sandbox` shipped
   `expect(true).toBe(true)` for months and nobody noticed.

## Layout

```
src/index.ts         {index_desc}
{layout}{d.get('tests_file', 'src/index.test.ts'):<20} vitest, collected from the repo root
dist/                build output (never edited, never committed)
labs/prd-{name}.md   what this is for and what it refuses to do
DEPLOY.md            how it ships
```

## Tasks

Rows are in the `{lane}` lane of the repo store, [`labs/tasks/{lane}.md`](../../labs/tasks/{lane}.md).
Do not add a task file to this package: one lane lives in one file, or two
branches edit one table and a duplicate key hides where nothing reads it. Add a
row with the tool rather than by hand —

```bash
npm run tasks -- add --lane {lane} --title "..." --link #25
npm run tasks -- close <KEY> --link #26
npm run tasks -- list --status todo
```

A hand-written row is how the `QOS` lane got two `T001`s. What shipped belongs in
`labs/tasks/log/<date>.md`, and a row's title says what is left, not what is done.

## Conventions

- {f['tests']} test(s) today. A thin suite is a known gap: add the row for it
  before working around it.
- Errors are thrown, not returned, unless the surface already returns a result
  object. Do not mix the two in one function.
- No `self`, `window` or `document`: this runs in Node. `globalThis` is the
  portable spelling, and `escrow` learned that the hard way.

## Docs

`README.md` (users) · `labs/prd-{name}.md` (why) · `labs/tasks/{lane}.md` (what
is next) · `DEPLOY.md` (how it ships). Keep all four true in the same change.
"""


def deploy(name: str, d: dict, f: dict) -> str:
    return f"""# DEPLOY — @creadev.org/{name}

Ships on its own. The monorepo is where it is developed, not how it is
delivered: `npm install @creadev.org/{name}` pulls this package and its declared
siblings, nothing else.

## How it ships

1. A version bump with a dated receipt in `CHANGELOG.md` (`## [{f['version']}] - YYYY-MM-DD`).
2. A tag `{name}@<version>`, or the wave tag when the components ship together.
3. `.github/workflows/publish.yml` builds every declared package in dependency
   order, then publishes with npm trusted publishing (OIDC). There is no
   `NPM_TOKEN` and it must not come back.
4. The workflow publishes from the tag's tree. A dirty working copy ships
   nothing.

## Before a tag

```bash
npm run release:check        # receipt matches version, dist exists, tarball clean
npm run test:units           # the whole suite, not just this package
npx vitest run lib/{name}    # this package's tests
```

`release:check` is the gate that matters: it refuses a tarball carrying `src/`
or a test file, and refuses a version whose receipt does not exist.

## Verify after

```bash
npm view @creadev.org/{name}@<version> version
npm pack @creadev.org/{name}@<version> --dry-run
```

## Current state

Blocked on coreforge 1.10.0 for the repo lockfile and CI install — not on this
package. Publishing itself is unblocked: the 0.x lane is manual until OIDC
publishing lands in `dhaupin/coreforge`.
"""


def prd(name: str, d: dict, f: dict) -> str:
    lane = LANES.get(name, name.upper())
    exports = ", ".join(f"`{e}`" for e in f["exports"]) or "(namespaced re-exports)"
    deps = "\n".join(f"- `{k}`" for k in f["deps"]) or "- none"
    refuses = "\n".join(f"- {r}" for r in d["refuses"])
    work = "\n".join(f"- **{t}** — {n}" for t, n in d["tasks"])
    # A part is a section this component's own PRD needs and the shared template
    # does not: the frame's caps and its breaker are decisions, not surface, and a
    # reader looking for them should not have to read the source.
    parts = "".join(f"\n## {title}\n\n{body.strip()}\n" for title, body in d.get("parts", ()))
    return f"""# PRD — @creadev.org/{name}

Status: {f['version']} · 2026-12-21 · lane `{lane}`
Parent: [prd-appstruct.md](../../labs/prd-appstruct.md) · Tasks: [{lane}.md](../../labs/tasks/{lane}.md)

## What it is for

{d['purpose']}

It is a-la-carte: a project can install it without appstruct and without any
other component. It is not a meta-package and it does not know the others exist
beyond what it declares.

## Surface

{exports}

{f['tests']} test(s).

## Depends on

{deps}
{parts}
## What it refuses to do

{refuses}

## Open work

{work}

## Contract

The component contract in [prd-appstruct.md §4](../../labs/prd-appstruct.md)
applies: standalone, declared siblings, clean tarball, dated receipt, tests that
can fail, and a repo's worth of docs. No import of appstruct, ever.
"""


def render(name: str) -> dict[str, str]:
    d, f = DATA[name], facts(name)
    return {
        "README.md": readme(name, d),
        "AGENTS.md": agents(name, d, f),
        "DEPLOY.md": deploy(name, d, f),
        f"labs/prd-{name}.md": prd(name, d, f),
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="report drift, write nothing")
    args = ap.parse_args()

    drift = 0
    for name in sorted(DATA):
        for rel, content in render(name).items():
            path = ROOT / "lib" / name / rel
            current = path.read_text() if path.exists() else None
            if current == content:
                continue
            drift += 1
            if args.check:
                print(f"drift: lib/{name}/{rel}")
            else:
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(content)
                print(f"wrote: lib/{name}/{rel}")

    if args.check:
        print(f"component docs: {'FAIL' if drift else 'PASS'} ({drift} file(s) drifted)")
        return 1 if drift else 0
    print(f"component docs: {len(DATA)} component(s) rendered")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
