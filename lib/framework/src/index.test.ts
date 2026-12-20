import { describe, expect, it } from 'vitest'
import * as framework from './index'

describe('framework', () => {
  it('re-exports every shipped component under its own namespace', () => {
    const expected = [
      'api', 'auth', 'cache', 'config', 'encrypt', 'escrow', 'event',
      'lock', 'network', 'qos', 'runtime', 'sandbox', 'security', 'server', 'storage',
    ]
    for (const name of expected) {
      expect(framework, name).toHaveProperty(name)
    }
  })

  it('namespaces keep the five colliding names apart', () => {
    // get (api, config), getStatus (network, runtime), and withRetry /
    // withTimeout / CircuitBreaker (network, qos). A flat re-export of the
    // family cannot compile; this is the whole reason for the namespaces.
    expect(typeof framework.config.get).toBe('function')
    expect(typeof framework.api.get).toBe('function')
    expect(typeof framework.qos.withRetry).toBe('function')
    expect(typeof framework.network.withRetry).toBe('function')
    expect(typeof framework.runtime.getStatus).toBe('function')
    expect(typeof framework.network.getStatus).toBe('function')
  })

  it('every namespace is a real module, not an empty object', () => {
    for (const [name, ns] of Object.entries(framework)) {
      expect(Object.keys(ns as object).length, name).toBeGreaterThan(0)
    }
  })
})
