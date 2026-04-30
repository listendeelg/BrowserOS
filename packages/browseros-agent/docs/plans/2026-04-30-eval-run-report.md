# Eval Run Report Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Generate a self-contained `report.html` and structured `report.json` for every eval suite run and CI eval.

**Architecture:** Add a standalone run-report module that reads local run artifacts, builds deterministic summaries, optionally asks Claude Agent SDK for failure diagnoses, and renders report files. Wire it into `suite` after `runEval()` and before optional publishing, without modifying grader internals.

**Tech Stack:** Bun, TypeScript, Claude Agent SDK, existing eval artifact formats, GitHub Actions artifacts.

---

### Task 1: CLI Argument Support

**Files:**
- Modify: `apps/eval/src/cli/args.ts`
- Modify: `apps/eval/src/cli/index.ts`
- Test: `apps/eval/tests/cli/args.test.ts`

**Step 1: Write the failing test**

Add a test that parses:

```ts
parseEvalCliArgs(['report', '--run', 'results/run-1'])
```

Expected output:

```ts
{ command: 'report', runDir: 'results/run-1' }
```

Add another test for:

```ts
parseEvalCliArgs(['report', '--run', 'results/run-1', '--out', 'report.html'])
```

Expected output includes `outPath: 'report.html'`.

**Step 2: Run test to verify it fails**

Run:

```bash
bun test apps/eval/tests/cli/args.test.ts
```

Expected: FAIL because `report` is currently parsed as legacy.

**Step 3: Implement minimal parser changes**

Add `ReportCliArgs`, include `report` in `COMMANDS`, parse `--run` and optional `--out`, and dispatch to a new command function.

**Step 4: Run test to verify it passes**

Run:

```bash
bun test apps/eval/tests/cli/args.test.ts
```

Expected: PASS.

### Task 2: Artifact Loader And Trajectory Digest

**Files:**
- Create: `apps/eval/src/reporting/run-report/types.ts`
- Create: `apps/eval/src/reporting/run-report/artifact-loader.ts`
- Create: `apps/eval/src/reporting/run-report/trajectory-digest.ts`
- Test: `apps/eval/tests/reporting/run-report.test.ts`

**Step 1: Write failing tests**

Create a temp run with `summary.json`, a task directory, `metadata.json`, `messages.jsonl`, `grades.json`, screenshots, and grader artifacts. Assert that the loader returns task metadata and that the digest extracts tool calls, tool errors, assistant text, and recent events.

**Step 2: Run test to verify it fails**

Run:

```bash
bun test apps/eval/tests/reporting/run-report.test.ts
```

Expected: FAIL because modules do not exist.

**Step 3: Implement loader and digest**

Support both legacy `runDir/<taskId>` and canonical `runDir/tasks/<taskId>` layouts. Parse valid JSONL lines and skip malformed optional files conservatively.

**Step 4: Run test to verify it passes**

Run:

```bash
bun test apps/eval/tests/reporting/run-report.test.ts
```

Expected: PASS.

### Task 3: Report Generation And HTML Rendering

**Files:**
- Create: `apps/eval/src/reporting/run-report/html-renderer.ts`
- Create: `apps/eval/src/reporting/run-report/analysis-agent.ts`
- Create: `apps/eval/src/reporting/run-report/generator.ts`
- Test: `apps/eval/tests/reporting/run-report.test.ts`

**Step 1: Write failing tests**

Inject a fake analyzer that returns a known diagnosis. Assert that `generateRunReport` writes `report.json` and `report.html`, embeds screenshot data URIs, escapes unsafe HTML, and includes grader criteria/final answer.

**Step 2: Run test to verify it fails**

Run:

```bash
bun test apps/eval/tests/reporting/run-report.test.ts
```

Expected: FAIL because generator does not exist.

**Step 3: Implement generator and renderer**

Use deterministic summaries for all tasks. Analyze failed tasks with the injected/default analyzer. If analysis fails, write fallback diagnoses and continue. Keep report output self-contained.

**Step 4: Run test to verify it passes**

Run:

```bash
bun test apps/eval/tests/reporting/run-report.test.ts
```

Expected: PASS.

### Task 4: Suite Wiring

**Files:**
- Create: `apps/eval/src/cli/commands/report.ts`
- Modify: `apps/eval/src/cli/commands/suite.ts`
- Modify: `apps/eval/src/cli/index.ts`
- Test: `apps/eval/tests/cli/suite-command.test.ts`

**Step 1: Write failing tests**

Extend `runSuiteCommand` dependency injection with `generateReport`. Assert it is called with the returned `outputDir`, and that it runs before `publishRun`.

**Step 2: Run test to verify it fails**

Run:

```bash
bun test apps/eval/tests/cli/suite-command.test.ts
```

Expected: FAIL because suite does not generate reports.

**Step 3: Implement suite/report command wiring**

Call the report generator after `runEval` returns. In automatic suite mode, catch and warn on report generation errors so eval and publish can continue.

**Step 4: Run test to verify it passes**

Run:

```bash
bun test apps/eval/tests/cli/suite-command.test.ts
```

Expected: PASS.

### Task 5: CI And Publishing

**Files:**
- Modify: `.github/workflows/eval-weekly.yml`
- Modify: `apps/eval/tests/publishing/r2-publisher.test.ts`
- Modify: `apps/eval/README.md`

**Step 1: Write failing publisher test**

Update the R2 fixture to include `report.html` and `report.json`. Assert both root files are uploaded with correct content types.

**Step 2: Run test to verify it fails if content type is missing**

Run:

```bash
bun test apps/eval/tests/publishing/r2-publisher.test.ts
```

Expected: FAIL if `.json` or `.html` handling is incomplete; otherwise test should pass after adding fixture assertions.

**Step 3: Update workflow and docs**

Upload the generated run report as a GitHub Actions artifact. Document the automatic suite report and manual report command.

**Step 4: Run focused tests**

Run:

```bash
bun test apps/eval/tests/publishing/r2-publisher.test.ts apps/eval/tests/cli/suite-command.test.ts apps/eval/tests/cli/args.test.ts apps/eval/tests/reporting/run-report.test.ts
```

Expected: PASS.

### Task 6: Final Verification

**Files:** All changed files.

**Step 1: Typecheck eval**

Run:

```bash
bun run --filter @browseros/eval typecheck
```

Expected: PASS.

**Step 2: Run eval tests**

Run:

```bash
bun run test:eval
```

Expected: PASS.

**Step 3: Review git diff**

Run:

```bash
git diff --stat
git diff -- apps/eval .github/workflows/eval-weekly.yml docs/plans
```

Expected: Only report-related changes.
