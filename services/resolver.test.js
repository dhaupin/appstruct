import { describe, expect, it } from 'vitest'
import { formatProblems, resolveSchema } from './resolver.js'

const available = {
  '@creadev.org/qos': { dir: 'lib/qos', version: '0.3.4', built: true },
  '@creadev.org/security': { dir: 'lib/security', version: '0.4.0', built: true },
  '@creadev.org/api': { dir: 'lib/api', version: '0.3.1', built: false },
}

const schema = (components, extra = {}) => ({ name: 'test', components, ...extra })
const reasons = (result) => result.problems.map((p) => `${p.where}: ${p.problem}`).join('\n')

describe('resolveSchema', () => {
  it('turns components into namespaces, in declaration order', () => {
    const result = resolveSchema(
      schema([
        { use: '@creadev.org/security', as: 'guard' },
        { use: '@creadev.org/qos', as: 'qos' },
      ]),
      { available },
    )

    expect(result.ok).toBe(true)
    expect(result.graph.map((g) => g.as)).toEqual(['guard', 'qos'])
    expect(result.graph[0].import).toBe("import * as guard from '@creadev.org/security'")
    expect(result.graph[1].version).toBe('0.3.4')
  })

  it('carries config through untouched', () => {
    const config = { cors: { origins: ['https://creadev.org'] } }
    const result = resolveSchema(schema([{ use: '@creadev.org/security', as: 'guard', config }]), { available })

    expect(result.ok).toBe(true)
    expect(result.graph[0].config).toEqual(config)
  })

  it('refuses a component with no namespace, and says why it matters', () => {
    const result = resolveSchema(schema([{ use: '@creadev.org/qos' }]), { available })

    expect(result.ok).toBe(false)
    expect(reasons(result)).toContain('has no "as"')
    expect(result.problems[0].fix).toContain('CircuitBreaker')
  })

  it('refuses one namespace bound to two components', () => {
    const result = resolveSchema(
      schema([
        { use: '@creadev.org/qos', as: 'thing' },
        { use: '@creadev.org/security', as: 'thing' },
      ]),
      { available },
    )

    expect(result.ok).toBe(false)
    expect(reasons(result)).toContain('"thing" is already bound to @creadev.org/qos')
  })

  it('refuses the same component composed twice', () => {
    const result = resolveSchema(
      schema([
        { use: '@creadev.org/qos', as: 'qos' },
        { use: '@creadev.org/qos', as: 'qosAgain' },
      ]),
      { available },
    )

    expect(result.ok).toBe(false)
    expect(reasons(result)).toContain('is bound twice')
  })

  it('refuses a namespace that cannot be imported', () => {
    const dashed = resolveSchema(schema([{ use: '@creadev.org/qos', as: 'my-qos' }]), { available })
    const reserved = resolveSchema(schema([{ use: '@creadev.org/qos', as: 'default' }]), { available })

    expect(dashed.ok).toBe(false)
    expect(reasons(dashed)).toContain('is not an identifier')
    expect(reserved.ok).toBe(false)
    expect(reasons(reserved)).toContain('is a reserved word')
  })

  it('refuses a component that is not installed', () => {
    const result = resolveSchema(schema([{ use: '@creadev.org/absent', as: 'absent' }]), { available })

    expect(result.ok).toBe(false)
    expect(result.problems[0].problem).toBe('"@creadev.org/absent" is not installed')
    expect(result.problems[0].fix).toContain('npm install')
  })

  it('names the task when the spec is a request rather than a name', () => {
    const result = resolveSchema(schema([{ use: '@creadev.org/qos@^0.3.0', as: 'qos' }]), { available })

    expect(result.ok).toBe(false)
    expect(result.problems[0].fix).toContain('T047')
  })

  it('only demands dist when the caller asks for it', () => {
    const entries = [{ use: '@creadev.org/api', as: 'api' }]

    expect(resolveSchema(schema(entries), { available, requireBuilt: false }).ok).toBe(true)

    const built = resolveSchema(schema(entries), { available, requireBuilt: true })
    expect(built.ok).toBe(false)
    expect(built.problems[0].problem).toBe('"@creadev.org/api" has no dist/')
  })

  it('refuses unknown keys at both levels', () => {
    const entry = resolveSchema(schema([{ use: '@creadev.org/qos', as: 'qos', version: '1' }]), { available })
    const top = resolveSchema(schema([{ use: '@creadev.org/qos', as: 'qos' }], { version: 2 }), { available })

    expect(reasons(entry)).toContain('unknown key "version"')
    expect(reasons(top)).toContain('unknown key "version"')
  })

  it('refuses config that is not an object', () => {
    const result = resolveSchema(schema([{ use: '@creadev.org/qos', as: 'qos', config: ['a'] }]), { available })

    expect(result.ok).toBe(false)
    expect(reasons(result)).toContain('"config" is a list')
  })

  it('refuses a schema with nothing to compose', () => {
    expect(resolveSchema(schema([]), { available }).ok).toBe(false)
    expect(resolveSchema({ name: 'test' }, { available }).ok).toBe(false)
    expect(resolveSchema(null, { available }).ok).toBe(false)
  })

  it('refuses a name that is not a slug', () => {
    const result = resolveSchema({ name: 'Edge API', components: [{ use: '@creadev.org/qos', as: 'qos' }] }, { available })

    expect(result.ok).toBe(false)
    expect(reasons(result)).toContain('lower-case letters, digits and dashes')
  })

  it('checks that bind names declared namespaces', () => {
    const good = resolveSchema(
      schema(
        [
          { use: '@creadev.org/security', as: 'guard' },
          { use: '@creadev.org/qos', as: 'qos' },
        ],
        { bind: [{ 'qos.retry': 'guard.createWaf' }] },
      ),
      { available },
    )
    const typo = resolveSchema(
      schema([{ use: '@creadev.org/security', as: 'guard' }], { bind: [{ 'qoss.retry': 'guard.createWaf' }] }),
      { available },
    )

    expect(good.ok).toBe(true)
    expect(typo.ok).toBe(false)
    expect(reasons(typo)).toContain('names namespace "qoss"')
  })

  it('formats a problem as the CLI prints it', () => {
    const result = resolveSchema(schema([{ use: '@creadev.org/qos' }]), { available })
    const text = formatProblems(result.problems)

    expect(text).toContain('components[0]:')
    expect(text).toContain('\n  fix: ')
  })
})
