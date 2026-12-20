/**
 * @creadev.org/framework
 *
 * The whole family behind one import. Every package is re-exported under its
 * own namespace, because the flat form cannot exist: `get` is exported by
 * storage, config, cache and api, and `release` by lock and escrow.
 *
 *   import { framework } from '@creadev.org/framework';
 *   await framework.cache.createCache({ max: 100 });
 *
 * Nothing here has logic of its own - a component that needs behaviour belongs
 * in its own package, not in the umbrella.
 */

export * as api from '@creadev.org/api'
export * as auth from '@creadev.org/auth'
export * as cache from '@creadev.org/cache'
export * as config from '@creadev.org/config'
export * as encrypt from '@creadev.org/encrypt'
export * as escrow from '@creadev.org/escrow'
export * as event from '@creadev.org/event'
export * as lock from '@creadev.org/lock'
export * as network from '@creadev.org/network'
export * as qos from '@creadev.org/qos'
export * as runtime from '@creadev.org/runtime'
export * as sandbox from '@creadev.org/sandbox'
export * as security from '@creadev.org/security'
export * as server from '@creadev.org/server'
export * as storage from '@creadev.org/storage'
