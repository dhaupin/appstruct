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

## Time

Two clocks, and they answer different questions.

The **wall clock** (`Date.now`) is what a person reads and what another host
agrees with. It is also what NTP steps, a container resync rewinds, and a resume
from suspend moves by hours. The session carries it as `createdAt` and
`expiresAt`, because that is what an admin screen shows.

The **monotonic clock** (`performance.now`) advances at one rate and never jumps.
Every deadline in this package is measured on it: a session's expiry and a
lockout's window are stored as durations from the moment they were armed, not as
wall-clock instants.

That split is the fix for a real class of bug. With wall-clock deadlines, a step
back of an hour made an expired session valid again for an hour, and kept a
five-minute lockout armed for sixty-five minutes, because the comparison never
reached the deadline. A forwards step did the opposite and ended both early. Now
a step changes what the screen shows, not who is in.

| Question | Clock | Why |
| --- | --- | --- |
| has this session's period passed? | monotonic | it is a duration, and a duration must not inherit a jump |
| has this lockout ended? | monotonic | same |
| what does `expiresAt` say? | wall | display, and comparison across machines |
| did time move? | neither alone | see below |

A clock with no monotonic source falls back to the wall clock, and
`auth.clock.monotonicSource` says so. A caller that cannot accept the fallback
passes `requireMonotonic: true` and gets `MonotonicClockUnavailableError` at
construction, rather than a quiet weakening:

```ts
const auth = new Auth({ requireMonotonic: true });
auth.clock.monotonicSource; // true, or the constructor threw
```

`AuthOptions.clock` takes an `AuthClock` (`wall()`, `monotonic()`,
`monotonicSource`), which is how a test steps the wall clock without stepping
time.

### Where `qos` comes in

`qos` owns both halves of this. The monotonic source is `createClock()`, which
clamps a source that steps backwards, and the freshness guard is
`createClockGuard()`, which refuses while wall and monotonic time disagree by
more than a budget. `auth` imports them from `@creadev.org/qos/clock` rather than
copying either: a second clamp and a second step detector in a security package
would be a second thing to get right.

The clock is used for every deadline. The guard is used for the one comparison
that is a guess rather than a measurement, below.

## Sessions that cross a process boundary

An in-memory deadline cannot cross a restart: it is measured from a monotonic
origin that a new process does not share. So a stored session carries wall
stamps, and the restore is the one place where a clock step corrupts the answer.

```ts
// before the process ends
const records = auth.exportSessions();

// after it starts again
const result = auth.restoreSessions(records, { maxLifetimeMs: 7 * 24 * 3600_000 });
// { restored: 1, expired: 0, implausible: 0 }
```

`exportSessions()` returns `{ id, token, createdAt, expiresAt, data }`. **The
records carry the bearer tokens**. This is a credential store's dump, and it has
to be stored like one. There is no plaintext-free form because `validateToken`
matches on the token itself.

`restoreSessions()` recomputes each deadline from what is left of `expiresAt`, so
a restored session keeps the expiry it was given rather than restarting it. It
counts what it did:

| Count | Meaning |
| --- | --- |
| `restored` | adopted, with the remaining time as its deadline |
| `expired` | `expiresAt` has already passed; not adopted |
| `implausible` | claims more time left than `maxLifetimeMs` allows; not adopted |

And it calls `guard.assertTrusted('restoring sessions')` first, which throws
`ClockUntrustedError` while the wall clock has stepped more than the guard's
budget. That is the honest answer: a session restored through a step either
outlives its expiry or is voided early, and neither is a `0` a caller should
mistake for "nothing to restore".

## What it does not do

No persistence, no cookie or header handling, no password hashing, no
rotation. It decides whether a session is live; storing the session and setting
the cookie are the host's job.
