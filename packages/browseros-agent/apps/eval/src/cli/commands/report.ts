import { generateRunReport } from '../../reporting/run-report/generator'
import type { ReportCliArgs } from '../args'

export interface GenerateReportForRunOptions {
  runDir: string
  outPath?: string
}

/** Generates a self-contained per-run report from local eval artifacts. */
export async function generateReportForRun(
  options: GenerateReportForRunOptions,
): Promise<void> {
  const result = await generateRunReport({
    runDir: options.runDir,
    htmlPath: options.outPath,
  })
  console.log(`Report written to ${result.htmlPath}`)
}

export async function runReportCommand(args: ReportCliArgs): Promise<void> {
  await generateReportForRun({ runDir: args.runDir, outPath: args.outPath })
}
