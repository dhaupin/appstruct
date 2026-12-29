> Superseded by `prd-tasks-v2.md`; kept for the argument. The decision taken is
> option B (direction), with option A's reader landing as phase 2.

# PRD: task relations - direction, cycles, and a `blocked` that can be checked

Status: draft for ratification, 2026-12-20.
Owner: @dhaupin. Written by an OpenHands agent on their behalf.

## 1. The problem

`links` is one flat cell of references. It is shape-checked (`isLink`) and, since
the hardening pass, a key in one of the store's own lanes has to land on a row
(`dangling-link`). That is the whole of what the store knows about relations.

Three things follow, and none of them is a bug in the code - they are a missing
grammar:

1. **No direction.** `T001` linking `T002` says nothing about who blocks whom.
   A cycle is undetectable because there is nothing to be cyclic.
2. **`blocked` is a claim with no evidence.** A row can be `blocked` and name no
   blocker, or name a task that is itself `done`. Both pass `check`.
3. **Every link is the same kind.** "blocked by", "duplicates", "fixed by
   #119" and "relates to" are indistinguishable, so no tool can act on any of
   them. The one thing the store is for - who may start what - is the one thing
   it cannot express.

## 2. What tresridge already specifies

[tresridge](https://github.com/dhaupin/tresridge) is the family's relation
grammar: *declare the edge, resolve or refuse*. A family is a directory of
records, an id is a filename stem, an edge is a field that points at a family or
a union of families. Five edge kinds (`ref`, `refs`, `nested`, `virtual`,
`literal`), one resolution rule, one refusal vocabulary. Everything about a
record that is not a declared edge is host-owned and never refused.

The task store is not a directory of records, so the grammar needs the seam
tresridge 1.3 added: `--reader <module>` replaces the walker and the parser, so a
host whose records live in a markdown table lints its real tree instead of a
converted copy.

## 3. What this store would declare

```jsonc
// relations.json
family  task  { id: "T<number>-<LANE>[-<nonce>]" }
edge    task.links      -> [task]  kind: refs     // exists today, one cell
edge    task.blocked_by -> [task]  kind: refs     // option B only
```

`links` is already a union of shapes (task keys, `#119`, `vant#809`,
`dhaupin/appstruct#26`, `vant:T009-PAY-11111`). Only the task-key shape resolves
against this store; the rest stay references, which is the rule `dangling-link`
already applies.

## 4. Two options, and the recommendation

**Option A - declare `links`, change no format.** `links` becomes a declared
`refs` edge over the task family. Gains: the resolution rule and the refusal
vocabulary move out of `validate.ts` and into the shared grammar; an undeclared
edge is refused; `tresridge lint --reader` runs in CI. Costs: a reader module,
no direction, so no cycle check and `blocked` stays a claim.

**Option B - add `blocked_by`, and the column is the format change.** A seventh
column, appended, with the fixed order checked. Gains everything in A plus:
direction (so a cycle is refused), `blocked` requiring at least one blocker that
is not `done`, and `plan`-style "what can start now". Costs: every lane file
rewritten once, a migration for adopters, and the format's "column order is
checked" rule means a store written by the new writer fails an old reader.

**Recommendation: A now, B as 0.4.** A is a week of small work and closes the
gap where the store restates a rule tresridge owns. B is the one that makes
`blocked` mean something, and it deserves its own release with a migration and a
`back.json` entry for the old six-column shape. Doing B first would bundle a
format change with a tooling change, and the format is the thing four adopters
share.

## 5. Rules to adopt with either option

1. Every declared edge resolves, or the edge is refused. (Have: `dangling-link`.)
2. A key in a lane this store owns resolves here; a sibling repo's key is a
   reference. (Have.)
3. Undeclared edge-shaped fields are refused, not ignored. (Not have: a
   hand-added column is `bad-header` today, which names the wrong problem.)
4. Under B: a cycle in `blocked_by` is refused; `blocked` requires at least one
   blocker; a blocker that is `done` is a warning, because the row is stale
   rather than wrong.

## 6. Decisions needed

- **A or B first.** The recommendation is A, then B in 0.4.
- **One cell or three.** Keep `links` as the bag and add `blocked_by`, or split
  into `blocked_by` / `relates` and leave `links` for PRs and issues only.
- **Who owns `relations.json`.** If the family grammar is the owner, the store
  ships a declaration and tresridge reads it; if the store is the owner, the
  grammar is copied and the two drift. The first is the point of the family.

## 7. Non-goals

No graph queries in the CLI, no transitive closure, no `blocked_by` inference
from `blocked` status, no cross-repo resolution (a sibling key stays a string).
The store's job is to refuse what cannot be true, not to schedule.
