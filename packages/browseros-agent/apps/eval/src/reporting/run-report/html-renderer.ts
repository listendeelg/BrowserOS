import type { CriterionReport, RunReport, TaskReport } from './types'

function escHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`
}

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(0)}s`
}

function renderCriteria(criteria: CriterionReport[]): string {
  if (criteria.length === 0) {
    return '<p class="muted">No per-criterion details available.</p>'
  }

  return `<table>
    <thead><tr><th>#</th><th>Status</th><th>Detail</th></tr></thead>
    <tbody>
      ${criteria
        .map(
          (criterion) => `<tr>
        <td>${criterion.index}</td>
        <td class="${criterion.status === 'pass' ? 'pass' : 'fail'}">${criterion.status}${criterion.softened ? ' (softened)' : ''}</td>
        <td><code>${escHtml(criterion.detail)}</code></td>
      </tr>`,
        )
        .join('\n')}
    </tbody>
  </table>`
}

function renderFailure(task: TaskReport): string {
  const diagnosis = task.diagnosis
  return `<section class="failure" id="${escHtml(task.queryId)}">
    <h2>${escHtml(task.queryId)}</h2>
    <p class="prompt">${escHtml(task.query)}</p>
    <div class="badge fail">FAIL</div>

    <h3>Diagnosis</h3>
    <p class="muted">Issue type: <strong>${escHtml(diagnosis?.issueType || 'unknown')}</strong></p>
    <p>${escHtml(diagnosis?.diagnosis || 'No diagnosis available.')}</p>

    <h3>Evidence</h3>
    <ul>
      ${(diagnosis?.evidence.length
        ? diagnosis.evidence
        : ['Review grader result and recent trajectory.']
      )
        .map((item) => `<li>${escHtml(item)}</li>`)
        .join('\n')}
    </ul>

    <h3>Next Check</h3>
    <p>${escHtml(diagnosis?.nextCheck || 'Inspect the raw artifacts for this task.')}</p>

    ${
      task.finalScreenshotDataUri
        ? `<h3>Final Screenshot</h3><img class="screenshot" src="${task.finalScreenshotDataUri}" alt="Final screenshot for ${escHtml(task.queryId)}">`
        : ''
    }

    <h3>AGI SDK Criteria</h3>
    ${renderCriteria(task.criteria)}

    <h3>Final Answer</h3>
    <blockquote>${escHtml(task.finalAnswer || '[No final answer]')}</blockquote>

    <h3>Recent Trajectory Events</h3>
    <ul class="events">
      ${task.trajectory.recentEvents.map((event) => `<li><code>${escHtml(event)}</code></li>`).join('\n')}
    </ul>
  </section>`
}

/** Renders a self-contained HTML report. */
export function renderRunReportHtml(report: RunReport): string {
  const failures = report.tasks.filter((task) => !task.pass)
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Eval Run Report</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #1f2328; margin: 0; background: #f6f8fa; }
    main { max-width: 1180px; margin: 0 auto; padding: 32px 20px 56px; }
    h1 { margin: 0 0 4px; font-size: 30px; }
    h2 { margin: 0 0 10px; font-size: 22px; }
    h3 { margin: 22px 0 8px; font-size: 15px; }
    table { width: 100%; border-collapse: collapse; background: #fff; border: 1px solid #d0d7de; }
    th, td { padding: 8px 10px; border-bottom: 1px solid #d8dee4; text-align: left; vertical-align: top; }
    th { background: #f6f8fa; font-size: 12px; text-transform: uppercase; color: #57606a; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; white-space: pre-wrap; }
    blockquote { margin: 0; padding: 12px 14px; background: #f6f8fa; border-left: 4px solid #d0d7de; white-space: pre-wrap; }
    .muted { color: #57606a; }
    .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin: 22px 0; }
    .stat { background: #fff; border: 1px solid #d0d7de; border-radius: 8px; padding: 16px; }
    .stat-label { color: #57606a; font-size: 12px; }
    .stat-value { display: block; margin-top: 4px; font-size: 24px; font-weight: 700; }
    .pass { color: #1a7f37; }
    .fail { color: #cf222e; }
    .badge { display: inline-block; border-radius: 999px; padding: 3px 8px; font-weight: 700; font-size: 12px; background: #ffebe9; }
    .failure { background: #fff; border: 1px solid #d0d7de; border-radius: 8px; padding: 20px; margin-top: 18px; }
    .prompt { margin: 0 0 12px; font-size: 14px; color: #57606a; }
    .events { padding-left: 20px; }
    .screenshot { display: block; max-width: 100%; border: 1px solid #d0d7de; border-radius: 6px; }
  </style>
</head>
<body>
  <main>
    <h1>Eval Run Report</h1>
    <p class="muted">Generated ${escHtml(report.generatedAt)} from <code>${escHtml(report.runDir)}</code></p>

    <div class="stats">
      <div class="stat"><span class="stat-label">Total Tasks</span><span class="stat-value">${report.summary.total}</span></div>
      <div class="stat"><span class="stat-label">Passed</span><span class="stat-value pass">${report.summary.passed}</span></div>
      <div class="stat"><span class="stat-label">Failed</span><span class="stat-value fail">${report.summary.failed}</span></div>
      <div class="stat"><span class="stat-label">Pass Rate</span><span class="stat-value">${percent(report.summary.passRate)}</span></div>
      <div class="stat"><span class="stat-label">Avg Duration</span><span class="stat-value">${seconds(report.summary.avgDurationMs)}</span></div>
    </div>

    <h2>Task Summary</h2>
    <table>
      <thead><tr><th>Task</th><th>Status</th><th>Score</th><th>Duration</th><th>Steps</th><th>Prompt</th></tr></thead>
      <tbody>
        ${report.tasks
          .map(
            (task) => `<tr>
          <td>${task.pass ? escHtml(task.queryId) : `<a href="#${escHtml(task.queryId)}">${escHtml(task.queryId)}</a>`}</td>
          <td class="${task.pass ? 'pass' : 'fail'}">${task.pass ? 'PASS' : 'FAIL'}</td>
          <td>${task.score === null ? '-' : task.score.toFixed(2)}</td>
          <td>${seconds(task.durationMs)}</td>
          <td>${task.screenshotCount}</td>
          <td>${escHtml(task.query.slice(0, 220))}</td>
        </tr>`,
          )
          .join('\n')}
      </tbody>
    </table>

    <h2 style="margin-top: 28px;">Failures</h2>
    ${
      failures.length === 0
        ? '<p class="muted">No failed tasks in this run.</p>'
        : failures.map(renderFailure).join('\n')
    }
  </main>
</body>
</html>`
}
