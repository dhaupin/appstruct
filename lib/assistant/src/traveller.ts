/**
 * The traveller: who the assistant may speak for, what it may touch, what it may
 * spend.
 *
 * A traveller is not this package's invention. `pipestruct` owns the permission
 * model and its registry, `vant` carries a traveller as a `tr/1` envelope with
 * the org, role, team and agent on it, and `bridgestruct` carries an org/role
 * policy with a lease and a budget. All three are optional peers, so the frame
 * cannot import their types - but it can read the vocabulary they share, which is
 * four things:
 *
 * | question | what answers it |
 * | --- | --- |
 * | who may it speak for | an identity: `id`, `org`, `role`, `team`, `agent` |
 * | what may it touch | a permission set: tool name, object, operation |
 * | what may it spend | a budget: `limit` and `used`, or a cost per call |
 * | for how long | a lease: `id` and `expiresAt` |
 *
 * `readTraveller` normalises any of the three shapes into that view. **What it
 * cannot place, it refuses by name** - a traveller with no identity, no
 * permission set, or a lease stamp that will not parse is a `Refusal`, never a
 * quiet "allow". That is the whole safety property: the frame would rather stop
 * than guess at a shape it has not been taught.
 *
 * The permission answer is three-valued on purpose. `allow` and `deny` are the
 * traveller's answer; `unplaced` means the traveller said nothing about this
 * tool, which is not the same as saying no and is not the same as saying yes.
 */

import { refusal, type Refusal, type RefusalCode } from './refusals.js'
import type { Policy, PolicyContext, PolicyTool, PolicyVerdict } from './policy.js'

export type TravellerKind = 'vant/tr-1' | 'pipestruct/traveller' | 'bridgestruct/policy' | 'minimal'

export interface TravellerIdentity {
  /** The subject: the person, agent or service the assistant acts for. */
  id: string
  org?: string
  role?: string
  team?: string
  agent?: string
}

export interface TravellerBudget {
  limit: number
  used: number
  /** What is being counted: `calls`, `tokens`, `cents`. Free text, for a person. */
  unit?: string
}

export interface TravellerLease {
  id: string
  /** Wall stamp. Compared against an injected `now()`, and refused when unreadable. */
  expiresAt: string
}

export interface TravellerAsk {
  tool: string
  /** The object the call touches, when the tool names one. */
  object?: string
  /** The operation: `send`, `merge`, `write`. */
  op?: string
}

export type TravellerVerdict =
  | { verdict: 'allow' }
  | { verdict: 'deny'; why: 'tool' | 'object' | 'op' }
  | { verdict: 'unplaced' }

export interface Traveller {
  kind: TravellerKind
  identity: TravellerIdentity
  budget?: TravellerBudget
  lease?: TravellerLease
  /** The three-valued answer. Never throws: a throwing traveller is read as `deny`. */
  allows(ask: TravellerAsk): TravellerVerdict
  /** The object this was read from, for a caller that needs the original. */
  raw: unknown
}

/** A traveller this frame cannot place. Carries the registry code, so a caller branches on it. */
export class TravellerShapeError extends Error {
  readonly code: RefusalCode
  readonly detail?: string
  constructor(code: RefusalCode, detail?: string) {
    super(refusal(code, detail).reason)
    this.name = 'TravellerShapeError'
    this.code = code
    this.detail = detail
  }
}

type Dict = Record<string, unknown>

const record = (value: unknown): Dict | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Dict) : undefined

const text = (value: unknown): string | undefined => {
  if (typeof value === 'string' && value.trim()) return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return undefined
}

const number = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined

const first = (source: Dict, keys: readonly string[]): string | undefined => {
  for (const key of keys) {
    const value = text(source[key])
    if (value !== undefined) return value
  }
  return undefined
}

