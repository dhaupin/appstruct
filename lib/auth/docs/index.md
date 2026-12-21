---
permalink: /
layout: default
title: creadev-auth docs
description: Sessions in process memory, tokens compared in constant time, expiries enforced on read, and a lockout that ends when its window does.
nav_order: 1
---

# creadev-auth docs

`@creadev.org/auth` holds sessions and answers two questions: is this session id
live, and which session does this token belong to. It keeps them in a `Map`, so
it is a building block for a single process, not a session store you can run
twice.

```bash
npm install @creadev.org/auth
```

The [README](https://github.com/dhaupin/appstruct/tree/main/lib/auth#readme)
carries install and the short method list. This page carries what the methods
mean.

## The id is not the token

`createSession(token, expiresIn?, data?)` returns a **session id**, minted from
`randomBytes(24)`. The token you passed in is stored beside it and is the only
thing `validateToken` matches on. So the value a client holds and the value the
server indexes by are different strings, and an id that leaks does not reveal a
token.

`validateToken(token)` compares with `timingSafeEqual`, so a matching prefix does
not leak through response timing, and it returns the session id rather than a
boolean. `validateSession(id)` answers the liveness question and deletes the
session it finds expired, so a read is also the sweep.

| Call | Returns | Notes |
| --- | --- | --- |
| `createSession(token, expiresIn = 1 day, data?)` | session id | the expiry is set at creation and never extended |
| `validateSession(id)` | `boolean` | expired means deleted, and `false` |
| `validateToken(token)` | session id or `undefined` | constant-time compare, then the same expiry check |
| `getSession(id)` | the session or `undefined` | reads without sweeping |
| `listSessions()` | every session | for an admin view, not for a request path |
| `deleteSession(id)` | `boolean` | the only way to end a session early |
| `clean()` | count removed | for a timer; `validateSession` already sweeps its own |

## Lockout

`recordFailure(key)`, `isLockedOut(key)` and `clearFailure(key)` count failures
per key - a user, an IP, whatever the caller passes.

The failure that reaches `maxAttempts` (default 5) arms a lockout of
`lockoutDuration` (default 5 minutes). It ends when the window does, and the
failure count resets with it, so a stale count cannot re-lock the account on the
next typo. `clearFailure` ends it immediately, which is what a successful login
should call.

The counters live in memory with the sessions: two processes count separately.

## What it does not do

No persistence, no cookie or header handling, no password hashing, no
rotation. It decides whether a session is live; storing the session and setting
the cookie are the host's job.
