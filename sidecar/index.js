// The boundary, exported whole: one protocol, two transports, two clients.
export { CODES, JSONRPC, MAX_FRAME, LineDecoder, createHandler, encode, failure, success } from './protocol.js'
export { serveStdio } from './stdio.js'
export { serveHttp } from './http.js'
export { httpClient, stdioClient } from './client.js'
