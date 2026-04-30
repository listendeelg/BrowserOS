import { describe, expect, it } from 'bun:test'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildReportAnalyzerEnv } from '../../src/reporting/run-report/analysis-agent'
import { loadRunArtifacts } from '../../src/reporting/run-report/artifact-loader'
import { generateRunReport } from '../../src/reporting/run-report/generator'
import { digestMessages } from '../../src/reporting/run-report/trajectory-digest'
import type { RunReportAnalyzer } from '../../src/reporting/run-report/types'

async function writeReportFixture(): Promise<string> {
  const runDir = await mkdtemp(join(tmpdir(), 'eval-run-report-'))
  const taskDir = join(runDir, 'agisdk-networkin-10')
  await mkdir(join(taskDir, 'screenshots'), { recursive: true })
  await mkdir(join(taskDir, 'grader-artifacts/agisdk_state_diff'), {
    recursive: true,
  })
  await writeFile(
    join(runDir, 'summary.json'),
    JSON.stringify({
      total: 1,
      completed: 1,
      failed: 0,
      timeout: 0,
      passRate: 0,
      avgDurationMs: 1400,
    }),
  )
  await writeFile(
    join(taskDir, 'metadata.json'),
    JSON.stringify({
      query_id: 'agisdk-networkin-10',
      dataset: 'agisdk-real',
      query:
        'Generate a polite follow-up message for a previous unanswered chat, starting with "Following up on".',
      started_at: '2026-04-30T00:00:00.000Z',
      completed_at: '2026-04-30T00:00:01.400Z',
      total_duration_ms: 1400,
      total_steps: 1,
      screenshot_count: 1,
      termination_reason: 'completed',
      final_answer: '<script>alert("done")</script>',
      errors: [],
      warnings: [],
      agent_config: { type: 'single', model: 'kimi' },
      grader_results: {
        agisdk_state_diff: {
          score: 0,
          pass: false,
          reasoning: 'Some criteria failed',
          details: {
            per_criterion: [
              { passed: true, detail: 'starts with Following up on' },
              { passed: false, detail: 'message was not sent in app' },
            ],
          },
        },
      },
    }),
  )
  await writeFile(
    join(taskDir, 'messages.jsonl'),
    [
      JSON.stringify({
        type: 'user',
        timestamp: '2026-04-30T00:00:00.000Z',
        content: 'Do the task',
      }),
      JSON.stringify({
        type: 'tool-input-available',
        timestamp: '2026-04-30T00:00:00.100Z',
        toolCallId: 'call-1',
        toolName: 'memory_search',
        input: { keywords: ['chat'] },
      }),
      JSON.stringify({
        type: 'tool-output-error',
        timestamp: '2026-04-30T00:00:00.200Z',
        toolCallId: 'call-1',
        errorText: 'memory unavailable',
      }),
      JSON.stringify({
        type: 'text-start',
        timestamp: '2026-04-30T00:00:00.300Z',
        id: 'text-1',
      }),
      JSON.stringify({
        type: 'text-delta',
        timestamp: '2026-04-30T00:00:00.400Z',
        id: 'text-1',
        delta: 'Following up on my previous message.',
      }),
      JSON.stringify({
        type: 'text-end',
        timestamp: '2026-04-30T00:00:00.500Z',
        id: 'text-1',
      }),
    ].join('\n'),
  )
  await writeFile(join(taskDir, 'grades.json'), '{"ok":false}')
  await writeFile(join(taskDir, 'screenshots', '1.png'), 'png')
  await writeFile(
    join(taskDir, 'grader-artifacts/agisdk_state_diff/evaluator-output.json'),
    JSON.stringify({ reward: 0, pass: false }),
  )
  return runDir
}

describe('run report generation', () => {
  it('limits Claude analyzer environment to required variables', () => {
    expect(
      buildReportAnalyzerEnv({
        CLAUDE_CODE_OAUTH_TOKEN: 'token',
        HOME: '/home/test',
        PATH: '/bin',
        EVAL_R2_SECRET_ACCESS_KEY: 'secret',
      }),
    ).toEqual({
      CLAUDECODE: '',
      CLAUDE_CODE_OAUTH_TOKEN: 'token',
      HOME: '/home/test',
      PATH: '/bin',
    })
  })

  it('loads task artifacts from a local run directory', async () => {
    const runDir = await writeReportFixture()

    const artifacts = await loadRunArtifacts(runDir)

    expect(artifacts.summary).toMatchObject({ total: 1, passRate: 0 })
    expect(artifacts.tasks).toHaveLength(1)
    expect(artifacts.tasks[0]).toMatchObject({
      taskId: 'agisdk-networkin-10',
      queryId: 'agisdk-networkin-10',
      query: expect.stringContaining('follow-up message'),
    })
    expect(artifacts.tasks[0].messages).toHaveLength(6)
    expect(artifacts.tasks[0].screenshots[0].filename).toBe('1.png')
  })

  it('digests tool calls, tool errors, assistant text, and recent events', async () => {
    const runDir = await writeReportFixture()
    const artifacts = await loadRunArtifacts(runDir)

    const digest = digestMessages(artifacts.tasks[0].messages)

    expect(digest.toolCalls).toEqual([
      {
        toolName: 'memory_search',
        input: { keywords: ['chat'] },
      },
    ])
    expect(digest.toolErrors).toEqual([
      {
        toolCallId: 'call-1',
        error: 'memory unavailable',
      },
    ])
    expect(digest.finalAssistantText).toBe(
      'Following up on my previous message.',
    )
    expect(digest.recentEvents.at(-1)).toContain('TEXT:')
  })

  it('writes report json and escaped self-contained html', async () => {
    const runDir = await writeReportFixture()
    const analyzer: RunReportAnalyzer = {
      analyzeTask: async () => ({
        issueType: 'model',
        diagnosis:
          'The model treated the prompt as a drafting task instead of using the browser app.',
        evidence: ['Only memory_search ran before final answer.'],
        nextCheck:
          'Route benchmark tasks to browser interaction even when they look like drafting.',
      }),
    }

    const result = await generateRunReport({
      runDir,
      analyzer,
      now: () => new Date('2026-04-30T01:00:00.000Z'),
    })

    const reportJson = JSON.parse(await readFile(result.jsonPath, 'utf-8'))
    const reportHtml = await readFile(result.htmlPath, 'utf-8')

    expect(reportJson).toMatchObject({
      schemaVersion: 1,
      generatedAt: '2026-04-30T01:00:00.000Z',
      tasks: [
        {
          queryId: 'agisdk-networkin-10',
          pass: false,
          diagnosis: { issueType: 'model' },
        },
      ],
    })
    expect(reportJson.tasks[0].finalScreenshotDataUri).toBeUndefined()
    expect(reportHtml).toContain('AGI SDK Criteria')
    expect(reportHtml).toContain('data:image/png;base64,cG5n')
    expect(reportHtml).toContain(
      '&lt;script&gt;alert(&quot;done&quot;)&lt;/script&gt;',
    )
    expect(reportHtml).not.toContain('<script>alert("done")</script>')
  })
})
