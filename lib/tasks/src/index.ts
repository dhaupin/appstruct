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
  LANE_PATH_RE,
  LANE_RE,
  LINK_RE,
  NONCE_RE,
  NONCE_LEN,
  SHORT_KEY_RE,
  SLOT_LEN,
  SLOT_MINUTES,
  formatHumanKey,
  formatKey,
  formatSlotKey,
  isAmbiguousLane,
  isKey,
  isLane,
  isLink,
  keyOrder,
  mintKeys,
  mintSlotKeys,
  parseIdConfig,
  parseKey,
  randomNonce,
  rootLane,
  scanKeys,
  slotFor,
  type IdConfig,
  type IdFamily,
  type NumbersPolicy,
  type TaskKey,
} from './key.js'

export {
  COLUMNS,
  DATE_RE,
  STATUSES,
  cellIsClean,
  formatLane,
  isError,
  isRealDate,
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
  claimTask,
  releaseTask,
  taskNumber,
  updateTask,
  type AddInput,
  type LogEntry,
  type Update,
} from './mutate.js'

export {
  RESERVED_FILE,
  formatReserved,
  nextSeq,
  parseReserved,
  releaseReservation,
  reserve,
  reservedKeys,
  type Reservation,
  type ReservationState,
} from './reserved.js'

export {
  renderIndex,
  validateIndex,
  validateReports,
  validateReservations,
  validateStore,
  type StoreReport,
  type ValidateOptions,
} from './validate.js'

export {
  migrateLegacy,
  migrationFiles,
  normaliseStatus,
  rebaseLinks,
  type MigratedLog,
  type Migration,
  type MigrationFilesOptions,
} from './migrate.js'

export { isArchived, parseReportsConfig, type ReportsConfig } from './reports.js'

export { readStore, type ReadStore, type ReadStoreOptions } from './read.js'

export { nextTasks, type NextOptions, type NextResult, type Waiting } from './next.js'