/** The identity, from wherever the envelope put it. */
const identityOf = (source: Dict): TravellerIdentity | undefined => {
  const holders = [source.sub, source.subject, source.actor, source.traveller, source.identity, source]
    .map(record)
    .filter((value): value is Dict => Boolean(value))
  const merged: Dict = Object.assign({}, ...holders.slice().reverse())
  const id = first(merged, ['id', 'sub', 'subject', 'name', 'traveller', 'agent', 'actor'])
  if (!id) return undefined
  const identity: TravellerIdentity = { id }
  const org = first(merged, ['org', 'orgId', 'organization'])
  const role = first(merged, ['role', 'roleId'])
  const team = first(merged, ['team', 'teamId'])
  const agent = first(merged, ['agent', 'agentId'])
  if (org) identity.org = org
  if (role) identity.role = role
  if (team) identity.team = team
  if (agent) identity.agent = agent
  return identity
}

const budgetOf = (source: Dict): TravellerBudget | undefined => {
  const raw = record(source.budget) ?? record(source.spend) ?? record(source.quota)
  if (!raw) return undefined
  const limit = number(raw.limit) ?? number(raw.max) ?? number(raw.total)
  const used = number(raw.used) ?? number(raw.spent) ?? number(raw.count) ?? 0
  if (limit === undefined) return undefined
  const unit = text(raw.unit)
  return unit ? { limit, used, unit } : { limit, used }
}

const leaseOf = (source: Dict): TravellerLease | undefined => {
  const raw = record(source.lease) ?? record(source.leases)
  if (!raw) return undefined
  const expiresAt = first(raw, ['expiresAt', 'expires', 'until', 'expiry'])
  const id = first(raw, ['id', 'leaseId', 'name']) ?? (expiresAt ? `lease:${expiresAt}` : undefined)
  if (!id || !expiresAt) return undefined
  return { id, expiresAt }
}

/** One entry of a permission set, as the three-valued answer. */
const verdictOfEntry = (entry: unknown, ask: TravellerAsk): TravellerVerdict => {
  if (entry === true) return { verdict: 'allow' }
  if (entry === false) return { verdict: 'deny', why: 'tool' }
  const spec = record(entry)
  if (!spec) return { verdict: 'unplaced' }
  if (spec.allow === false || spec.granted === false) return { verdict: 'deny', why: 'tool' }
  const objects = Array.isArray(spec.objects) ? spec.objects.map(String) : undefined
  if (objects && ask.object && !objects.includes(ask.object)) return { verdict: 'deny', why: 'object' }
  const ops = Array.isArray(spec.ops) ? spec.ops.map(String) : Array.isArray(spec.operations) ? spec.operations.map(String) : undefined
  if (ops && ask.op && !ops.includes(ask.op)) return { verdict: 'deny', why: 'op' }
  return { verdict: 'allow' }
}

/** A permission set as a map, from whichever container the shape used. */
const permissionMap = (source: Dict): Map<string, unknown> | undefined => {
  const map = new Map<string, unknown>()
  const take = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) {
        const spec = record(item)
        if (!spec) continue
        const name = first(spec, ['tool', 'name', 'toolName', 'capability'])
        if (name) map.set(name, spec)
      }
      return
    }
    const entries = record(value)
    if (!entries) return
    // A pipestruct registry is an object with get()/has(); a plain map is the
    // same data without the accessor, so both are read the same way.
    const accessor = entries as { get?: unknown; has?: unknown; keys?: unknown }
    if (typeof accessor.get === 'function' || typeof accessor.has === 'function') {
      const listed =
        typeof accessor.keys === 'function'
          ? ((accessor.keys as () => unknown[])() as unknown[])
          : Array.isArray(accessor.keys)
            ? (accessor.keys as unknown[])
            : []
      for (const key of listed) map.set(String(key), (accessor.get as (name: string) => unknown)(String(key)))
      return
    }
    for (const [key, entry] of Object.entries(entries)) map.set(key, entry)
  }
  take(source.permissions)
  take(source.grants)
  take(source.registry)
  return map.size ? map : undefined
}

