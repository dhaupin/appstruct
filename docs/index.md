---
permalink: /
layout: default
title: appstruct docs
description: The docs for appstruct. Replace this page with your own.
nav_order: 1
---

# appstruct docs

This is the starter docs home for appstruct. Replace it with your own first page, and keep the four required frontmatter fields (`permalink`, `layout`, `title`, `description`) on every page you add.

The site identity lives once in `site.config.js`; the landing and the docs read it directly, and `npm run sync` fans the non-JS surfaces out. The [CLI]({{ '/shell-cli/' | relative_url }}) page covers the verbs that stamp, sync, and update a site.

## Highlighting works out of the box

```js
const hello = 'world'
if (hello === 'world') {
  console.log(`docs say ${hello}`)
}
```

## The sidebar nav

Sidebar sections come from `docs/_data/nav.yml`: a list of groups, each with a `title` and an `items` list of `{title, url}` entries. The starter nav links only the pages the shell ships; replace it as your pages land.
