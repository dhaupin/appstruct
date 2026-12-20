import { timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { CODES, MAX_FRAME, createHandler, failure } from './protocol.js'

const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost'])

const authorised = (header, token) => {
  const match = /^Bearer (.+)$/.exec(header ?? '')
  if (!match) return false
  const given = Buffer.from(match[1])
  const want = Buffer.from(token)
  return given.length === want.length && timingSafeEqual(given, want)
}

const readBody = async (request, maxBody) => {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > maxBody) throw Object.assign(new Error(`body exceeds ${maxBody} bytes`), { tooLarge: true })
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/**
 * Serve the same protocol over HTTP, loopback only.
 *
 * This transport exists for a host that wants to observe or attach to a sidecar
 * it did not start - a different need from stdio, not a fallback. It is bound to
 * loopback because a public JSON-RPC listener that can run third-party code is
 * not a sidecar, it is a remote execution service.
 */
export async function serveHttp({ handlers = {}, host = '127.0.0.1', port = 0, token, maxBody = MAX_FRAME } = {}) {
  if (!LOOPBACK.has(host)) {
    throw new Error(`sidecar: refusing to listen on ${host} - the HTTP transport is loopback only`)
  }

  const handle = createHandler(handlers)

  const send = (response, status, payload) => {
    const body = JSON.stringify(payload)
    response.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) })
    response.end(body)
  }

  const server = createServer(async (request, response) => {
    if (request.method === 'GET' && request.url === '/health') return send(response, 200, { ok: true })
    if (request.method !== 'POST' || request.url !== '/') {
      return send(response, 404, failure(null, CODES.invalidRequest, 'POST / carries JSON-RPC; GET /health answers'))
    }
    if (token && !authorised(request.headers.authorization, token)) {
      return send(response, 401, failure(null, CODES.invalidRequest, 'unauthorised'))
    }

    let body
    try {
      body = await readBody(request, maxBody)
    } catch (error) {
      return send(response, error.tooLarge ? 413 : 400, failure(null, CODES.invalidRequest, error.message))
    }

    let message
    try {
      message = JSON.parse(body)
    } catch {
      return send(response, 400, failure(null, CODES.parse, 'invalid JSON'))
    }

    const answer = await handle(message)
    if (!answer) {
      response.writeHead(204)
      return response.end()
    }
    send(response, 200, answer)
  })

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => {
      server.off('error', reject)
      resolve()
    })
  })

  const address = server.address()
  const shown = host === '::1' ? '[::1]' : host
  return {
    host,
    port: address.port,
    url: `http://${shown}:${address.port}/`,
    close: () => new Promise((resolve) => server.close(resolve)),
  }
}
