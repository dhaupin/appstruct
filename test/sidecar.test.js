import { PassThrough } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { CODES, LineDecoder, createHandler } from '../sidecar/protocol.js'
import { serveStdio } from '../sidecar/stdio.js'
import { serveHttp } from '../sidecar/http.js'
import { httpClient, stdioClient } from '../sidecar/client.js'

const handlers = {
  add: ({ a, b }) => a + b,
  echo: (params) => params,
  nothing: () => undefined,
  boom: () => {
    throw new Error('handler exploded')
  },
}

const handle = createHandler(handlers)
const ask = (message) => handle({ jsonrpc: '2.0', ...message })

describe('the protocol', () => {
  it('answers a request and stays silent for a notification', async () => {
    expect(await ask({ id: 1, method: 'add', params: { a: 2, b: 3 } })).toEqual({ jsonrpc: '2.0', id: 1, result: 5 })
    expect(await ask({ method: 'add', params: { a: 1, b: 1 } })).toBeNull()
  })

  it('turns an undefined result into null, which is what the wire can carry', async () => {
    expect((await ask({ id: 7, method: 'nothing' })).result).toBeNull()
  })

  it('refuses what is not a 2.0 message', async () => {
    const answer = await handle({ id: 1, method: 'add' })
    expect(answer.error.code).toBe(CODES.invalidRequest)
  })

  it('refuses an unknown method, a bad params shape and a prototype key', async () => {
    expect((await ask({ id: 1, method: 'absent' })).error.code).toBe(CODES.methodNotFound)
    expect((await ask({ id: 2, method: 'add', params: 'nope' })).error.code).toBe(CODES.invalidParams)
    expect((await ask({ id: 3, method: '__proto__' })).error.code).toBe(CODES.methodNotFound)
    expect((await ask({ id: 4, method: 'constructor' })).error.code).toBe(CODES.methodNotFound)
  })

  it('reports a throwing handler without a stack, which would map the host', async () => {
    const answer = await ask({ id: 9, method: 'boom' })
    expect(answer.error).toEqual({ code: CODES.internal, message: 'handler exploded' })
  })

  it('frames on newlines, tolerates a split frame and refuses an unbounded one', () => {
    const decoder = new LineDecoder({ maxFrame: 40 })

    expect(decoder.push('{"id":1}\n{"id":2}\n')).toEqual(['{"id":1}', '{"id":2}'])
    expect(decoder.push('{"id":3,"half"')).toEqual([])
    expect(decoder.push(':true}\r\n')).toEqual(['{"id":3,"half":true}'])
    expect(decoder.push('\n\n')).toEqual([])

    const huge = new LineDecoder({ maxFrame: 8 })
    expect(() => huge.push('x'.repeat(9))).toThrow(/exceeds 8 bytes/)
  })
})

describe('the stdio transport', () => {
  it('serves two requests split across chunks, in order, then drains', async () => {
    const input = new PassThrough()
    const output = new PassThrough()
    const server = serveStdio({ input, output, handlers })

    const answers = []
    output.on('data', (chunk) => {
      for (const line of chunk.toString().split('\n').filter(Boolean)) answers.push(JSON.parse(line))
    })

    input.write('{"jsonrpc":"2.0","id":1,"method":"add","params":{"a":2,"b":3}}\n{"jsonrpc":"2.0","id":2,"met')
    input.write('hod":"echo","params":{"x":1}}\n')
    input.end()

    await server.done
    expect(answers.map((a) => a.id)).toEqual([1, 2])
    expect(answers[0].result).toBe(5)
    expect(answers[1].result).toEqual({ x: 1 })
  })

  it('answers invalid JSON with a parse error and keeps the conversation open', async () => {
    const input = new PassThrough()
    const output = new PassThrough()
    const server = serveStdio({ input, output, handlers })

    const answers = []
    output.on('data', (chunk) => {
      for (const line of chunk.toString().split('\n').filter(Boolean)) answers.push(JSON.parse(line))
    })

    input.write('not json\n{"jsonrpc":"2.0","id":2,"method":"add","params":{"a":1,"b":1}}\n')
    input.end()
    await server.done

    expect(answers[0].error.code).toBe(CODES.parse)
    expect(answers[1].result).toBe(2)
  })

  it('works as a real child process, and dies when the host closes it', async () => {
    const url = new URL('../sidecar/stdio.js', import.meta.url).href
    const script = `
      import { serveStdio } from ${JSON.stringify(url)}
      serveStdio({
        input: process.stdin,
        output: process.stdout,
        handlers: { add: ({ a, b }) => a + b },
      })
    `
    const client = stdioClient({ command: process.execPath, args: ['--input-type=module', '-e', script], timeoutMs: 10_000 })

    try {
      expect(await client.request('add', { a: 40, b: 2 })).toBe(42)
      await expect(client.request('absent')).rejects.toMatchObject({ code: CODES.methodNotFound })
    } finally {
      const pid = client.pid
      await client.close()
      expect(() => process.kill(pid, 0)).toThrow()
    }
  }, 20_000)
})

