/**
 * Composition as data: a schema in, a namespace graph out.
 *
 * Pure by construction. It reads no file, dials nothing and spawns nothing -
 * the caller passes what it knows about the components on disk, and gets back
 * either a graph or every reason it is not one. That is what lets the layer law
 * hold here (a service may not import `node:fs`) and what makes the hostile
 * cases testable without a filesystem.
 */

const TOP_KEYS = new Set(['$schema', 'name', 'description', 'components', 'bind'])
const ENTRY_KEYS = new Set(['use', 'as', 'config'])
const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/
const SCHEMA_NAME = /^[a-z0-9][a-z0-9-]*$/

// `import * as <as>` is a binding, so the reserved words and the two strict-mode
// names cannot be namespaces however much a schema author likes them.
const RESERVED = new Set([
  'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger',
  'default', 'delete', 'do', 'else', 'enum', 'eval', 'export', 'extends', 'false',
  'finally', 'for', 'function', 'if', 'implements', 'import', 'in', 'instanceof',
  'interface', 'let', 'new', 'null', 'package', 'private', 'protected', 'public',
  'return', 'static', 'super', 'switch', 'this', 'throw', 'true', 'try', 'typeof',
  'var', 'void', 'while', 'with', 'yield', 'arguments',
])

const isPlainObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v)
const problem = (where, text, fix) => ({ where, problem: text, fix })

// A spec that asks to be fetched rather than looked up: a path, a url, or a
// name carrying its own version.
const looksLikeRequest = (spec) =>
  spec.startsWith('.') ||
  spec.startsWith('/') ||
  spec.includes('://') ||
  spec.startsWith('git+') ||
  spec.startsWith('github:') ||
  spec.includes('@', 1)

/**
 * @param {unknown} schema parsed schema JSON
 * @param {{available?: Record<string, {dir?: string, version?: string, built?: boolean}>, requireBuilt?: boolean}} options
 *   `available` maps a component name to what the caller knows about it.
 *   `requireBuilt` demands a `dist/` - true for `resolve` (a graph points at
 *   artifacts), false for `check` (which must pass before a build).
 * @returns {{ok: boolean, name: string|null, graph: Array<object>, problems: Array<{where: string, problem: string, fix: string}>}}
 */
