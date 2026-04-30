import { query } from '@anthropic-ai/claude-agent-sdk'
import type {
  AnalyzeTaskInput,
  IssueType,
  RunReportAnalyzer,
  TaskDiagnosis,
} from './types'

const DEFAULT_MODEL = 'claude-opus-4-5-20251101'
const DEFAULT_MAX_TURNS = 40
const DEFAULT_MAX_BUDGET_USD = 25

const ISSUE_TYPES = new Set<IssueType>([
  'model',
  'tool',
  'app',
  'grader',
  'infra',
  'unknown',
])

const REPORT_ANALYSIS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['issueType', 'diagnosis', 'evidence', 'nextCheck'],
  properties: {
    issueType: {
      type: 'string',
      enum: ['model', 'tool', 'app', 'grader', 'infra', 'unknown'],
    },
    diagnosis: { type: 'string' },
    evidence: {
      type: 'array',
      items: { type: 'string' },
      minItems: 1,
      maxItems: 6,
    },
    nextCheck: { type: 'string' },
  },
}

export function buildReportAnalyzerEnv(
  env: Record<string, string | undefined> = process.env,
): Record<string, string> {
  const result: Record<string, string> = { CLAUDECODE: '' }
  for (const key of ['CLAUDE_CODE_OAUTH_TOKEN', 'HOME', 'PATH']) {
    const value = env[key]
    if (value) result[key] = value
  }
  return result
}

function buildPrompt(input: AnalyzeTaskInput): string {
  const graderResults = JSON.stringify(input.task.graderResults, null, 2)
  const criteria = JSON.stringify(input.criteria, null, 2)
  const trajectory = JSON.stringify(input.trajectory, null, 2)

  return `Analyze one failed BrowserOS eval task and produce a concise diagnosis.

## Task
ID: ${input.task.queryId}
Dataset: ${input.task.dataset}
Prompt: ${input.task.query}

## Final Answer
${input.task.finalAnswer || '[No final answer]'}

## Grader Results
${graderResults}

## Criteria
${criteria}

## Trajectory Digest
${trajectory}

## Files in cwd
- metadata.json
- messages.jsonl
- grades.json
- screenshots/
- grader-artifacts/

Use Read/Grep only when needed. Prefer concrete evidence from grader results and messages.jsonl. Classify issueType as:
- model: planning, reasoning, instruction-following, premature final answer
- tool: browser/tool execution failure or missing capability
- app: benchmark app UX/state issue
- grader: ambiguous or lossy grader output
- infra: timeout, server, startup, network, auth
- unknown: insufficient evidence

Return JSON matching the schema.`
}

function parseDiagnosis(output: unknown): TaskDiagnosis | null {
  if (!output || typeof output !== 'object') return null
  const record = output as Record<string, unknown>
  const issueType = record.issueType
  const diagnosis = record.diagnosis
  const evidence = record.evidence
  const nextCheck = record.nextCheck

  if (
    typeof issueType !== 'string' ||
    !ISSUE_TYPES.has(issueType as IssueType) ||
    typeof diagnosis !== 'string' ||
    !Array.isArray(evidence) ||
    typeof nextCheck !== 'string'
  ) {
    return null
  }

  return {
    issueType: issueType as IssueType,
    diagnosis,
    evidence: evidence.filter(
      (item): item is string => typeof item === 'string',
    ),
    nextCheck,
  }
}

type AgentResult = {
  type: 'result'
  subtype: string
  result: string
  total_cost_usd?: number
  num_turns?: number
  structured_output?: unknown
}

export class ClaudeRunReportAnalyzer implements RunReportAnalyzer {
  constructor(private readonly model = DEFAULT_MODEL) {}

  async analyzeTask(input: AnalyzeTaskInput): Promise<TaskDiagnosis> {
    if (!process.env.CLAUDE_CODE_OAUTH_TOKEN) {
      throw new Error('CLAUDE_CODE_OAUTH_TOKEN is not set')
    }

    let result: AgentResult | null = null
    for await (const message of query({
      prompt: buildPrompt(input),
      options: {
        model: this.model,
        cwd: input.task.taskDir,
        allowedTools: ['Read', 'Glob', 'Grep'],
        // Read-only tools are allowed without interactive prompts so the
        // scheduled eval job can generate reports unattended.
        permissionMode: 'bypassPermissions',
        maxTurns: DEFAULT_MAX_TURNS,
        maxBudgetUsd: DEFAULT_MAX_BUDGET_USD,
        outputFormat: {
          type: 'json_schema',
          schema: REPORT_ANALYSIS_SCHEMA,
        },
        env: buildReportAnalyzerEnv(),
      },
    })) {
      if (message.type === 'result') {
        result = message as AgentResult
      }
    }

    if (!result) throw new Error('Report analyzer returned no result')
    if (result.subtype !== 'success') {
      throw new Error(`Report analyzer failed: ${result.subtype}`)
    }

    const diagnosis = parseDiagnosis(result.structured_output)
    if (!diagnosis) {
      throw new Error(
        `Report analyzer returned invalid output: ${result.result}`,
      )
    }
    return diagnosis
  }
}
