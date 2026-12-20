# Deploy appstruct

Two independent deliveries. The site and docs deploy from `main`; the components
deploy to npm on a tag. Neither blocks the other.

## The landing (Cloudflare Pages)

Create a Pages project connected to https://github.com/dhaupin/appstruct. Use:

- Framework preset: None (or Vite)
- Root directory: `web` (lowercase; `Web` is a different directory)
- Build command: `npm run build`
- Build output directory: `dist`
- Node version: 20.19 or newer

The build runs `prestruct build`: it prerenders every route into `dist/`, writes `dist/robots.txt` from the `robots` block in `site.config.js`, and repairs the 404. Set the custom domain in the Pages project (the canonical URL is https://appstruct.creadev.org).

## The docs (GitHub Pages, the shared freestruct lane)

`.github/workflows/docs-deploy.yml` calls the family's shared docs lane. Set the Pages source to GitHub Actions once, set the custom domain (https://docs.creadev.org), and let the workflow build and deploy on main and staging. The docs baseurl is generated from `site.config.js` into `docs/_config.yml`; run `npm run sync` before committing an identity change.

## The components (npm)

Each component is published on its own, under its own tag. `.github/workflows/publish.yml`
builds every declared package in dependency order, then publishes with npm
trusted publishing (OIDC). There is no `NPM_TOKEN` and it must not come back.

1. Bump the version and write a dated receipt in `lib/<name>/CHANGELOG.md`.
2. `npm run release:check` — receipt matches version, `dist/` exists, the
   tarball carries no `src/` and no test file. 16/16 must be ready.
3. Tag: `<name>@<version>`, or the wave tag when the components ship together.
4. Verify: `npm view @creadev.org/<name>@<version> version`.

`release:check` is the gate that caught compiled tests shipping in twelve
tarballs. Do not skip it because the tests passed; it checks the artifact, not
the source.

## The first release

1. `npm install` and `npm install --prefix web`; commit both lockfiles.
2. `npm test` and `npx coreforge doctor`.
3. The site is private by default. The publish lane is `workflow_dispatch` until you opt in; the web and docs deploy on main.
