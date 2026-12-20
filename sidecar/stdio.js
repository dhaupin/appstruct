import { CODES, LineDecoder, createHandler, encode, failure } from './protocol.js'

/**
 * Serve JSON-RPC over a pair of streams.
 *
 * The streams are arguments rather than `process.stdin`/`process.stdout`: that
 * is what lets this same code serve a child's pipes and a test's PassThrough,
 * with no process in between.
 */
export function serveStdio({ input, output, handlers = {}, maxFrame, onError = () => {} }) {
  const handle = createHandler(handlers)
  const decoder = new LineDecoder({ maxFrame })

  let closed = false
  let settle
  const done = new Promise((resolve) => {
    settle = resolve
  })

  const write = (message) => {
    if (!closed && message) output.write(encode(message))
  }
  const finish = () => {
    if (closed) return
    closed = true
    settle()
  }

  // Serial, because one pipe carries one conversation and an out-of-order
  // answer is indistinguishable from a wrong one.
  let queue = Promise.resolve()
  const enqueue = (task) => {
    queue = queue.then(task).catch((error) => {
      onError(error)
      finish()
    })
  }

  input.on('data', (chunk) => {
    let lines
    try {
      lines = decoder.push(chunk.toString('utf8'))
    } catch (error) {
      write(failure(null, CODES.invalidRequest, error.message))
      finish()
      return
    }
    for (const line of lines) {
      enqueue(async () => {
        let message
        try {
          message = JSON.parse(line)
        } catch {
          write(failure(null, CODES.parse, 'invalid JSON'))
          return
        }
        write(await handle(message))
      })
    }
  })

  // Drain before closing: the answers to requests already read must reach the
  // pipe even though the host has stopped writing.
  input.on('end', () => {
    queue.then(finish)
  })
  input.on('error', (error) => {
    onError(error)
    finish()
  })

  return {
    done,
    close() {
      finish()
      if (typeof input.destroy === 'function') input.destroy()
    },
  }
}
