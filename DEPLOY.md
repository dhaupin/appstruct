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

## npm: the one-time setup

Two owners, one lane. The components are owned by the npm org; appstruct is owned
by the account.

| Package | npm owner | tag |
|---|---|---|
| `appstruct` | `dhaupin` (user) | `v0.9.0` |
| `@creadev.org/*` (15) | `creadev.org` (org) | `@creadev.org/cache@0.3.1` |

The org owns the *scope*; it has nothing to do with the trusted publisher. That
field names the **GitHub** owner, which is `dhaupin` for every package here,
because there is one repo.

### Trusted publisher fields

npmjs.com -> the package -> Settings -> Trusted Publisher -> GitHub Actions:

| Field | Value |
|---|---|
| Organization or user | `dhaupin` |
| Repository | `appstruct` |
| Workflow filename | `publish.yml` |
| Environment name | *(blank - the lane sets none)* |
| Allowed actions | **npm publish** checked (stage publish is always on) |

The allowed-actions checkbox is the one that bites: configs created after
2026-09-03 default to `npm stage publish` only, and this lane runs
`npm publish`. Register it without that box and every cut is refused.

### Prerequisites, in order

1. **The package must already exist.** npm will not attach a trusted publisher
   to a name it has never seen, so the first publish of each package is manual.
2. **2FA on the account**, and npm >= 11.15.0 for `npm trust`.
3. `id-token: write` in the job - the lane already has it.
4. npm does not validate the fields when you save them. A typo in the workflow
   filename is discovered at publish time, not at save time.

### First publish (manual, once per package)

```bash
npm run build:lib
cd lib/qos && npm publish --access public    # publishConfig already says public
cd ../.. && npm publish                      # appstruct, unscoped
```

`--access public` matters for the scoped ones: npm publishes a scoped package
**private** by default. Every component already carries
`"publishConfig": { "access": "public" }`, so the flag is belt and braces.

### Then register, in bulk

```bash
for p in $(node bin/appstruct.js list | awk '$1 != "." {print $3}' | sed 's/@[^@]*$//'); do
  npm trust github "$p" --file publish.yml --repo dhaupin/appstruct --allow-publish --yes
  sleep 2
done
```

The first call asks for 2FA and offers a five-minute skip window, which is what
makes 15 packages in one sitting practical. One configuration per package via
the CLI; the web UI allows up to ten.

After that, no token exists anywhere: the tag is the permission.

## The first release

1. `npm install` and `npm install --prefix web`; commit both lockfiles.
2. `npm test` and `npx coreforge doctor`.
3. The site is private by default. The publish lane is `workflow_dispatch` until you opt in; the web and docs deploy on main.
