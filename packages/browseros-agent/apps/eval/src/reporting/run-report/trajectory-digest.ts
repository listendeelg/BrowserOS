import {
  extractLastAssistantText,
  isTextDelta,
  isTextEnd,
  isTextStart,
  isToolInputAvailable,
  isToolInputError,
  isToolOutputAvailable,
  isToolOutputError,
  type Message,
} from '../../types'
import type { ToolCallDigest, ToolErrorDigest, TrajectoryDigest } from './types'

const RECENT_EVENT_LIMIT = 10

function compactJson(value: unknown, maxLength = 500): string {
  let text: string
  try {
    text = JSON.stringify(value)
  } catch {
    text = String(value)
  }
  return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text
}

function compactError(value: unknown): string {
  if (typeof value === 'string') return value
  if (value instanceof Error) return value.message
  return compactJson(value, 300)
}

function summarizeToolOutput(output: unknown): string {
  if (output && typeof output === 'object') {
    const record = output as Record<string, unknown>
    if (record.isError) return compactJson(record, 300)
    if (Array.isArray(record.content)) {
      return `content[${record.content.length}]`
    }
  }
  return compactJson(output, 300)
}

function detectRepeatedToolSignals(toolCalls: ToolCallDigest[]): string[] {
  const signals: string[] = []
  let currentKey = ''
  let currentCount = 0

  for (const call of toolCalls) {
    const key = `${call.toolName}:${compactJson(call.input, 200)}`
    if (key === currentKey) {
      currentCount++
      continue
    }
    if (currentCount >= 3) {
      signals.push(`Repeated ${currentCount}x: ${currentKey}`)
    }
    currentKey = key
    currentCount = 1
  }

  if (currentCount >= 3) {
    signals.push(`Repeated ${currentCount}x: ${currentKey}`)
  }

  return signals
}

/** Builds a compact, report-safe digest from the raw message stream. */
export function digestMessages(messages: Message[]): TrajectoryDigest {
  const toolCalls: ToolCallDigest[] = []
  const toolErrors: ToolErrorDigest[] = []
  const recentEvents: string[] = []
  let currentText = ''

  function pushRecent(event: string): void {
    recentEvents.push(event)
    while (recentEvents.length > RECENT_EVENT_LIMIT) recentEvents.shift()
  }

  for (const message of messages) {
    if (isToolInputAvailable(message)) {
      toolCalls.push({
        toolName: message.toolName,
        input: message.input,
      })
      pushRecent(`TOOL IN: ${message.toolName} ${compactJson(message.input)}`)
      continue
    }

    if (isToolOutputError(message) || isToolInputError(message)) {
      const error = compactError(
        (message as unknown as { errorText?: unknown; error?: unknown })
          .errorText ?? (message as unknown as { error?: unknown }).error,
      )
      toolErrors.push({ toolCallId: message.toolCallId, error })
      pushRecent(`TOOL ERROR: ${message.toolCallId} ${error}`)
      continue
    }

    if (isToolOutputAvailable(message)) {
      pushRecent(
        `TOOL OUT: ${message.toolCallId} ${summarizeToolOutput(message.output)}`,
      )
      continue
    }

    if (isTextStart(message)) {
      currentText = ''
      continue
    }

    if (isTextDelta(message)) {
      currentText += message.delta
      continue
    }

    if (isTextEnd(message) && currentText.trim()) {
      pushRecent(`TEXT: ${currentText.trim()}`)
      currentText = ''
    }
  }

  return {
    toolCalls,
    toolErrors,
    finalAssistantText: extractLastAssistantText(messages),
    recentEvents,
    repeatedToolSignals: detectRepeatedToolSignals(toolCalls),
  }
}
