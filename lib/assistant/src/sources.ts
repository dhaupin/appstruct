/**
 * The four events that wake a working assistant, as wakes.
 *
 * An inbox takes plain functions, which is the right seam and the wrong place to
 * make every adopter write the same four adapters. These are those adapters: a
 * schedule tick, an app event, a chat turn ending, a pull request update. Each
 * one turns the event a caller actually has into a `Wake`, with the id the dedupe
 * needs and the small payload a person needs to decide what to do about it.
 *
 * **The id is the identity.** `kind:id` is the inbox's whole dedupe rule, so the
 * id has to be stable across polls and unique per event:
 *
 * | event | id |
 * | --- | --- |
 * | schedule | the job name and the tick it fired at |
 * | app event | the event id the app sent |
 * | chat turn | `conversation#turn` |
 * | PR update | `repo#number:action` (or the delivery id, when one is given) |
 *
 * **The payload is small on purpose.** A wake carries what a person needs to
 * decide - the PR's title and url, the app and event names, the conversation and
 * turn - not the whole webhook body. A wake that carried the body would put a
 * provider's schema into the prompt, and a schema is a thing that changes without
 * telling the frame.
 */

import type { Wake } from './inbox.js'

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

const need = (value: unknown, what: string): string => {
  const out = text(value) || (typeof value === 'number' ? String(value) : '')
  if (!out) throw new Error(`a ${what} is required to build this wake`)
  return out
}

export interface ScheduleInput {
  /** The job name, stable across ticks. */
  job: string
  /** The tick it fired at, so two ticks of one job are two events. */
  at: string
  /** What the assistant is asked. Default: the job is due. */
  text?: string
  payload?: unknown
}

/** A schedule tick. `at` is part of the id, so a job that fires hourly wakes hourly. */
export function scheduleWake(input: ScheduleInput): Wake {
  const job = need(input?.job, 'schedule job')
  const at = need(input?.at, 'schedule tick')
  return {
    kind: 'schedule',
    id: `${job}@${at}`,
    at,
    thread: `schedule:${job}`,
    text: text(input.text) || `the ${job} schedule is due`,
    payload: input.payload ?? { job, at },
  }
}

export interface AppEventInput {
  /** The app's name, so two apps can report the same event name. */
  app: string
  /** The event's own id, from the app. */
  id: string
  /** The event's name: `build.failed`, `order.paid`. */
  event?: string
  at?: string
  text?: string
  payload?: unknown
}

/** An app event. The id is the app's, because only the app knows what is new. */
export function appWake(input: AppEventInput): Wake {
  const app = need(input?.app, 'app name')
  const id = need(input?.id, 'app event id')
  const event = text(input.event)
  return {
    kind: 'app',
    id: `${app}:${id}`,
    at: input.at,
    thread: `app:${app}`,
    text: text(input.text) || `${app} reported ${event || id}`,
    payload: input.payload ?? { app, id, ...(event ? { event } : {}) },
  }
}

export interface ChatTurnInput {
  conversation: string
  /** The turn number or id the provider gave it. */
  turn: string | number
  endedAt?: string
  /** The last thing said, for a person reading the wake. */
  last?: string
  text?: string
  payload?: unknown
}

/** A chat turn that ended. `conversation#turn` is the id, so one turn wakes once. */
export function chatTurnWake(input: ChatTurnInput): Wake {
  const conversation = need(input?.conversation, 'conversation id')
  const turn = need(input?.turn, 'turn id')
  const last = text(input.last)
  return {
    kind: 'chat',
    id: `${conversation}#${turn}`,
    at: input.endedAt,
    thread: conversation,
    text: text(input.text) || (last ? `turn ${turn} ended: ${last}` : `turn ${turn} of ${conversation} ended`),
    payload: input.payload ?? { conversation, turn: typeof input.turn === 'number' ? input.turn : turn, ...(last ? { last } : {}) },
  }
}

export interface PrUpdateInput {
  /** `owner/repo`. */
  repo: string
  number: number | string
  /** `opened`, `synchronize`, `review_requested`, `merged`, `closed`. */
  action?: string
  /** The provider's delivery id, when it has one. Preferred over the action. */
  delivery?: string
  at?: string
  title?: string
  url?: string
  text?: string
  payload?: unknown
}

/**
 * A pull request update.
 *
 * Two events on one PR are two wakes, and a redelivery of the same event is one:
 * the id is the delivery id when the provider sends one, and `repo#number:action`
 * otherwise. That is the best a webhook queue can do without a delivery id, and
 * saying so here is cheaper than discovering it as a double run.
 */
export function prUpdateWake(input: PrUpdateInput): Wake {
  const repo = need(input?.repo, 'repository')
  const number = need(input?.number, 'pull request number')
  const action = text(input.action) || 'updated'
  const delivery = text(input.delivery)
  const title = text(input.title)
  return {
    kind: 'pr',
    id: delivery ? `${repo}#${number}:${delivery}` : `${repo}#${number}:${action}`,
    at: input.at,
    thread: `pr:${repo}#${number}`,
    text: text(input.text) || `PR ${repo}#${number} ${action}${title ? `: ${title}` : ''}`,
    payload: input.payload ?? {
      repo,
      number: typeof input.number === 'number' ? input.number : number,
      action,
      ...(title ? { title } : {}),
      ...(text(input.url) ? { url: text(input.url) } : {}),
    },
  }
}