/** The most specific entry: the exact tool, then a `memory.*` family, then `*`. */
const entryFor = (map: Map<string, unknown>, tool: string): { found: boolean; entry?: unknown } => {
  if (map.has(tool)) return { found: true, entry: map.get(tool) }
  const dot = tool.lastIndexOf('.')
  if (dot > 0) {
    const family = `${tool.slice(0, dot)}.*`
    if (map.has(family)) return { found: true, entry: map.get(family) }
  }
  if (map.has('*')) return { found: true, entry: map.get('*') }
  return { found: false }
}

/**
 * The minimal contract: `can(toolName)`, `allows(toolName)`, `permits(toolName)`.
 *
 * The name is the first argument, because that is what a traveller written
 * against the earlier contract passes and what a permission service is asked.
 * The whole ask is the second argument, so a traveller that also wants the
 * object or the operation can read it without a second method.
 */
const canOf = (source: Dict): ((ask: TravellerAsk) => unknown) | undefined => {
  for (const key of ['can', 'allows', 'permits']) {
    const fn = source[key]
    if (typeof fn === 'function') {
      return (ask: TravellerAsk) => (fn as (name: string, ask: TravellerAsk) => unknown).call(source, ask.tool, ask)
    }
  }
  return undefined
}

/**
 * Read a traveller, or refuse it by name.
 *
 * The four shapes are told apart by what they carry, not by a tag: `tr` for a
 * vant envelope, a permission set for a pipestruct traveller, a lease or an
 * org/role pair for a bridgestruct policy, and a bare `can()` for the minimal
 * contract this frame started with. An object that matches none of them is
 * refused - reading it as "allow" would be the quiet widening this file exists
 * to prevent.
 */
export function readTraveller(value: unknown): Traveller {
  const already = record(value)
  if (already && typeof (already as { allows?: unknown }).allows === 'function' && typeof already.kind === 'string') {
    return value as Traveller
  }

  const source = record(value)
  if (!source) {
    throw new TravellerShapeError('traveller/unrecognised', `${value === null ? 'null' : typeof value} is not a traveller`)
  }

  const identity = identityOf(source)
  const can = canOf(source)
  const permissions = permissionMap(source)
  const budget = budgetOf(source)
  const lease = leaseOf(source)

  const tr = source.tr ?? source.version
  const isVant = tr === '1' || tr === 1 || tr === 'tr/1'
  const policyBlock = record(source.policy)
  // A `policy` block with a lease or a budget is bridgestruct's, whatever else
  // the object carries; a bare permission set is pipestruct's.
  const isBridgestructPolicy = Boolean(policyBlock && (record(policyBlock.lease) ?? record(policyBlock.budget)))

  let kind: TravellerKind
  if (isVant) kind = 'vant/tr-1'
  else if (isBridgestructPolicy) kind = 'bridgestruct/policy'
  else if (permissions) kind = 'pipestruct/traveller'
  else if (lease || (identity?.org && identity?.role)) kind = 'bridgestruct/policy'
  else if (can) kind = 'minimal'
  else {
    throw new TravellerShapeError(
      'traveller/unrecognised',
      'it carries none of: a tr/1 envelope, a permission set (permissions, grants, registry), a lease or org/role pair, or a can(tool) method',
    )
  }

  if (!identity) {
    throw new TravellerShapeError(
      'traveller/no-identity',
      'it names no subject, so nothing says who the assistant would be speaking for',
    )
  }

  const policy = record(source.policy)
  const budgetFromPolicy = policy ? budgetOf(policy) : undefined
  const leaseFromPolicy = policy ? leaseOf(policy) : undefined

  return {
    kind,
    identity,
    budget: budget ?? budgetFromPolicy,
    lease: lease ?? leaseFromPolicy,
    raw: value,
    allows(ask) {
      const wanted: TravellerAsk = { tool: String(ask?.tool ?? '').trim(), object: ask?.object, op: ask?.op }
      if (!wanted.tool) return { verdict: 'unplaced' }
      if (permissions) {
        const { found, entry } = entryFor(permissions, wanted.tool)
        if (found) return verdictOfEntry(entry, wanted)
        // A registry that says nothing about this tool is a gap, but a traveller
        // that also carries can() can still answer for it.
      }
      if (can) {
        try {
          const answer = can(wanted)
          if (answer === true) return { verdict: 'allow' }
          if (answer === false) return { verdict: 'deny', why: 'tool' }
          return { verdict: 'unplaced' }
        } catch {
          return { verdict: 'deny', why: 'tool' }
        }
      }
      return { verdict: 'unplaced' }
    },
  }
}

