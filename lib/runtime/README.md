# @creadev.org/runtime

> The init/think/act/state loop.

[Creadev](https://creadev.org) · [appstruct](https://appstruct.creadev.org) · [docs](https://docs.creadev.org/appstruct/runtime/) · [npm](https://www.npmjs.com/package/@creadev.org/runtime) · [appstruct npm](https://www.npmjs.com/package/appstruct) · [source](https://github.com/dhaupin/appstruct/tree/main/lib/runtime)

[![npm](https://img.shields.io/npm/v/@creadev.org/runtime)](https://www.npmjs.com/package/@creadev.org/runtime)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Creadev](https://img.shields.io/badge/Creadev-creadev.org-6f42c1)](https://creadev.org)

## Install

```bash
npm install @creadev.org/runtime
```

## Usage

```typescript
import { init, think, act, state, getStatus } from '@creadev.org/runtime';

await init();
const response = await think('What is 2+2?');
const result = await act('save', { key: 'value' });
const opsCount = state();
console.log(getStatus());
```

## API

| Function | Description |
|----------|-------------|
| `init(options?)` | Initialize runtime |
| `think(query)` | Process a query |
| `act(operation, data?)` | Execute operation |
| `state()` | Get operation count |
| `getStatus()` | Get runtime status |

## License

MIT
