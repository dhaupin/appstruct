---
permalink: discussions/
layout: default
title: Release Posts
description: Release posts for appstruct.
---

# Release posts

One post per release, named `announcing-vX.Y.Z.md`, living in `docs/discussions/` beside the changelog it summarizes. The raw markdown is the announcement: view source, copy, strip the frontmatter, post.

## The conventions

- One file per release, named after the version.
- Frontmatter carries `permalink`, `layout`, `title`, `description`, plus `version`; the permalink is `discussions/announcing-vX.Y.Z/` with the trailing slash.
- Write the post against the released version, not the dev tree.
- `npm run lint:docs` gates these pages like every other docs page.

## The index

Add a row here for each release post as it ships.

| Post | Version | Live |
| --- | --- | --- |
| [Announcing appstruct v1.0.0](/appstruct/discussions/announcing-v1.0.0/) | 1.0.0 | 2026-12-22 on npm |
| [Announcing appstruct v0.1.0](/appstruct/discussions/announcing-v0.1.0/) | 0.1.0 | staged - not on npm yet |
