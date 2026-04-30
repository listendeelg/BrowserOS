import { readdir, readFile, stat } from 'node:fs/promises'
import { basename, extname, join, relative } from 'node:path'
import { type Message, MessageSchema } from '../../types'
import type {
  LoadedRunArtifacts,
  LoadedTaskArtifacts,
  ScreenshotArtifact,
} from './types'

async function readJson(
  filePath: string,
): Promise<Record<string, unknown> | null> {
  try {
    return JSON.parse(await readFile(filePath, 'utf-8')) as Record<
      string,
      unknown
    >
  } catch {
    return null
  }
}

async function hasMetadata(dir: string): Promise<boolean> {
  const metadata = await stat(join(dir, 'metadata.json')).catch(() => null)
  return !!metadata?.isFile()
}

async function findTaskDirs(runDir: string): Promise<string[]> {
  const entries = await readdir(runDir, { withFileTypes: true })
  const legacy: string[] = []
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name === 'tasks') continue
    const taskDir = join(runDir, entry.name)
    if (await hasMetadata(taskDir)) legacy.push(taskDir)
  }

  const tasksRoot = join(runDir, 'tasks')
  const canonicalEntries = await readdir(tasksRoot, {
    withFileTypes: true,
  }).catch(() => [])
  const canonical: string[] = []
  for (const entry of canonicalEntries) {
    if (!entry.isDirectory()) continue
    const taskDir = join(tasksRoot, entry.name)
    if (await hasMetadata(taskDir)) canonical.push(taskDir)
  }

  return (legacy.length > 0 ? legacy : canonical).sort()
}

async function loadMessages(taskDir: string): Promise<Message[]> {
  const content = await readFile(
    join(taskDir, 'messages.jsonl'),
    'utf-8',
  ).catch(() => '')
  const messages: Message[] = []
  for (const line of content.split('\n')) {
    if (!line.trim()) continue
    try {
      const parsed = MessageSchema.safeParse(JSON.parse(line))
      if (parsed.success) messages.push(parsed.data)
    } catch {
      // Ignore malformed JSONL lines in reports; raw artifacts remain available.
    }
  }
  return messages
}

function screenshotIndex(filename: string): number {
  const parsed = Number.parseInt(filename.replace(/\D+$/g, ''), 10)
  return Number.isFinite(parsed) ? parsed : 0
}

async function loadScreenshots(taskDir: string): Promise<ScreenshotArtifact[]> {
  const screenshotDir = join(taskDir, 'screenshots')
  const entries = await readdir(screenshotDir, { withFileTypes: true }).catch(
    () => [],
  )
  return entries
    .filter((entry) => entry.isFile() && extname(entry.name) === '.png')
    .map((entry) => ({
      filename: entry.name,
      path: join(screenshotDir, entry.name),
      index: screenshotIndex(entry.name),
    }))
    .sort((a, b) => a.index - b.index || a.filename.localeCompare(b.filename))
}

async function collectGraderArtifactFiles(taskDir: string): Promise<string[]> {
  const root = join(taskDir, 'grader-artifacts')
  const files: string[] = []

  async function walk(dir: string): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(full)
      } else if (entry.isFile()) {
        files.push(relative(taskDir, full))
      }
    }
  }

  await walk(root)
  return files.sort()
}

function stringField(
  record: Record<string, unknown>,
  key: string,
  fallback = '',
): string {
  const value = record[key]
  return typeof value === 'string' ? value : fallback
}

function numberField(
  record: Record<string, unknown>,
  key: string,
  fallback = 0,
): number {
  const value = record[key]
  return typeof value === 'number' ? value : fallback
}

function statusFromMetadata(metadata: Record<string, unknown>): string {
  const reason = stringField(metadata, 'termination_reason', 'unknown')
  return reason === 'completed' ? 'completed' : reason
}

async function loadTaskArtifacts(
  taskDir: string,
): Promise<LoadedTaskArtifacts | null> {
  const metadata = await readJson(join(taskDir, 'metadata.json'))
  if (!metadata) return null

  const taskId = basename(taskDir)
  const queryId = stringField(metadata, 'query_id', taskId)
  const graderResults =
    metadata.grader_results && typeof metadata.grader_results === 'object'
      ? (metadata.grader_results as Record<string, unknown>)
      : {}

  return {
    taskId,
    taskDir,
    queryId,
    query: stringField(metadata, 'query'),
    dataset: stringField(metadata, 'dataset'),
    status: statusFromMetadata(metadata),
    durationMs: numberField(metadata, 'total_duration_ms'),
    screenshotCount:
      numberField(metadata, 'screenshot_count') ||
      numberField(metadata, 'total_steps'),
    finalAnswer:
      typeof metadata.final_answer === 'string' ? metadata.final_answer : null,
    metadata,
    graderResults,
    messages: await loadMessages(taskDir),
    screenshots: await loadScreenshots(taskDir),
    graderArtifactFiles: await collectGraderArtifactFiles(taskDir),
  }
}

/** Loads the local artifacts needed to build a per-run report. */
export async function loadRunArtifacts(
  runDir: string,
): Promise<LoadedRunArtifacts> {
  const runStat = await stat(runDir).catch(() => null)
  if (!runStat?.isDirectory()) {
    throw new Error(`Not a run directory: ${runDir}`)
  }

  const taskDirs = await findTaskDirs(runDir)
  if (taskDirs.length === 0) {
    throw new Error(`No task metadata found under ${runDir}`)
  }

  const tasks: LoadedTaskArtifacts[] = []
  for (const taskDir of taskDirs) {
    const task = await loadTaskArtifacts(taskDir)
    if (task) tasks.push(task)
  }

  return {
    runDir,
    summary: await readJson(join(runDir, 'summary.json')),
    tasks,
  }
}
