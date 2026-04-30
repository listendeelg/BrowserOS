import type { Message } from '../../types'

export type IssueType =
  | 'model'
  | 'tool'
  | 'app'
  | 'grader'
  | 'infra'
  | 'unknown'

export interface ScreenshotArtifact {
  filename: string
  path: string
  index: number
}

export interface LoadedTaskArtifacts {
  taskId: string
  taskDir: string
  queryId: string
  query: string
  dataset: string
  status: string
  durationMs: number
  screenshotCount: number
  finalAnswer: string | null
  metadata: Record<string, unknown>
  graderResults: Record<string, unknown>
  messages: Message[]
  screenshots: ScreenshotArtifact[]
  graderArtifactFiles: string[]
}

export interface LoadedRunArtifacts {
  runDir: string
  summary: Record<string, unknown> | null
  tasks: LoadedTaskArtifacts[]
}

export interface ToolCallDigest {
  toolName: string
  input: unknown
}

export interface ToolErrorDigest {
  toolCallId: string
  error: string
}

export interface TrajectoryDigest {
  toolCalls: ToolCallDigest[]
  toolErrors: ToolErrorDigest[]
  finalAssistantText: string | null
  recentEvents: string[]
  repeatedToolSignals: string[]
}

export interface CriterionReport {
  index: number
  status: 'pass' | 'fail'
  detail: string
  softened?: boolean
}

export interface TaskDiagnosis {
  issueType: IssueType
  diagnosis: string
  evidence: string[]
  nextCheck: string
}

export interface AnalyzeTaskInput {
  task: LoadedTaskArtifacts
  trajectory: TrajectoryDigest
  criteria: CriterionReport[]
}

export interface RunReportAnalyzer {
  analyzeTask(input: AnalyzeTaskInput): Promise<TaskDiagnosis>
}

export interface TaskReport {
  queryId: string
  taskId: string
  query: string
  dataset: string
  status: string
  pass: boolean
  score: number | null
  durationMs: number
  screenshotCount: number
  finalAnswer: string | null
  graderResults: Record<string, unknown>
  criteria: CriterionReport[]
  trajectory: TrajectoryDigest
  diagnosis?: TaskDiagnosis
  finalScreenshotDataUri?: string
}

export interface RunReport {
  schemaVersion: 1
  generatedAt: string
  runDir: string
  summary: {
    total: number
    passed: number
    failed: number
    passRate: number
    avgDurationMs: number
  }
  tasks: TaskReport[]
}
