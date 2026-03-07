import { describe, expect, it } from 'vitest'
import { runPrintStabilityRegression, type PrintRegressionRunner } from './regression'

class FakeRunner implements PrintRegressionRunner {
  connectCount = 0
  disconnectCount = 0
  printCount = 0
  private readonly failRounds = new Set<number>()

  setFailRounds(rounds: number[]): void {
    this.failRounds.clear()
    for (const round of rounds) {
      this.failRounds.add(round)
    }
  }

  async connect(_deviceId: string): Promise<void> {
    this.connectCount += 1
  }

  async disconnect(): Promise<void> {
    this.disconnectCount += 1
  }

  async printTestPage(): Promise<void> {
    this.printCount += 1
    if (this.failRounds.has(this.printCount)) {
      throw new Error(`fail-round-${this.printCount}`)
    }
  }
}

describe('runPrintStabilityRegression', () => {
  it('completes all rounds when there are no failures', async () => {
    const runner = new FakeRunner()
    const report = await runPrintStabilityRegression(runner, {
      deviceId: 'device-1',
      rounds: 3,
    })

    expect(report.roundsRequested).toBe(3)
    expect(report.roundsCompleted).toBe(3)
    expect(report.successCount).toBe(3)
    expect(report.failCount).toBe(0)
    expect(report.rounds.map((item) => item.status)).toEqual(['success', 'success', 'success'])
    expect(runner.connectCount).toBe(1)
    expect(runner.disconnectCount).toBe(1)
  })

  it('stops on first error by default', async () => {
    const runner = new FakeRunner()
    runner.setFailRounds([2])

    const report = await runPrintStabilityRegression(runner, {
      deviceId: 'device-1',
      rounds: 5,
    })

    expect(report.roundsRequested).toBe(5)
    expect(report.roundsCompleted).toBe(2)
    expect(report.successCount).toBe(1)
    expect(report.failCount).toBe(1)
    expect(report.rounds[1]?.status).toBe('failed')
    expect(report.rounds[1]?.error?.code).toBe('ERR_BLE_WRITE_FAILED')
  })

  it('continues after errors when stopOnError is false', async () => {
    const runner = new FakeRunner()
    runner.setFailRounds([2, 4])

    const report = await runPrintStabilityRegression(runner, {
      deviceId: 'device-1',
      rounds: 4,
      stopOnError: false,
    })

    expect(report.roundsCompleted).toBe(4)
    expect(report.successCount).toBe(2)
    expect(report.failCount).toBe(2)
    expect(report.rounds.map((item) => item.status)).toEqual(['success', 'failed', 'success', 'failed'])
    expect(runner.disconnectCount).toBe(1)
  })
})

