/**
 * `@creadev.org/tasks` - the task store format, its validator, and the migration
 * off the single-file table.
 *
 * A store is a directory of lane files (`labs/tasks/<LANE>.md`) plus a dated log
 * (`labs/tasks/log/<date>.md`). Lane files are edited; the log is appended to.
 * That split is the whole design: one file per lane means two lanes never touch
 * one diff, and a dated log means two sessions never edit one line.
 */

export {
  ALPHABET,
  DEFAULT_EPOCH,
  KEY_RE,
  KEY_SCAN_RE,
  LANE_RE,
  NONCE_LEN,
  SHORT_KEY_RE,
  SLOT_LEN,
  SLOT_MINUTES,
  formatDiffKey,
  formatKey,
  isKey,
  isLane,
  keyOrder,
  mintDiffKeys,
  mintKeys,
  parseIdConfig,
  parseKey,
  randomNonce,
  scanKeys,
  slotFor,
  type IdFamily,
  type TaskKey,
} from './key.js'

export {
  COLUMNS,
  DATE_RE,
  LINK_RE,
  STATUSES,
  formatLane,
  laneFileHeader,
  parseLane,
  parseStore,
  type LaneInput,
  type ParsedLane,
  type Problem,
  type Task,
  type TaskStatus,
} from './store.js'

export {
  addTask,
  appendLog,
  taskNumber,
  updateTask,
  type AddInput,
  type LogEntry,
  type Update,
} from './mutate.js'

export {
  renderIndex,
  validateIndex,
  validateReports,
  validateStore,
  type StoreReport,
} from './validate.js'

export {
  migrateLegacy,
  migrationFiles,
  normaliseStatus,
  type MigratedLog,
  type Migration,
} from './migrate.js'

export { readStore, type ReadStoreOptions } from './read.js'
