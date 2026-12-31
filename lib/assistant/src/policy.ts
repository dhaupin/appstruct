/**
 * What the toolbelt is allowed to do.
 *
 * A policy is one question - may this tool run - answered as a verdict rather
 * than a boolean, so a refusal can say why and a caller can branch on a code.
 * The default is not "allow": a tool that needs a peer which is not installed
 * refuses, because a frame that quietly degrades is a frame whose runs cannot be
 * explained afterwards.
 *
 * There are four policies worth having, and they answer different questions:
 *
 * - `localOnlyPolicy` - may this run at all without its peer installed?
 * - `allowToolsPolicy` - is this tool inside the guide's scope?
 * - `travellerPolicy` - does the traveller the assistant acts for permit it?
 * - `grantPolicy` - may the assistant speak for someone, outward, at all?
 *
 * They compose: `combinePolicies` runs them in order and the first refusal is the
 * one reported, so the reason names the narrowest gate that closed.
 */

import { refusal, type Refusal } from './refusals.js'

export type PolicyVerdict = { ok: true } | Refusal

/** The outward actions a grant has to cover before the provider is reached. */
export type OutwardKind = 'send' | 'pr' | 'comment' | 'task'

/** The tool as a policy sees it. `object` is the thing the call would touch. */
export interface PolicyTool {
  name: string
  peer?: string
  outward?: OutwardKind
  object?: string
}

/** What a policy may know about this particular call, when the belt has it. */
export interface PolicyContext {
  args?: Record<string, unknown>
  thread?: string
  dryRun?: boolean
}

export interface Policy {
  check(tool: PolicyTool, context?: PolicyContext): PolicyVerdict
}

const OK: PolicyVerdict = { ok: true }

/** Allow every tool. For a test or a trusted single-purpose runner. */
export function allowAllPolicy(): Policy {
  return { check: () => OK }
}

/**
 * Refuse anything that needs a peer, and allow the rest.
 *
 * This is the policy a frame runs under when `bridgestruct`, `pipestruct` and
 * `vant` are all absent: the local tools work, and a tool that would reach a
 * service says so instead of failing at call time with a module error.
 */
export function localOnlyPolicy(): Policy {
  return {
    check: (tool) =>
      tool.peer
        ? refusal('tool/failed', `${tool.name} needs ${tool.peer}, which is not installed; this frame is local-only`)
        : OK,
  }
}

/** Only the named tools. `memory.*` allows a family, `memory.set` allows one. */
export function allowToolsPolicy(names: readonly string[]): Policy {
  const exact = new Set(names.filter((name) => !name.endsWith('.*')).map((name) => name.trim()))
  const families = names.filter((name) => name.endsWith('.*')).map((name) => name.slice(0, -1))
  return {
    check: (tool) => {
      if (exact.has(tool.name) || families.some((prefix) => tool.name.startsWith(prefix))) return OK
      return refusal('traveller/not-permitted', `${tool.name} is not in the scope this assistant was given`)
    },
  }
}

/**
 * A grant, as the gate on everything outward.
 *
 * Sending a message, opening a pull request, commenting and filing a task all
 * leave the frame, so all four check the grant first - before `plan`, before
 * `commit`, and therefore before any provider is reached. A refusal here is the
 * frame's own words: the provider is never called and never quoted, which is the
 * property that makes a revoked grant mean something.
 *
 * An absent grant is a refusal, not a permission. A frame that read "no grant"
 * as "no restriction" would be one bug away from acting for nobody in
 * particular.
 */
export function grantPolicy(grant: Grant | null | undefined): Policy {
  return {
    check: (tool) => {
      if (!tool.outward) return OK
      if (!grant) {
        return refusal('grant/missing', `${tool.name} would ${tool.outward} outward, and this frame holds no grant`)
      }
      if (grant.revoked) {
        const note = grant.note ? ` (${grant.note})` : ''
        return refusal('grant/revoked', `the grant was revoked${note}, so ${tool.name} cannot ${tool.outward}`)
      }
      if (!grant.kinds.includes(tool.outward)) {
        const covers = grant.kinds.length ? grant.kinds.join(', ') : 'nothing'
        return refusal('grant/refused', `the grant covers ${covers}, and ${tool.name} would ${tool.outward}`)
      }
      if (grant.objects && tool.object && !grant.objects.includes(tool.object)) {
        return refusal(
          'grant/refused',
          `the grant covers ${grant.objects.join(', ') || 'no object'}, and ${tool.name} would touch ${tool.object}`,
        )
      }
      return OK
    },
  }
}

/** What an assistant has been given leave to do outward. */
export interface Grant {
  kinds: readonly OutwardKind[]
  /** The objects it covers, when it names them. */
  objects?: readonly string[]
  revoked?: boolean
  /** Why it was revoked, carried into the refusal. */
  note?: string
}


/** Every policy must agree. The first refusal is the one reported. */
export function combinePolicies(...policies: readonly (Policy | undefined | null)[]): Policy {
  const live = policies.filter((policy): policy is Policy => Boolean(policy))
  if (!live.length) return allowAllPolicy()
  return {
    check: (tool, context) => {
      for (const policy of live) {
        const verdict = policy.check(tool, context)
        if (!verdict.ok) return verdict
      }
      return OK
    },
  }
}

export { travellerPolicy, type TravellerPolicyOptions } from './traveller.js'
