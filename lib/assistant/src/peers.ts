/**
 * The peers: `bridgestruct`, `pipestruct`, `vant`, and what happens without them.
 *
 * All three are optional. The frame loads with none of them installed, runs
 * local tools, and says which ones it could not find. That is the whole point:
 * an assistant library that demanded the org, the gate and the wire before it
 * would run a turn is a library nobody can try.
 *
 * **No npm `peerDependencies`.** Two reasons, both real:
 *
 * 1. `vant` on the public registry is a Vue component library, not the org and
 *    travellers package. Declaring it as a peer would make `npm install` pull a
 *    UI framework into a server-side assistant.
 * 2. A declared peer that is missing prints an install warning and still
 *    resolves nothing at runtime, so the frame would still have to probe.
 *
 * So presence is decided at runtime by a dynamic `import()` through a variable
 * specifier, which is also why an absent peer is a caught error rather than a
 * build failure.
 */

import { allowAllPolicy, combinePolicies, localOnlyPolicy, travellerPolicy, type Policy } from './policy.js'
import { refusal } from './refusals.js'

export const PEERS = ['bridgestruct', 'pipestruct', 'vant'] as const
export type PeerName = (typeof PEERS)[number]

export interface Peer {
  name: PeerName
  present: boolean
  /** The package's own version, when it declares one we can read. */
  version?: string
  /** One plain sentence: what this means for the toolbelt. */
  note: string
}

export interface PeerReport {
  peers: Peer[]
  present: PeerName[]
  absent: PeerName[]
  /** One line per peer, for a log line or a README. */
  describe(): string
}

export interface ProbeOptions {
  /**
   * Where a module comes from. Default: a dynamic `import()` of the bare name.
   * A test injects its own so nothing has to be installed.
   */
  load?: (specifier: string) => Promise<unknown>
}

const defaultLoad = (specifier: string): Promise<unknown> => import(/* @vite-ignore */ specifier)

const NOTES: Record<PeerName, string> = {
  bridgestruct: 'bridges attach as tools, and a conversation can wake the inbox',
  pipestruct: 'a traveller can cap what the toolbelt may do',
  vant: 'a traveller can cap what the toolbelt may do',
}

const versionOf = (mod: unknown): string | undefined => {
  const holder = mod as { version?: unknown; default?: { version?: unknown } } | null | undefined
  for (const value of [holder?.version, holder?.default?.version]) {
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return undefined
}

export async function probePeers(options: ProbeOptions = {}): Promise<PeerReport> {
  const load = options.load ?? defaultLoad
  const peers: Peer[] = []
  for (const name of PEERS) {
    let present = false
    let version: string | undefined
    try {
      const mod = await load(name)
      present = Boolean(mod)
      version = versionOf(mod)
    } catch {
      present = false
    }
    peers.push({
      name,
      present,
      version,
      note: present ? NOTES[name] : `${name} is not installed, so ${NOTES[name]} is not available`,
    })
  }
  const present = peers.filter((peer) => peer.present).map((peer) => peer.name)
  const absent = peers.filter((peer) => !peer.present).map((peer) => peer.name)
  return {
    peers,
    present,
    absent,
    describe: () => peers.map((peer) => `${peer.name}: ${peer.present ? `present${peer.version ? ` ${peer.version}` : ''}` : 'absent'}`).join('; '),
  }
}

export interface PeerPolicyOptions {
  /** A traveller or permission from `vant`/`pipestruct`. See `travellerPolicy`. */
  traveller?: unknown
  /** Tool names the guide's scope allows. Empty means every tool the belt declares. */
  allow?: readonly string[]
}

/**
 * The policy a probe implies.
 *
 * Absent peers are refused by name, a traveller caps what is left, and the
 * guide's own scope narrows it further. With no traveller and no absent peer the
 * result is "allow", which is the honest reading of a frame with nothing to
 * enforce.
 */
export function peerPolicy(report: PeerReport, options: PeerPolicyOptions = {}): Policy {
  const policies: Policy[] = []
  const missing = new Set(report.absent)
  policies.push({
    check: (tool) =>
      tool.peer && missing.has(tool.peer as PeerName)
        ? refusal('tool/failed', `${tool.name} needs ${tool.peer}, which is not installed`)
        : { ok: true },
  })
  if (options.traveller !== undefined) policies.push(travellerPolicy(options.traveller))
  if (options.allow?.length) {
    const exact = new Set(options.allow.filter((name) => !name.endsWith('.*')))
    const families = options.allow.filter((name) => name.endsWith('.*')).map((name) => name.slice(0, -1))
    policies.push({
      check: (tool) =>
        exact.has(tool.name) || families.some((prefix) => tool.name.startsWith(prefix))
          ? { ok: true }
          : refusal('traveller/not-permitted', `${tool.name} is not in the scope this assistant was given`),
    })
  }
  if (!policies.length) return allowAllPolicy()
  return combinePolicies(...policies)
}

/** The policy for a frame that could not load a single peer. */
export const localOnly = localOnlyPolicy
