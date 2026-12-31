/**
 * What the toolbelt is allowed to do.
 *
 * A policy is one question - may this tool run - answered as a verdict rather
 * than a boolean, so a refusal can say why. The default is not "allow": a tool
 * that needs a peer which is not installed refuses, because a frame that quietly
 * degrades is a frame whose runs cannot be explained afterwards.
 */

export type PolicyVerdict = { ok: true } | { ok: false; reason: string }

export interface Policy {
  check(tool: { name: string; peer?: string }): PolicyVerdict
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
        ? { ok: false, reason: `${tool.name} needs ${tool.peer}, which is not installed; this frame is local-only` }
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
      return { ok: false, reason: `${tool.name} is not in the scope this assistant was given` }
    },
  }
}

/**
 * A traveller's permission, as a policy.
 *
 * `vant` owns travellers and `pipestruct` owns the privileged operations they
 * reach, and both are optional peers. Rather than guess at an object graph this
 * frame has never seen, the contract is one method: `can(toolName)` (or
 * `allows(toolName)`). A traveller that answers neither is refused at
 * construction, because a permission object that cannot answer the one question
 * is not a permission, and reading it as "allow" would be the quiet widening.
 */
export function travellerPolicy(traveller: unknown): Policy {
  const holder = traveller as { can?: unknown; allows?: unknown; name?: unknown } | null | undefined
  const can = typeof holder?.can === 'function' ? (holder.can as (name: string) => boolean) : undefined
  const allows = typeof holder?.allows === 'function' ? (holder.allows as (name: string) => boolean) : undefined
  const ask = can ?? allows
  if (!ask) {
    const who = typeof holder?.name === 'string' ? ` "${holder.name}"` : ''
    throw new Error(
      `a traveller${who} must expose can(toolName) or allows(toolName); without one the frame cannot cap the toolbelt, and guessing "allow" is the failure this refuses`,
    )
  }
  return {
    check: (tool) => {
      let verdict: unknown
      try {
        verdict = ask.call(traveller, tool.name)
      } catch (error) {
        return { ok: false, reason: `the traveller refused ${tool.name}: ${(error as Error).message}` }
      }
      return verdict === true ? OK : { ok: false, reason: `the traveller does not permit ${tool.name}` }
    },
  }
}

/** Every policy must agree. The first refusal is the one reported. */
export function combinePolicies(...policies: readonly Policy[]): Policy {
  const live = policies.filter(Boolean)
  if (!live.length) return allowAllPolicy()
  return {
    check: (tool) => {
      for (const policy of live) {
        const verdict = policy.check(tool)
        if (!verdict.ok) return verdict
      }
      return OK
    },
  }
}
