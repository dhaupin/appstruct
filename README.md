# appstruct

appstruct is a site built on the struct-family shell: a landing (React + prestruct), a docs rig (Jekyll + freestruct), and the CI lanes that keep both honest.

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
