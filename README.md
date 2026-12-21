# appstruct

[Creadev](https://creadev.org) · [appstruct.creadev.org](https://appstruct.creadev.org) · [docs](https://docs.creadev.org/appstruct) · [npm](https://www.npmjs.com/package/appstruct) · [repo](https://github.com/dhaupin/appstruct)

appstruct is two products that ship separately.

**The components** are sixteen standalone packages under `@creadev.org/*`. Each
is a-la-carte: `npm install @creadev.org/cache` and you have a cache, with no
appstruct anywhere in the dependency tree. A component may depend on another
component, and that is the whole of the coupling. They compose into schemas;
they never compose into appstruct.

**appstruct** is the manager: a CLI, a schema resolver, a pack format, a runtime
server, and a sidecar for code it did not write. Installing it does not hand you
sixteen components you did not ask for.

The rule that keeps this honest: a component is a product, a schema is a
decision, appstruct is the thing that reads decisions.

| Component | What it is | Links |
| --- | --- | --- |
| [`@creadev.org/api`](https://www.npmjs.com/package/@creadev.org/api) | A thin client over `fetch`: one base URL, one timeout, four verbs. | [docs](https://docs.creadev.org/appstruct/api/) · [src](lib/api) |
| [`@creadev.org/auth`](https://www.npmjs.com/package/@creadev.org/auth) | Sessions and tokens: issue, verify, expire. | [docs](https://docs.creadev.org/appstruct/auth/) · [src](lib/auth) |
| [`@creadev.org/cache`](https://www.npmjs.com/package/@creadev.org/cache) | An LRU with TTL, sized, with hit/miss/eviction stats. | [docs](https://docs.creadev.org/appstruct/cache/) · [src](lib/cache) |
| [`@creadev.org/config`](https://www.npmjs.com/package/@creadev.org/config) | Environment configuration, read once, with defaults. | [docs](https://docs.creadev.org/appstruct/config/) · [src](lib/config) |
| [`@creadev.org/encrypt`](https://www.npmjs.com/package/@creadev.org/encrypt) | Hashing and symmetric ciphers behind one API. | [docs](https://docs.creadev.org/appstruct/encrypt/) · [src](lib/encrypt) |
| [`@creadev.org/escrow`](https://www.npmjs.com/package/@creadev.org/escrow) | Budgets, holds, approvals and quota windows in front of an operation. | [docs](https://docs.creadev.org/appstruct/escrow/) · [src](lib/escrow) |
| [`@creadev.org/event`](https://www.npmjs.com/package/@creadev.org/event) | An emitter, a queue and pub/sub. | [docs](https://docs.creadev.org/appstruct/event/) · [src](lib/event) |
| [`@creadev.org/lock`](https://www.npmjs.com/package/@creadev.org/lock) | A per-agent mutex with expiring tokens. | [docs](https://docs.creadev.org/appstruct/lock/) · [src](lib/lock) |
| [`@creadev.org/network`](https://www.npmjs.com/package/@creadev.org/network) | Fetch with a host allowlist, a circuit breaker and a response cache. | [docs](https://docs.creadev.org/appstruct/network/) · [src](lib/network) |
| [`@creadev.org/qos`](https://www.npmjs.com/package/@creadev.org/qos) | Retry, timeout, bulkhead, throttler and circuit breaker. | [docs](https://docs.creadev.org/appstruct/qos/) · [src](lib/qos) |
| [`@creadev.org/runtime`](https://www.npmjs.com/package/@creadev.org/runtime) | The init/think/act/state loop. | [docs](https://docs.creadev.org/appstruct/runtime/) · [src](lib/runtime) |
| [`@creadev.org/sandbox`](https://www.npmjs.com/package/@creadev.org/sandbox) | Concurrency and quota gating around work. | [docs](https://docs.creadev.org/appstruct/sandbox/) · [src](lib/sandbox) |
| [`@creadev.org/security`](https://www.npmjs.com/package/@creadev.org/security) | Sanitizers, firewall, rate limiting, CORS, CSP and validation. | [docs](https://docs.creadev.org/appstruct/security/) · [src](lib/security) |
| [`@creadev.org/server`](https://www.npmjs.com/package/@creadev.org/server) | A router, a middleware set and a route table. | [docs](https://docs.creadev.org/appstruct/server/) · [src](lib/server) |
| [`@creadev.org/storage`](https://www.npmjs.com/package/@creadev.org/storage) | Named in-memory stores scoped per island. | [docs](https://docs.creadev.org/appstruct/storage/) · [src](lib/storage) |

## Versions

Each component ships on its own tag, and appstruct ships on its own:

```bash
npx appstruct list
# .             0.1.0     v0.1.0
# lib/cache     0.3.1     @creadev.org/cache@0.3.1
# lib/escrow    0.3.2     @creadev.org/escrow@0.3.2
# lib/qos       0.3.4     @creadev.org/qos@0.3.4
# ...
```

Bumping one component triggers nothing else. The lane resolves a tag to exactly
one package, and refuses a tag that names two.

## The gate

```bash
npx appstruct check
# appstruct check: PASS (17 component(s), 7 layer file(s), 1 schema(s))
```

It enforces the layer law over `adapters/`, `connectors/`, `services/`, `srv/`
and `sidecar/`, and the component contract over `lib/*`: a dated receipt for the
version, a tarball that carries `dist` and not tests, a README with its
crosslinks, declared sibling dependencies that are actually imported, and no
component reaching into a sibling's `src/`.

The design is [labs/prd-appstruct.md](./labs/prd-appstruct.md) and the work is
[labs/tasks/](./labs/tasks/) - one file per lane, with session notes in
`labs/tasks/log/`. Every component carries its own PRD under `lib/<name>/labs/`
and renders as a repo: `README.md`, `AGENTS.md`, `DEPLOY.md`, `CHANGELOG.md`.

- Site: https://appstruct.creadev.org
- Docs: https://docs.creadev.org/appstruct
- Repo: https://github.com/dhaupin/appstruct

## Run it

```bash
npm install
npm install --prefix web
npm run build          # prerender the landing into web/dist
npm run docs           # build the docs (needs Ruby + bundler)
```

`npm test` runs the gates (`coreforge check`). `npm run sync` regenerates the docs config, the webmanifest, and the other non-JS surfaces from `site.config.js`; `npm run sync:check` refuses drift. `npx coreforge doctor` is the full truth battery.

## Identity

Edit `site.config.js`. It is the one identity file: the docs config, the webmanifest, and the SSR config all derive from it, and the brand census refuses a literal that lives anywhere else. The landing copy lives in `web/src/pages/Home.jsx`; the docs home in `docs/index.md`.

## Deploy

See [DEPLOY.md](./DEPLOY.md). The landing is a Cloudflare Pages project rooted at `web`; the docs deploy through the shared freestruct lane in `.github/workflows/docs-deploy.yml`.

## Update the shell

```bash
npm update coreforge
npx coreforge update --check
npx coreforge update
```

The update never clobbers the site. Shell-owned files are replaced only when you have not modified them; a modified shell file gets the new version in `.coreforge/updates/` and a report. Site-owned files (`site.config.js`, the pages, the docs, the art, the repo docs, `package.json`) are never overwritten. The receipt is `.coreforge/stamp.json`. If you stamped before the receipt existed, run `npx coreforge update --adopt` once. The update also prints a `needs:` list - site-owned files the new shell imports and your tree does not have yet - and `npx coreforge update --write-needs` seeds them, drafting `pages/routes.jsx` from your own `site.config.js` routes for you to review. [AGENTS.md](./AGENTS.md) carries the ownership contract.