export interface TravellerPolicyOptions {
  /** The identity the assistant must be speaking for. A mismatch is a refusal. */
  require?: { org?: string; role?: string; team?: string }
  /** The operation a tool performs, when the tool does not name one itself. */
  op?: string
  /** What one call costs, in the budget's own unit. Default 1. */
  cost?: (tool: PolicyTool) => number
  /** Milliseconds since the epoch, for the lease. Default `Date.now`. */
  now?: () => number
}

const expired = (lease: TravellerLease, now: number): string | undefined => {
  const at = Date.parse(lease.expiresAt)
  if (Number.isNaN(at)) return `the lease stamp ${JSON.stringify(lease.expiresAt)} does not parse, so it cannot be trusted`
  return at <= now ? `the lease ${lease.id} expired at ${lease.expiresAt}` : undefined
}

/**
 * A traveller's permission, as a policy.
 *
 * The four questions are asked in the order that stops the most work first: the
 * lease (is it still ours), the identity (is it still the right org and role),
 * the budget (is there any left), then the permission itself. Each answer is a
 * named refusal, so a caller can tell "the lease ran out" from "the traveller
 * never covered this tool" without reading the sentence.
 */
export function travellerPolicy(traveller: unknown, options: TravellerPolicyOptions = {}): Policy {
  const read = readTraveller(traveller)
  const now = options.now ?? (() => Date.now())
  const cost = options.cost ?? (() => 1)
  const require = options.require ?? {}

  return {
    check(tool) {
      if (read.lease) {
        const problem = expired(read.lease, now())
        if (problem) return refusal('traveller/lease-expired', problem)
      }

      const { org, role, team } = read.identity
      if (require.org && org !== require.org) {
        return refusal('traveller/org-mismatch', `it speaks for ${org ?? '(no org)'}, and this frame requires ${require.org}`)
      }
      if (require.role && role !== require.role) {
        return refusal('traveller/role-mismatch', `it holds ${role ?? '(no role)'}, and this frame requires ${require.role}`)
      }
      if (require.team && team !== require.team) {
        return refusal('traveller/role-mismatch', `it sits on team ${team ?? '(no team)'}, and this frame requires ${require.team}`)
      }

      if (read.budget) {
        const spend = Math.max(0, cost(tool))
        if (read.budget.used + spend > read.budget.limit) {
          const unit = read.budget.unit ? ` ${read.budget.unit}` : ''
          return refusal(
            'traveller/budget-exhausted',
            `${tool.name} costs ${spend}${unit} and ${read.budget.used}/${read.budget.limit}${unit} is spent`,
          )
        }
      }

      const ask: TravellerAsk = { tool: tool.name, object: tool.object, op: options.op }
      const answer = read.allows(ask)
      if (answer.verdict === 'allow') return { ok: true }
      if (answer.verdict === 'deny') {
        const where = ask.object ? ` on ${ask.object}` : ''
        if (answer.why === 'object') {
          return refusal('traveller/unknown-object', `${read.identity.id} may not touch ${ask.object} with ${tool.name}`)
        }
        return refusal('traveller/not-permitted', `${read.identity.id}${where} may not use ${tool.name}`)
      }
      return refusal('traveller/no-permission', `nothing in the ${read.kind} traveller covers ${tool.name}`)
    },
  }
}

/** The refusal a traveller shape produces, when reading it failed. */
export function travellerRefusal(error: unknown): Refusal {
  if (error instanceof TravellerShapeError) return refusal(error.code, error.detail)
  const detail = error instanceof Error ? error.message : String(error)
  return refusal('traveller/unrecognised', detail)
}
