import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { withScratch } from '../../scripts/with-scratch'

const script = resolve('scripts/wait-for-check.mjs')

it('reports completed, pending and invalid checks without starting a job', () => {
  withScratch((dir) => {
    const file = join(dir, 'result')
    const status = (seconds: string) =>
      spawnSync(process.execPath, [script, file, seconds], { timeout: 3000 }).status
    expect(status('0')).toBe(124)
    expect(status('-1')).toBe(2)
    for (const [value, code] of [
      ['0\n', 0],
      ['7', 7],
      ['', 2],
      ['256', 2],
      ['bad', 2],
    ] as const) {
      writeFileSync(file, value)
      expect(status('0')).toBe(code)
    }
  })
})

it('forwards the exit code when a running check publishes its result', () => {
  withScratch((dir) => {
    const result = spawnSync(
      'bash',
      [
        '-c',
        '(sleep 0.2; echo 17 > next && mv next result) & exec "$1" "$2" result 5',
        'test',
        process.execPath,
        script,
      ],
      { cwd: dir, timeout: 4000 },
    )
    expect(result.status).toBe(17)
  })
})
