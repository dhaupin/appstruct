/**
 * The guide: what one assistant is, in plain files.
 *
 * `bridgestruct` is the wire, `pipestruct` is the gate, `vant` is the org. None
 * of them says who the assistant is, so every adopter invents a persona prompt
 * inside a call site and nothing can be reviewed. A guide is that prompt as
 * data: four short files a person writes and a program validates.
 *
 * The four parts are the four questions a run needs answered:
 *
 * | file | the question |
 * | --- | --- |
 * | `persona.md` | who is speaking |
 * | `scope.md` | what it may touch |
 * | `style.md` | how it talks |
 * | `rules.md` | what it always does, and never does |
 *
 * The guide is given to the model as text. It is not a security boundary: the
 * enforceable half of scope is a `Policy` over the toolbelt, and a scope line
 * that says "may not write files" does not stop a write tool. What the guide
 * does do is make the instruction one reviewable artifact instead of a string
 * built per call site.
 */

export const GUIDE_FILES = {
  persona: 'persona.md',
  scope: 'scope.md',
  style: 'style.md',
  rules: 'rules.md',
} as const

export type GuidePart = keyof typeof GUIDE_FILES

/** A guide that cannot be used. Named so a caller can tell it from a tool error. */
export class GuideError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'GuideError'
  }
}

export interface GuideInput {
  /** The assistant's name, as a model and a person would both recognise it. */
  name: string
  persona: string
  scope: string
  style: string
  /** One rule per line. A leading `- ` or `* ` is stripped. */
  rules: string
}

export interface Guide {
  name: string
  persona: string
  scope: string
  style: string
  rules: string[]
  /**
   * Tool names the scope named outright, from `allow: <name>` lines. Empty means
   * "every tool the belt declares", which is the honest default: a guide that
   * does not enumerate tools has not narrowed anything.
   */
  allows: string[]
}

const bullets = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^[-*]\s+/.test(line))
    .map((line) => line.replace(/^[-*]\s+/, '').trim())
    .filter(Boolean)

/** `allow: memory.set` and `allow: memory.*` in a scope file narrow the belt. */
const ALLOW_RE = /^allow:\s*(\S+)$/i

export function parseGuide(input: GuideInput): Guide {
  const name = String(input.name ?? '').trim()
  const persona = String(input.persona ?? '').trim()
  const scope = String(input.scope ?? '').trim()
  const style = String(input.style ?? '').trim()
  const rules = bullets(String(input.rules ?? ''))
  const allows = bullets(scope)
    .map((line) => line.match(ALLOW_RE)?.[1])
    .filter((value): value is string => Boolean(value))

  const guide: Guide = { name, persona, scope, style, rules, allows }
  const problems = validateGuide(guide)
  if (problems.length) throw new GuideError(`guide is not usable: ${problems.join('; ')}`)
  return guide
}

/**
 * Load a guide from a directory's worth of file text.
 *
 * The caller reads the files, because a library that opens paths is a library
 * that cannot run in a sandbox that has none. `files` is keyed by `GUIDE_FILES`
 * name, so a missing part is named in the refusal rather than read as empty.
 */
export function loadGuide(name: string, files: Partial<Record<GuidePart, string>>): Guide {
  const missing = (Object.keys(GUIDE_FILES) as GuidePart[]).filter((part) => {
    const text = files[part]
    return typeof text !== 'string' || text.trim() === ''
  })
  if (missing.length) {
    const named = missing.map((part) => GUIDE_FILES[part]).join(', ')
    throw new GuideError(`guide "${name || '(unnamed)'}" is missing ${named}`)
  }
  return parseGuide({
    name,
    persona: files.persona as string,
    scope: files.scope as string,
    style: files.style as string,
    rules: files.rules as string,
  })
}

/** What is wrong with a guide, as sentences. Empty means usable. */
export function validateGuide(guide: Guide): string[] {
  const problems: string[] = []
  if (!guide.name.trim()) problems.push('a guide needs a name')
  if (!guide.persona.trim()) problems.push('persona is empty, so nothing says who is speaking')
  if (!guide.scope.trim()) problems.push('scope is empty, so nothing says what it may touch')
  if (!guide.style.trim()) problems.push('style is empty, so nothing says how it talks')
  if (!guide.rules.length) problems.push('rules is empty, so nothing says what it always does')
  for (const rule of guide.rules) {
    if (/[\r\n]/.test(rule)) problems.push(`a rule is one line: ${JSON.stringify(rule)}`)
  }
  return problems
}

/**
 * The guide as the text a model is given.
 *
 * Headings rather than a wall of prose, because a model reads a labelled block
 * more reliably than four paragraphs it has to attribute on its own.
 */
export function renderGuide(guide: Guide): string {
  return [
    `# ${guide.name}`,
    '',
    '## Who you are',
    guide.persona,
    '',
    '## What you may touch',
    guide.scope,
    '',
    '## How you talk',
    guide.style,
    '',
    '## Standing rules',
    ...guide.rules.map((rule) => `- ${rule}`),
    '',
  ].join('\n')
}
