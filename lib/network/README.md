# @creadev.org/network

> Network - HTTP, SSE, fetch

[![npm](https://img.shields.io/npm/v/@creadev.org/network)](https://www.npmjs.com/package/@creadev.org/network)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## Install

```bash
npm install @creadev.org/network
```

## Usage

```typescript
import { setAllowedDomains, fetchJson } from '@creadev.org/network';

setAllowedDomains(['api.example.com']);
const data = await fetchJson('https://api.example.com/users');
```

An empty allowlist allows every host, so set it before making requests. A
listed domain also matches its subdomains.

## API

| Member | Description |
|---|---|
| `setAllowedDomains(domains)`, `getAllowedDomains()`, `isDomainAllowed(url)` | The exact-match allowlist |
| `networkFetch(url, options?)` | The base request |
| `fetchJson`, `fetchText`, `fetchWithRetry`, `fetchJsonWithRetry` | Wrappers over it |
| `isOnline()`, `setOnline(bool)`, `checkOnline()` | Connectivity hint |
| `measureLatency`, `getLatency`, `getLatencyStats` | Latency sampling |
| `cacheGet`, `cacheSet`, `cacheClear`, `setCacheEnabled`, `isCacheEnabled` | Response cache |
| `getStatus()`, `getCircuitStatus()`, `clear()` | Circuit and counters |
| `sleep(ms)` | Delay |
| `network`, `online` | Objects grouping the above |

## License

MIT