describe('the HTTP transport', () => {
  it('refuses anything but loopback', async () => {
    await expect(serveHttp({ handlers, host: '0.0.0.0' })).rejects.toThrow(/loopback only/)
  })

  it('serves the same protocol, health, and a notification as 204', async () => {
    const server = await serveHttp({ handlers })
    try {
      const client = httpClient({ url: server.url })
      expect(await client.request('add', { a: 1, b: 2 })).toBe(3)
      expect(await client.request('echo', { nested: true })).toEqual({ nested: true })

      const health = await fetch(`${server.url}health`)
      expect(await health.json()).toEqual({ ok: true })

      const notification = await fetch(server.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', method: 'add', params: { a: 1, b: 1 } }),
      })
      expect(notification.status).toBe(204)
    } finally {
      await server.close()
    }
  })

  it('demands the token when one is set, and refuses a wrong one', async () => {
    const server = await serveHttp({ handlers, token: 'shared-secret' })
    try {
      expect(await httpClient({ url: server.url, token: 'shared-secret' }).request('add', { a: 2, b: 2 })).toBe(4)
      await expect(httpClient({ url: server.url, token: 'wrong' }).request('add', { a: 1, b: 1 })).rejects.toThrow(/401/)
      await expect(httpClient({ url: server.url }).request('add', { a: 1, b: 1 })).rejects.toThrow(/401/)
    } finally {
      await server.close()
    }
  })

  it('answers 404 elsewhere and 413 for a body over the ceiling', async () => {
    const server = await serveHttp({ handlers, maxBody: 32 })
    try {
      const elsewhere = await fetch(`${server.url}nope`)
      expect(elsewhere.status).toBe(404)

      const big = await fetch(server.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'echo', params: { pad: 'x'.repeat(64) } }),
      })
      expect(big.status).toBe(413)
    } finally {
      await server.close()
    }
  })
})

describe('trust tiers', () => {
  it('refuses a method whose capability was not granted, before running it', async () => {
    let ran = false
    const handle = createHandler(
      { readFile: { capabilities: ['fs:read'], handler: () => { ran = true; return 'bytes' } } },
      { granted: [] },
    )

    const reply = await handle({ jsonrpc: '2.0', id: 1, method: 'readFile' })
    expect(reply.error.code).toBe(CODES.capability)
    expect(reply.error.data).toEqual({ method: 'readFile', missing: ['fs:read'] })
    expect(ran).toBe(false)
  })

  it('runs it once every capability is granted', async () => {
    const handle = createHandler(
      { readFile: { capabilities: ['fs:read'], handler: () => 'bytes' } },
      { granted: ['fs:read'] },
    )

    expect((await handle({ jsonrpc: '2.0', id: 1, method: 'readFile' })).result).toBe('bytes')
  })

  it('reports every missing capability, not just the first', async () => {
    const handle = createHandler(
      { fetch: { capabilities: ['fs:read', 'net:get'], handler: () => 'x' } },
      { granted: ['fs:read'] },
    )

    expect((await handle({ jsonrpc: '2.0', id: 1, method: 'fetch' })).error.data.missing).toEqual(['net:get'])
  })

  it('does not require a grant for a method that declares none', async () => {
    const handle = createHandler({ ping: () => 'pong' }, { granted: [] })
    expect((await handle({ jsonrpc: '2.0', id: 1, method: 'ping' })).result).toBe('pong')
  })

  it('refuses a typo in a capability at construction, not at request time', () => {
    expect(() => createHandler({ m: { capabilities: ['FS:Read'], handler: () => {} } })).toThrow(/invalid capability/)
    expect(() => createHandler({ m: { capabilities: 'fs:read', handler: () => {} } })).toThrow(/must be an array/)
    expect(() => createHandler({ m: { handler: 'not a function' } })).toThrow(/needs a function/)
  })
})

describe('limits', () => {
  it('times out and tells the handler to stop', async () => {
    let aborted = false
    const handle = createHandler(
      {
        slow: (_params, context) =>
          new Promise((_resolve, reject) => {
            context.signal.addEventListener('abort', () => {
              aborted = true
              reject(new Error('aborted'))
            })
          }),
      },
      { limits: { timeoutMs: 20 } },
    )

    const reply = await handle({ jsonrpc: '2.0', id: 1, method: 'slow' })
    expect(reply.error.code).toBe(CODES.timeout)
    expect(reply.error.data).toEqual({ method: 'slow', timeoutMs: 20 })
    expect(aborted).toBe(true)
  })

  it('stops a slow handler taking every slot', async () => {
    let release
    const handle = createHandler(
      { hold: () => new Promise((resolve) => { release = resolve }) },
      { limits: { maxConcurrent: 1 } },
    )

    const first = handle({ jsonrpc: '2.0', id: 1, method: 'hold' })
    const second = await handle({ jsonrpc: '2.0', id: 2, method: 'hold' })
    expect(second.error.code).toBe(CODES.busy)
    expect(second.error.data).toEqual({ maxConcurrent: 1 })

    release('done')
    expect((await first).result).toBe('done')
  })

  it('gives the slot back when a handler throws', async () => {
    let calls = 0
    const handle = createHandler(
      { boom: () => { calls += 1; throw new Error('no') } },
      { limits: { maxConcurrent: 1 } },
    )

    expect((await handle({ jsonrpc: '2.0', id: 1, method: 'boom' })).error.code).toBe(CODES.internal)
    expect((await handle({ jsonrpc: '2.0', id: 2, method: 'boom' })).error.code).toBe(CODES.internal)
    expect(calls).toBe(2)
  })

  it('refuses a limit it cannot honour', () => {
    expect(() => createHandler({}, { limits: { maxConcurrent: 0 } })).toThrow(/positive integer/)
    expect(() => createHandler({}, { limits: { timeoutMs: -1 } })).toThrow(/non-negative integer/)
  })
})
