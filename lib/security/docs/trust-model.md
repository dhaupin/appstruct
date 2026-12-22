---
permalink: trust-model/
layout: default
title: Trust model
description: What these helpers promise, what they refuse, and where the caller still owns the decision.
nav_order: 2
---

# Trust model

These utilities remove a class of mistakes. They do not make a decision for
you, and treating one as an authorization check is how a safe helper becomes an
unsafe system.

## What the helpers promise

- A sanitizer returns `null` (or a documented safe fallback) instead of a
  dangerous value. It never returns the input unchanged after deciding it is
  unsafe.
- An allowlist is exact-match. A substring match is a bypass, not a
  convenience, and no helper here offers one.
- A disallowed CORS origin produces no `Access-Control-Allow-Origin` header. It
  never echoes the literal `null` origin.
- A firewall pattern cannot carry state from one request to the next: a
  `g`/`y` regex has its `lastIndex` reset before and after every match.

## What they do not promise

Proxy headers are client-controlled unless a trusted proxy overwrites them.
`getClientIP` reads `CF-Connecting-IP` by default and any other header only when
the caller names it, which is the caller asserting a proxy it controls sets it.
It does not authenticate the value, and what it returns is not proof of who sent
the request.

`sanitizeHtml`'s fallback is defence in depth, not a sanitizer you should rely
on alone. Pass a DOMPurify-compatible instance when the HTML is untrusted.

## Where the decision stays

Choosing to block, log, or allow is policy, and policy belongs in the caller.
The firewall reports threats with an action; the rate limiter reports whether a
key is allowed and for how long; CORS builds headers for origins you named.
Each returns data. Your handler decides what to do with it.
