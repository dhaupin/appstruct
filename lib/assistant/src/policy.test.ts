import { describe, expect, it } from 'vitest'

import {
  allowAllPolicy,
  allowToolsPolicy,
  combinePolicies,
  localOnlyPolicy,
  travellerPolicy,
} from './policy.js'
import { peerPolicy, probePeers, type PeerReport } from './peers.js'

const tool = (name: string, peer?: string) => ({ name, peer })

describe('policy', () => {
  it('local-only allows a tool with no peer and refuses one that needs a peer', () => {
    const policy = localOnlyPolicy()
    expect(policy.check(tool('memory.set'))).toEqual({ ok: true })
    expect(policy.check(tool('bridge.x.send', 'bridgestruct'))).toMatchObject({ ok: false })
  })

  it('allow-tools takes an exact name and a family', () => {
    const policy = allowToolsPolicy(['memory.*', 'fs.read'])
    expect(policy.check(tool('memory.set')).ok).toBe(true)
    expect(policy.check(tool('fs.read')).ok).toBe(true)
    expect(policy.check(tool('fs.write'))).toMatchObject({ ok: false })
  })

  it('a traveller caps by can(), and a refusal names the tool', () => {
    const policy = travellerPolicy({ id: 'buffy', can: (name: string) => name !== 'fs.write' })
    expect(policy.check(tool('fs.read')).ok).toBe(true)
    expect(policy.check(tool('fs.write'))).toMatchObject({ ok: false, code: 'traveller/not-permitted' })
    expect(policy.check(tool('fs.write')).reason).toMatch(/buffy may not use fs\.write/)
  })

  it('accepts allows() as the other spelling', () => {
    const policy = travellerPolicy({ id: 'buffy', allows: () => true })
    expect(policy.check(tool('anything')).ok).toBe(true)
  })

  it('refuses a traveller it cannot place, instead of reading it as allow', () => {
    expect(() => travellerPolicy({ id: 'mute' })).toThrow(/not a shape this frame can place/)
    expect(() => travellerPolicy({ name: 'nameless', can: () => true })).not.toThrow()
    expect(() => travellerPolicy({ can: () => true })).toThrow(/names no one/)
  })

  it('turns a traveller that throws into a refusal naming the tool', () => {
    const policy = travellerPolicy({
      id: 'buffy',
      can: () => {
        throw new Error('the permission service is down')
      },
    })
    expect(policy.check(tool('fs.read'))).toMatchObject({ ok: false, code: 'traveller/not-permitted' })
  })

  it('every policy must agree, and the first refusal is the one reported', () => {
    const policy = combinePolicies(localOnlyPolicy(), allowToolsPolicy(['memory.*']))
    expect(policy.check(tool('memory.set')).ok).toBe(true)
    expect(policy.check(tool('fs.read'))).toMatchObject({ ok: false, code: 'traveller/not-permitted' })
    expect(policy.check(tool('bridge.x.send', 'bridgestruct'))).toMatchObject({ ok: false, reason: /needs bridgestruct/ })
  })

  it('no policies at all is allow, said out loud', () => {
    expect(combinePolicies().check(tool('anything')).ok).toBe(true)
    expect(allowAllPolicy().check(tool('anything')).ok).toBe(true)
  })
})

const report = (present: string[]): PeerReport => {
  const peers = ['bridgestruct', 'pipestruct', 'vant'].map((name) => ({
    name: name as 'bridgestruct',
    present: present.includes(name),
    note: '',
  }))
  return {
    peers,
    present: peers.filter((peer) => peer.present).map((peer) => peer.name),
    absent: peers.filter((peer) => !peer.present).map((peer) => peer.name),
    describe: () => '',
  }
}

describe('peers', () => {
  it('reports every peer as absent when nothing resolves, and still answers', async () => {
    const probed = await probePeers({
      load: async () => {
        throw new Error('MODULE_NOT_FOUND')
      },
    })
    expect(probed.absent).toEqual(['bridgestruct', 'pipestruct', 'vant'])
    expect(probed.present).toEqual([])
    expect(probed.describe()).toContain('bridgestruct: absent')
  })

  it('reports the ones that resolve, with a version when the module declares one', async () => {
    const probed = await probePeers({
      load: async (specifier) => {
        if (specifier === 'bridgestruct') return { version: '0.9.0' }
        throw new Error('absent')
      },
    })
    expect(probed.present).toEqual(['bridgestruct'])
    expect(probed.peers[0].version).toBe('0.9.0')
    expect(probed.describe()).toContain('bridgestruct: present 0.9.0')
  })

  it('refuses a tool whose peer is absent, and allows it once the peer is there', () => {
    expect(peerPolicy(report([])).check(tool('bridge.x.send', 'bridgestruct'))).toMatchObject({
      ok: false,
      reason: /needs bridgestruct, which is not installed/,
    })
    expect(peerPolicy(report(['bridgestruct'])).check(tool('bridge.x.send', 'bridgestruct'))).toEqual({ ok: true })
  })

  it('a traveller narrows what the probe left open', () => {
    const policy = peerPolicy(report(['bridgestruct']), { traveller: { id: 'buffy', can: (name: string) => name.startsWith('bridge.') } })
    expect(policy.check(tool('bridge.x.send', 'bridgestruct')).ok).toBe(true)
    expect(policy.check(tool('memory.set'))).toMatchObject({ ok: false })
  })

  it('the guide scope narrows it further', () => {
    const policy = peerPolicy(report(['bridgestruct']), { allow: ['memory.*'] })
    expect(policy.check(tool('memory.set')).ok).toBe(true)
    expect(policy.check(tool('bridge.x.send', 'bridgestruct'))).toMatchObject({ ok: false, reason: /not in the scope/ })
  })
})
