import { spawn } from 'node:child_process'
import { JSONRPC, LineDecoder, encode } from './protocol.js'

/**
 * The host end of a stdio sidecar: it starts the process and speaks the same
 * protocol down the pipe.
 *
 * Spawning lives here and nowhere else - `sidecar/` is the one layer allowed to
 * start a process, which is what makes "who can spawn" answerable by looking at
 * one directory.
 */
export function stdioClient({ command, args = [], env, cwd, timeoutMs = 30_000 }) {
  const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'inherit'], env: env ?? process.env, cwd })
  const decoder = new LineDecoder()
  const pending = new Map()
  let nextId = 1
  let closed = false

  const settleAll = (error) => {
    for (const [id, entry] of pending) {
      pending.delete(id)
      clearTimeout(entry.timer)
      entry.reject(error)
    }
  }

  child.stdout.on('data', (chunk) => {
    for (const line of decoder.push(chunk.toString('utf8'))) {
      let message
      try {
        message = JSON.parse(line)
      } catch {
        continue
      }
      const entry = pending.get(message.id)
      if (!entry) continue
      pending.delete(message.id)
      clearTimeout(entry.timer)
      if (message.error) {
        entry.reject(Object.assign(new Error(message.error.message), { code: message.error.code, data: message.error.data }))
      } else {
        entry.resolve(message.result)
      }
    }
  })

  child.on('exit', (code, signal) => {
    closed = true
    settleAll(new Error(`sidecar exited (code ${code}, signal ${signal})`))
  })
  child.on('error', (error) => {
    closed = true
    settleAll(error)
  })

  // The child dies with the parent. A sidecar that outlives its host is a leak
  // holding a pipe, and on the HTTP transport a port.
  const killOnExit = () => {
    if (!closed) child.kill()
  }
  process.once('exit', killOnExit)

  return {
    pid: child.pid,
    request(method, params) {
      if (closed) return Promise.reject(new Error('sidecar is not running'))
      const id = nextId++
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id)
          reject(new Error(`no answer to ${method} within ${timeoutMs}ms`))
        }, timeoutMs)
        pending.set(id, { resolve, reject, timer })
        child.stdin.write(encode({ jsonrpc: JSONRPC, id, method, params }))
      })
    },
    async close() {
      if (closed) return
      process.removeListener('exit', killOnExit)
      child.stdin.end()
      child.kill()
      await new Promise((resolve) => child.once('exit', resolve))
    },
  }
}

/** The host end of an HTTP sidecar, for a process someone else started. */
export function httpClient({ url, token, timeoutMs = 30_000 }) {
  let nextId = 1

  return {
    url,
    async request(method, params) {
      const id = nextId++
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ jsonrpc: JSONRPC, id, method, params }),
        signal: AbortSignal.timeout(timeoutMs),
      })
      const body = await response.json().catch(() => null)
      if (!response.ok) {
        throw new Error(`sidecar answered ${response.status}${body?.error ? `: ${body.error.message}` : ''}`)
      }
      if (body?.error) {
        throw Object.assign(new Error(body.error.message), { code: body.error.code, data: body.error.data })
      }
      return body?.result ?? null
    },
  }
}
