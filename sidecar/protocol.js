/**
 * The sidecar speaks JSON-RPC 2.0 in a newline-delimited frame, on either
 * transport. This file is the protocol and nothing else: no stream, no socket,
 * no process. `handle` is pure, so the wire is tested without one.
 */

export const JSONRPC = '2.0'
export const MAX_FRAME = 1024 * 1024

export const CODES = Object.freeze({
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internal: -32603,
  // -32000..-32099 is the implementation-defined range.
  capability: -32001,
  busy: -32002,
  timeout: -32003,
})

const CAPABILITY = /^[a-z][a-z0-9]*(:[a-z0-9._-]+)*$/

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

export const encode = (message) => `${JSON.stringify(message)}\n`

export function failure(id, code, message, data) {
  const error = { code, message }
  if (data !== undefined) error.data = data
  return { jsonrpc: JSONRPC, id: id ?? null, error }
}

export function success(id, result) {
  return { jsonrpc: JSONRPC, id, result: result === undefined ? null : result }
}

/**
 * Build the message handler. `methods` maps a method name to a function of
 * (params, context), or to a descriptor that names the capabilities it needs:
 *
 *   createHandler({
 *     ping: () => 'pong',
 *     readFile: { capabilities: ['fs:read'], handler: ({ path }) => read(path) },
 *   }, { granted: ['fs:read'], limits: { maxConcurrent: 4, timeoutMs: 5_000 } })
 *
 * Registering a method is the allowlist: a name that is not here is -32601. A
 * capability the caller did not grant is -32001 and the handler never runs, so
 * the gate is before the work rather than inside it.
 *
 * A handler that throws becomes -32603 with its message and no stack: a sidecar
 * carries code we did not write, and a stack trace is a map of the host.
 */
export function createHandler(methods = {}, options = {}) {
  const table = new Map()
  for (const [name, spec] of Object.entries(methods)) {
    if (typeof spec === 'function') {
      table.set(name, { fn: spec, capabilities: [] })
      continue
    }
    if (!isObject(spec) || typeof spec.handler !== 'function') {
      throw new Error(`method "${name}" needs a function or { handler }`)
    }
    const capabilities = spec.capabilities ?? []
    if (!Array.isArray(capabilities)) throw new Error(`method "${name}" capabilities must be an array`)
    for (const capability of capabilities) {
      if (typeof capability !== 'string' || !CAPABILITY.test(capability)) {
        throw new Error(`method "${name}" has an invalid capability: ${String(capability)}`)
      }
    }
    table.set(name, { fn: spec.handler, capabilities })
  }

  const granted = new Set(options.granted ?? [])
  const maxConcurrent = options.limits?.maxConcurrent ?? Infinity
  const timeoutMs = options.limits?.timeoutMs ?? 0
  if (!(maxConcurrent === Infinity || (Number.isInteger(maxConcurrent) && maxConcurrent > 0))) {
    throw new Error('limits.maxConcurrent must be a positive integer')
  }
  if (!(Number.isInteger(timeoutMs) && timeoutMs >= 0)) {
    throw new Error('limits.timeoutMs must be a non-negative integer')
  }

  let inFlight = 0

  return async function handle(message) {
    if (!isObject(message) || message.jsonrpc !== JSONRPC) {
      return failure(null, CODES.invalidRequest, 'not a JSON-RPC 2.0 message')
    }

    const hasId = Object.hasOwn(message, 'id')
    const id = hasId ? message.id : null

    if (typeof message.method !== 'string' || !message.method) {
      return hasId ? failure(id, CODES.invalidRequest, 'no method') : null
    }
    if (message.params !== undefined && !isObject(message.params) && !Array.isArray(message.params)) {
      return hasId ? failure(id, CODES.invalidParams, 'params is an object or an array') : null
    }

    // A Map lookup, so a method called `__proto__` is a miss rather than a walk
    // into the prototype chain.
    const entry = table.get(message.method)
    if (!entry) {
      return hasId ? failure(id, CODES.methodNotFound, `no such method: ${message.method}`) : null
    }

    const missing = entry.capabilities.filter((capability) => !granted.has(capability))
    if (missing.length > 0) {
      return hasId
        ? failure(id, CODES.capability, `capability not granted: ${missing.join(', ')}`, {
            method: message.method,
            missing,
          })
        : null
    }

    if (inFlight >= maxConcurrent) {
      return hasId
        ? failure(id, CODES.busy, 'the sidecar is at its concurrency limit', { maxConcurrent })
        : null
    }

    // The signal frees a handler that cooperates. It cannot free one that does
    // not: a promise has no kill, only a courtesy.
    const controller = timeoutMs > 0 ? new AbortController() : null
    inFlight += 1
    try {
      const running = entry.fn(message.params ?? {}, {
        id,
        method: message.method,
        signal: controller?.signal,
      })
      const result = controller ? await withTimeout(running, timeoutMs, controller) : await running
      return hasId ? success(id, result) : null
    } catch (error) {
      if (!hasId) return null
      if (error instanceof Error && error.code === 'TIMEOUT') {
        return failure(id, CODES.timeout, error.message, { method: message.method, timeoutMs })
      }
      return failure(id, CODES.internal, error instanceof Error ? error.message : String(error))
    } finally {
      inFlight -= 1
    }
  }
}

function withTimeout(running, ms, controller) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      controller.abort()
      const error = new Error(`timed out after ${ms} ms`)
      error.code = 'TIMEOUT'
      reject(error)
    }, ms)
    Promise.resolve(running).then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

/** Newline-delimited framing with a ceiling: a peer that never sends a newline is a memory leak. */
export class LineDecoder {
  constructor({ maxFrame = MAX_FRAME } = {}) {
    this.buffer = ''
    this.maxFrame = maxFrame
  }

  push(chunk) {
    this.buffer += chunk
    const lines = []
    let at
    while ((at = this.buffer.indexOf('\n')) !== -1) {
      const line = this.buffer.slice(0, at).replace(/\r$/, '')
      this.buffer = this.buffer.slice(at + 1)
      if (!line.trim()) continue
      if (line.length > this.maxFrame) throw new Error(`frame exceeds ${this.maxFrame} bytes`)
      lines.push(line)
    }
    if (this.buffer.length > this.maxFrame) throw new Error(`frame exceeds ${this.maxFrame} bytes`)
    return lines
  }
}
