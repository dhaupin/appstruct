---
permalink: regex-safety/
layout: default
title: Pattern safety
description: Compiling an operator-supplied regular expression without turning it into an outage - the rules refused, the shapes allowed, and the opt-in.
nav_order: 8
---

# Pattern safety

A `new RegExp` over a value an operator, a config file, or a peer supplied is a
remote outage in Node. One catastrophic-backtracking pattern blocks the only
thread, so every request behind it stalls until the pattern gives up. There is
no timeout that helps: the work happens inside the engine, on the thread that
would have to enforce it.

`validatePattern` is the one door for compiling such a pattern. It refuses at
load, with a typed error naming the rule that fired.

```ts
import { compilePattern, isSafePattern } from '@creadev.org/security/regex-safety';

compilePattern('^v\\d+\\.\\d+$');          // ok
compilePattern('(a+)+$');                  // throws UnsafePatternError, rule NESTED_QUANTIFIER
isSafePattern('(a|aa)+');                  // false
```

## What is refused

| Rule | Shape | Example |
|---|---|---|
| `NOT_A_STRING` | anything but a string | `42`, `null` |
| `TOO_LONG` | over 512 characters | a pattern pasted from a log |
| `UNBALANCED` | an unclosed group, class, or trailing backslash | `(abc`, `[abc`, `abc\` |
| `SYNTAX` | the engine rejects it | `*` |
| `NESTED_QUANTIFIER` | a repetition of a repetition whose ceiling allows more than one attempt | `(a+)+`, `(a*)*`, `([a-z]+){2,}` |
| `AMBIGUOUS_ALTERNATION` | an unbounded repeat of a group whose alternatives overlap as a prefix pair | `(a|aa)+`, `(a|a)+` |
| `BACKREFERENCE` | `\1`..`\9`, `\k<name>` | `(a)\1` |
| `REPEAT_TOO_LARGE` | a `{n,m}` ceiling above 10000 | `a{1,20000}` |

The error carries `rule` - the finding that decided the refusal - and `rules`,
every finding the scan produced, so a caller can fix the pattern in one pass
rather than one rule per deploy.

`AMBIGUOUS_ALTERNATION` is a heuristic and says so: it compares alternatives as
literal text, so `(a[0-9]|a1)+` slips past it. The cheap scan buys a refusal at
load for the shapes that cause the outage in practice, not a proof of linearity.

## What is allowed

These cannot stack ambiguity into a product, so they pass:

| Shape | Why it is fine |
|---|---|
| `(ab)+` | a repetition of a group with no inner quantifier |
| `(\d+)?` | an optional quantified group: one extra attempt, not a product |
| `(a{2})+` | an exact repeat inside the group is still a single count |
| `(a|b)*`, `(ab|ac)+` | the alternatives differ before one ends |

## The opt-in

`{ unsafe: true }` compiles a pattern the scanner flags and reports it through
`onUnsafe` (default: one `console.warn`). The length ceiling and the engine's
own parse still run: an operator can opt into a slow pattern, never into an
unbounded or unparseable one.

```ts
compilePattern('(a+)+$', '', { unsafe: true });   // compiles, warns
compilePattern('a'.repeat(513), '', { unsafe: true }); // still throws TOO_LONG
```

Use it for a pattern whose input is bounded by something else, such as a
40-character slug or a fixed vocabulary, where the shape is unsafe but the
input is bounded.

## Globs

`globToRegExp` compiles `myorg/*` to an anchored regex, linear by construction:
every metacharacter is escaped before `*` becomes `.*`, so a glob cannot express
a quantifier at all. A run of stars collapses first. `a.b` matches `a.b`, never
`axb`.

`validateFilterExpression` validates a whole node filter (`glob(path, "a/*")`)
and passes an empty or absent expression through, because an empty filter is a
match-all rather than a pattern.
