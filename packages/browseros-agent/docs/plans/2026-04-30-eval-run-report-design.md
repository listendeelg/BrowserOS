# Eval Run Report Design

## Goal

Generate a per-run HTML report for every eval suite run and CI eval, using the local run artifacts already produced by the eval pipeline.

## Context

The eval suite command writes a complete run directory with `summary.json` plus per-task `metadata.json`, `messages.jsonl`, `grades.json`, screenshots, and grader artifacts. CI currently runs the suite, publishes artifacts to R2, and separately generates a cumulative trend report. It does not produce a self-contained report that explains why a specific run passed or failed.

The existing `performance_grader` uses Claude Agent SDK to inspect artifact files, but this report must not depend on the grader layer being enabled. It can reuse the same style of artifact inspection and Claude Agent SDK invocation, but the report generator should be a separate reporting component.

## Design

Add a standalone run-report module under `apps/eval/src/reporting/run-report/`.

The report generator takes a local run directory as input and writes:

- `report.json`: structured run analysis for future UI or automation.
- `report.html`: self-contained human-readable report with summary, task table, diagnoses, evidence, next checks, grader criteria, final answers, recent trajectory snippets, and selected screenshots embedded as data URIs.

The suite command calls the report generator automatically after `runEval()` returns `outputDir` and before optional R2 publishing. This makes reports available for local suite runs and CI without downloading anything from R2.

## Components

- `artifact-loader.ts`: discovers task directories and reads run artifacts.
- `trajectory-digest.ts`: turns `messages.jsonl` into compact tool sequences, recent events, tool errors, and repeated-tool signals.
- `analysis-agent.ts`: invokes Claude Agent SDK independently from graders. It should analyze failed or ambiguous tasks and produce structured diagnoses.
- `html-renderer.ts`: renders safe, self-contained HTML.
- `generator.ts`: coordinates artifact loading, deterministic fallbacks, agent analysis, JSON output, and HTML output.
- CLI integration: add a `report --run <dir> [--out <file>]` command for manual use, and call the generator from `suite` automatically.

## Error Handling

Report generation is best-effort in automatic suite mode. If the analysis agent fails, times out, or credentials are missing, the generator writes a deterministic fallback report instead of failing the eval run.

Manual `report` command failures should return a normal CLI error for invalid input, such as a missing run directory.

## Publishing And CI

Because `report.html` and `report.json` are written into the run directory before publishing, existing R2 upload logic can upload them with other root-level run files. CI should also upload the run report as a GitHub Actions artifact.

## Testing

Tests should not call Claude. They should use injected fake analyzers and fixture run directories to verify artifact loading, trajectory digestion, HTML escaping, CLI parsing, suite wiring, and publisher inclusion of report files.