export function resolveSchema(schema, { available = {}, requireBuilt = false } = {}) {
  const graph = []

  if (!isPlainObject(schema)) {
    return {
      ok: false,
      name: null,
      graph,
      problems: [problem('schema', 'a schema is a JSON object', 'write { "name": "...", "components": [{ "use": "...", "as": "..." }] }')],
    }
  }

  const problems = []
  const name = typeof schema.name === 'string' && schema.name.trim() ? schema.name : null

  for (const key of Object.keys(schema)) {
    if (!TOP_KEYS.has(key)) {
      problems.push(problem('schema', `unknown key "${key}"`, `allowed: ${[...TOP_KEYS].join(', ')}`))
    }
  }

  if (!name) {
    problems.push(problem('schema', 'no "name"', 'name the schema; it is the filename without .json'))
  } else if (!SCHEMA_NAME.test(name)) {
    problems.push(problem(`schema "${name}"`, 'a schema name is lower-case letters, digits and dashes', 'rename it, e.g. "edge-api"'))
  }

  if (!Array.isArray(schema.components) || schema.components.length === 0) {
    problems.push(problem('components', 'no components', 'a schema with nothing to compose is not a schema; list at least one { "use": ..., "as": ... }'))
    return { ok: false, name, graph, problems }
  }

  const byAs = new Map()
  const byUse = new Map()

  schema.components.forEach((entry, i) => {
    const where = `components[${i}]`

    if (!isPlainObject(entry)) {
      problems.push(problem(where, 'not an object', 'write { "use": "@creadev.org/qos", "as": "qos" }'))
      return
    }
    for (const key of Object.keys(entry)) {
      if (!ENTRY_KEYS.has(key)) {
        problems.push(problem(where, `unknown key "${key}"`, `allowed: ${[...ENTRY_KEYS].join(', ')}`))
      }
    }

    const use = typeof entry.use === 'string' ? entry.use.trim() : ''
    const as = typeof entry.as === 'string' ? entry.as.trim() : ''

    if (!use) {
      problems.push(problem(where, 'no "use"', 'name the component, e.g. "@creadev.org/qos"'))
    }
    if (!as) {
      problems.push(
        problem(
          where,
          use ? `"${use}" has no "as"` : 'no "as"',
          'the family collides on get, getStatus, withRetry, withTimeout and CircuitBreaker; every component needs an explicit namespace, e.g. "as": "qos"',
        ),
      )
      return
    }

    if (!IDENTIFIER.test(as)) {
      problems.push(problem(where, `"as": "${as}" is not an identifier`, 'a namespace is imported as a name: letters, digits, _ and $, and not starting with a digit'))
    } else if (RESERVED.has(as)) {
      problems.push(problem(where, `"as": "${as}" is a reserved word`, 'pick a namespace that can be imported'))
    }

    if (byAs.has(as)) {
      problems.push(problem(where, `"as": "${as}" is already bound to ${byAs.get(as).use}`, 'one namespace per component; rename one of them'))
    } else {
      byAs.set(as, { use, index: i })
    }

    if (entry.config !== undefined && !isPlainObject(entry.config)) {
      problems.push(problem(where, `"config" is ${Array.isArray(entry.config) ? 'a list' : typeof entry.config}`, 'config is an object; typed validation against the component is not wired yet (T050)'))
    }

    if (!use) return

    if (byUse.has(use)) {
      problems.push(problem(where, `"${use}" is bound twice (also components[${byUse.get(use)}])`, 'a component composes once; drop the duplicate'))
    } else {
      byUse.set(use, i)
    }

    const known = available[use]
    if (!known) {
      problems.push(
        problem(
          where,
          `"${use}" is not installed`,
          looksLikeRequest(use)
            ? 'only installed components resolve today; npm specs, git urls and packs are T047'
            : `install it (npm install ${use}) or add it under lib/`,
        ),
      )
      return
    }
    if (requireBuilt && !known.built) {
      problems.push(problem(where, `"${use}" has no dist/`, 'run npm run build:lib; a graph points at artifacts, not at sources'))
    }

    graph.push({
      as,
      use,
      version: known.version ?? null,
      dir: known.dir ?? null,
      config: entry.config ?? null,
      import: `import * as ${as} from '${use}'`,
    })
  })

  if (schema.bind !== undefined) checkBind(schema.bind, byAs, problems)

  return { ok: problems.length === 0, name, graph, problems }
}

// A bind pair names two members of two declared namespaces. The namespaces are
// checkable here; the members are not, until the artifacts are read (T050).
function checkBind(bind, byAs, problems) {
  if (!Array.isArray(bind)) {
    problems.push(problem('bind', `bind is ${typeof bind}`, 'bind is a list of one-pair objects, e.g. { "http.rateLimit": "guard.createWaf" }'))
    return
  }
  const declared = [...byAs.keys()].join(', ') || '(none)'
  bind.forEach((pair, i) => {
    const where = `bind[${i}]`
    if (!isPlainObject(pair) || Object.keys(pair).length !== 1) {
      problems.push(problem(where, 'not a one-pair object', 'write { "http.rateLimit": "guard.createWaf" }'))
      return
    }
    for (const side of Object.entries(pair).flat()) {
      const ns = String(side).split('.')[0]
      if (!byAs.has(ns)) {
        problems.push(problem(where, `"${side}" names namespace "${ns}", which the schema does not declare`, `declared: ${declared}`))
      }
    }
  })
}

/** One line per problem, in the shape the CLI prints. */
export function formatProblems(problems, label = 'appstruct resolve') {
  return problems.map((p) => `${label}: ${p.where}: ${p.problem}\n  fix: ${p.fix}`).join('\n')
}
