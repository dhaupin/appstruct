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
})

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
 * Build the message handler. `handlers` maps a method name to a function of
 * (params, context). A handler that throws becomes -32603 with its message and
 * no stack: a sidecar carries code we did not write, and a stack trace is a map
 * of the host.
 */
export function createHandler(handlers = {}) {
  const table = new Map(Object.entries(handlers))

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
    const fn = table.get(message.method)
    if (typeof fn !== 'function') {
      return hasId ? failure(id, CODES.methodNotFound, `no such method: ${message.method}`) : null
    }

    try {
      const result = await fn(message.params ?? {}, { id, method: message.method })
      return hasId ? success(id, result) : null
    } catch (error) {
      if (!hasId) return null
      return failure(id, CODES.internal, error instanceof Error ? error.message : String(error))
    }
  }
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
