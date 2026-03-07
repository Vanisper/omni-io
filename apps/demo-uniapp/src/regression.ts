import { toOmniIoError, toUserFacingError, type OmniIoError, type UserFacingError } from '@omni-io/core'
import type { DemoPrintOptions } from './flow'

export interface PrintRegressionRunner {
  connect(deviceId: string): Promise<void>
  disconnect(): Promise<void>
  printTestPage(options?: DemoPrintOptions): Promise<void>
}

export interface PrintRegressionOptions {
  delayMs?: number
  deviceId: string
  printOptions?: DemoPrintOptions
  rounds?: number
  stopOnError?: boolean
}

export interface PrintRegressionRoundResult {
  durationMs: number
  error?: OmniIoError
  message?: UserFacingError
  round: number
  status: 'failed' | 'success'
}

export interface PrintRegressionReport {
  failCount: number
  roundsCompleted: number
  roundsRequested: number
  rounds: PrintRegressionRoundResult[]
  successCount: number
}

const DEFAULT_ROUNDS = 20

export async function runPrintStabilityRegression(
  runner: PrintRegressionRunner,
  options: PrintRegressionOptions,
): Promise<PrintRegressionReport> {
  const roundsRequested = normalizePositive(options.rounds, DEFAULT_ROUNDS)
  const delayMs = normalizeNonNegative(options.delayMs, 0)
  const stopOnError = options.stopOnError ?? true
  const report: PrintRegressionReport = {
    failCount: 0,
    rounds: [],
    roundsCompleted: 0,
    roundsRequested,
    successCount: 0,
  }

  await runner.connect(options.deviceId)

  try {
    for (let round = 1; round <= roundsRequested; round += 1) {
      const startedAt = Date.now()
      try {
        await runner.printTestPage(options.printOptions)
        const result: PrintRegressionRoundResult = {
          durationMs: Date.now() - startedAt,
          round,
          status: 'success',
        }
        report.rounds.push(result)
        report.successCount += 1
      } catch (error) {
        const normalized = toOmniIoError(error, 'ERR_BLE_WRITE_FAILED', 'Regression print failed')
        const result: PrintRegressionRoundResult = {
          durationMs: Date.now() - startedAt,
          error: normalized,
          message: toUserFacingError(normalized),
          round,
          status: 'failed',
        }
        report.rounds.push(result)
        report.failCount += 1
        if (stopOnError) {
          break
        }
      }

      if (delayMs > 0) {
        await sleep(delayMs)
      }
    }
  } finally {
    await runner.disconnect()
    report.roundsCompleted = report.rounds.length
  }

  return report
}

function normalizePositive(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number') return fallback
  if (!Number.isFinite(value) || value < 1) return fallback
  return Math.floor(value)
}

function normalizeNonNegative(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number') return fallback
  if (!Number.isFinite(value) || value < 0) return fallback
  return Math.floor(value)
}

function sleep(ms: number): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, ms))
}

