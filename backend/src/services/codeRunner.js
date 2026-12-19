import { z } from 'zod'
import { HttpError } from '../middleware/errors.js'

const runnerResponseSchema = z.object({
  results: z.array(z.object({ passed: z.boolean() })).min(1).max(30),
})

export function codeRunnerConfigured() {
  return Boolean(process.env.CODE_RUNNER_URL && process.env.CODE_RUNNER_TOKEN)
}

export async function evaluateWithIsolatedRunner({ language, sourceCode, testCases }) {
  if (!codeRunnerConfigured()) return null
  let endpoint
  try {
    const url = new URL(process.env.CODE_RUNNER_URL)
    if (url.protocol !== 'https:' && !['127.0.0.1', 'localhost'].includes(url.hostname)) {
      throw new Error('Unsupported code runner endpoint.')
    }
    endpoint = url
  } catch {
    throw new HttpError(500, 'CODE_RUNNER_URL must be HTTPS or a local development endpoint.')
  }

  let response
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.CODE_RUNNER_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ language, sourceCode, testCases }),
      signal: AbortSignal.timeout(15000),
    })
  } catch (error) {
    throw new HttpError(502, error.name === 'TimeoutError'
      ? 'The isolated code runner timed out.'
      : 'The isolated code runner could not be reached.')
  }
  if (!response.ok) throw new HttpError(502, `The isolated code runner returned HTTP ${response.status}.`)
  let payload
  try {
    payload = await response.json()
  } catch {
    throw new HttpError(502, 'The isolated code runner returned invalid JSON.')
  }
  const parsed = runnerResponseSchema.safeParse(payload)
  if (!parsed.success || parsed.data.results.length !== testCases.length) {
    throw new HttpError(502, 'The isolated code runner returned an invalid test result.')
  }
  const passed = parsed.data.results.filter(result => result.passed).length
  return {
    score: Math.round(passed * 100 / testCases.length),
    result: { passed, total: testCases.length },
  }
}
