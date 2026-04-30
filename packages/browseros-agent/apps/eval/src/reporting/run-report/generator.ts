import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { ClaudeRunReportAnalyzer } from './analysis-agent'
import { loadRunArtifacts } from './artifact-loader'
import { renderRunReportHtml } from './html-renderer'
import { digestMessages } from './trajectory-digest'
import type {
  CriterionReport,
  LoadedTaskArtifacts,
  RunReport,
  RunReportAnalyzer,
  TaskDiagnosis,
  TaskReport,
  TrajectoryDigest,
} from './types'

const PASS_FAIL_GRADER_ORDER = [
  'agisdk_state_diff',
  'infinity_state',
  'performance_grader',
]

export interface GenerateRunReportOptions {
  runDir: string
  htmlPath?: string
  jsonPath?: string
  analyzer?: RunReportAnalyzer
  now?: () => Date
}

export interface GenerateRunReportResult {
  htmlPath: string
  jsonPath: string
  report: RunReport
}

function numberField(
  record: Record<string, unknown>,
  key: string,
): number | null {
  const value = record[key]
  return typeof value === 'number' ? value : null
}

function primaryGraderResult(
  graderResults: Record<string, unknown>,
): Record<string, unknown> | null {
  for (const name of PASS_FAIL_GRADER_ORDER) {
    const result = graderResults[name]
    if (result && typeof result === 'object') {
      return result as Record<string, unknown>
    }
  }

  const first = Object.values(graderResults).find(
    (value) => value && typeof value === 'object',
  )
  return first ? (first as Record<string, unknown>) : null
}

function taskPass(task: LoadedTaskArtifacts): boolean {
  const primary = primaryGraderResult(task.graderResults)
  if (primary && typeof primary.pass === 'boolean') return primary.pass
  return task.status === 'completed'
}

function taskScore(task: LoadedTaskArtifacts): number | null {
  const primary = primaryGraderResult(task.graderResults)
  return primary ? numberField(primary, 'score') : null
}

function detailToString(detail: unknown): string {
  if (typeof detail === 'string') return detail
  try {
    return JSON.stringify(detail)
  } catch {
    return String(detail)
  }
}

function extractCriteria(task: LoadedTaskArtifacts): CriterionReport[] {
  const agisdk = task.graderResults.agisdk_state_diff
  if (!agisdk || typeof agisdk !== 'object') return []

  const details = (agisdk as Record<string, unknown>).details
  if (!details || typeof details !== 'object') return []

  const perCriterion = (details as Record<string, unknown>).per_criterion
  if (!Array.isArray(perCriterion)) return []

  return perCriterion.map((criterion, idx) => {
    const record =
      criterion && typeof criterion === 'object'
        ? (criterion as Record<string, unknown>)
        : {}
    const passed = record.passed === true
    return {
      index: idx + 1,
      status: passed ? 'pass' : 'fail',
      detail: detailToString(record.detail ?? criterion),
      ...(record.softened === true ? { softened: true } : {}),
    }
  })
}

function fallbackDiagnosis(
  task: LoadedTaskArtifacts,
  trajectory: TrajectoryDigest,
  error?: unknown,
): TaskDiagnosis {
  const primary = primaryGraderResult(task.graderResults)
  const reasoning =
    primary && typeof primary.reasoning === 'string'
      ? primary.reasoning
      : 'Primary grader did not provide a detailed reason.'
  const evidence = [reasoning]
  if (trajectory.toolErrors.length > 0) {
    evidence.push(`Tool errors: ${trajectory.toolErrors.length}`)
  }
  if (error) {
    evidence.push(
      `Analysis agent unavailable: ${error instanceof Error ? error.message : String(error)}`,
    )
  }

  return {
    issueType: 'unknown',
    diagnosis:
      'Automatic diagnosis was not available. Use the grader result, criteria, final answer, screenshots, and recent trajectory to debug this task.',
    evidence,
    nextCheck:
      'Open the raw task artifacts and inspect metadata.json, messages.jsonl, and grader-artifacts.',
  }
}

async function finalScreenshotDataUri(
  task: LoadedTaskArtifacts,
): Promise<string | undefined> {
  const screenshot = task.screenshots.at(-1)
  if (!screenshot) return undefined
  const data = await readFile(screenshot.path).catch(() => null)
  if (!data) return undefined
  return `data:image/png;base64,${data.toString('base64')}`
}

function reportSummary(
  tasks: TaskReport[],
  summary: Record<string, unknown> | null,
) {
  const total = tasks.length
  const passed = tasks.filter((task) => task.pass).length
  const failed = total - passed
  const avgDuration =
    typeof summary?.avgDurationMs === 'number'
      ? summary.avgDurationMs
      : total > 0
        ? tasks.reduce((sum, task) => sum + task.durationMs, 0) / total
        : 0

  return {
    total,
    passed,
    failed,
    passRate: total > 0 ? passed / total : 0,
    avgDurationMs: avgDuration,
  }
}

async function buildTaskReport(
  task: LoadedTaskArtifacts,
  analyzer: RunReportAnalyzer,
): Promise<TaskReport> {
  const trajectory = digestMessages(task.messages)
  const criteria = extractCriteria(task)
  const pass = taskPass(task)
  let diagnosis: TaskDiagnosis | undefined
  let screenshotDataUri: string | undefined

  if (!pass) {
    try {
      diagnosis = await analyzer.analyzeTask({ task, trajectory, criteria })
    } catch (error) {
      diagnosis = fallbackDiagnosis(task, trajectory, error)
    }
    screenshotDataUri = await finalScreenshotDataUri(task)
  }

  return {
    queryId: task.queryId,
    taskId: task.taskId,
    query: task.query,
    dataset: task.dataset,
    status: task.status,
    pass,
    score: taskScore(task),
    durationMs: task.durationMs,
    screenshotCount: task.screenshotCount,
    finalAnswer: task.finalAnswer,
    graderResults: task.graderResults,
    criteria,
    trajectory,
    ...(diagnosis ? { diagnosis } : {}),
    ...(screenshotDataUri ? { finalScreenshotDataUri: screenshotDataUri } : {}),
  }
}

function reportForJson(report: RunReport): RunReport {
  return {
    ...report,
    tasks: report.tasks.map(({ finalScreenshotDataUri: _drop, ...task }) => ({
      ...task,
    })),
  }
}

/** Generates report.json and report.html from a local eval run directory. */
export async function generateRunReport(
  options: GenerateRunReportOptions,
): Promise<GenerateRunReportResult> {
  const artifacts = await loadRunArtifacts(options.runDir)
  const analyzer = options.analyzer ?? new ClaudeRunReportAnalyzer()
  const tasks: TaskReport[] = []

  for (const task of artifacts.tasks) {
    tasks.push(await buildTaskReport(task, analyzer))
  }

  const report: RunReport = {
    schemaVersion: 1,
    generatedAt: (options.now ?? (() => new Date()))().toISOString(),
    runDir: options.runDir,
    summary: reportSummary(tasks, artifacts.summary),
    tasks,
  }

  const htmlPath = options.htmlPath ?? join(options.runDir, 'report.html')
  const jsonPath = options.jsonPath ?? join(options.runDir, 'report.json')

  await mkdir(dirname(htmlPath), { recursive: true })
  await mkdir(dirname(jsonPath), { recursive: true })
  await writeFile(jsonPath, JSON.stringify(reportForJson(report), null, 2))
  await writeFile(htmlPath, renderRunReportHtml(report))

  return { htmlPath, jsonPath, report }
}
