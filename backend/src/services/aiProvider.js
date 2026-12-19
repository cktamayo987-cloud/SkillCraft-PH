import { z } from 'zod'
import { HttpError } from '../middleware/errors.js'

const providerName = 'openai'
const fallbackModel = 'gpt-4o-mini'
const jsonInput = z.string().max(2000).refine(value => {
  try {
    JSON.parse(value)
    return true
  } catch {
    return false
  }
}, 'Input must be valid JSON.')

export function aiProviderStatus() {
  const configured = process.env.AI_PROVIDER === providerName && Boolean(process.env.AI_API_KEY)
  return {
    configured,
    provider: configured ? providerName : null,
    model: configured ? (process.env.AI_MODEL || fallbackModel) : null,
  }
}

export async function generateStructuredContent({ type, instructions, input }) {
  const status = aiProviderStatus()
  if (!status.configured) {
    throw new HttpError(503, 'AI generation is unavailable. Configure AI_PROVIDER=openai and AI_API_KEY on the backend.')
  }

  const baseUrl = process.env.AI_BASE_URL || 'https://api.openai.com/v1'
  let endpoint
  try {
    const parsed = new URL(baseUrl)
    if (parsed.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(parsed.hostname)) {
      throw new Error('Unsupported AI endpoint protocol.')
    }
    endpoint = new URL(`${parsed.toString().replace(/\/+$/, '')}/chat/completions`)
  } catch {
    throw new HttpError(500, 'AI_BASE_URL must be a valid HTTPS URL or local development endpoint.')
  }

  let response
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.AI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: status.model,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: `${instructions}\nReturn only a JSON object. The generation type is ${type}.` },
          { role: 'user', content: JSON.stringify(input) },
        ],
      }),
      signal: AbortSignal.timeout(20000),
    })
  } catch (error) {
    throw new HttpError(502, error.name === 'TimeoutError'
      ? 'The configured AI provider timed out.'
      : 'The configured AI provider could not be reached.')
  }

  if (!response.ok) {
    throw new HttpError(502, `The configured AI provider returned HTTP ${response.status}.`)
  }
  const payload = await response.json()
  const content = payload.choices?.[0]?.message?.content
  if (typeof content !== 'string') throw new HttpError(502, 'The AI provider returned an unsupported response.')
  let output
  try {
    output = JSON.parse(content)
  } catch {
    throw new HttpError(502, 'The AI provider did not return valid structured JSON.')
  }
  return {
    output,
    provider: providerName,
    model: status.model,
  }
}

export const generatedQuizSchema = z.object({
  title: z.string().trim().min(3).max(160),
  questions: z.array(z.object({
    text: z.string().trim().min(8).max(1000),
    choices: z.array(z.string().trim().min(1).max(300)).min(2).max(6),
    correctIndex: z.number().int().min(0).max(5),
    explanation: z.string().trim().max(1000).default(''),
  }).superRefine((question, context) => {
    if (question.correctIndex >= question.choices.length) {
      context.addIssue({ code: 'custom', path: ['correctIndex'], message: 'Invalid generated answer index.' })
    }
  })).min(1).max(30),
})

export const generatedChallengeSchema = z.object({
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().min(10).max(2000),
  instructions: z.string().trim().min(10).max(10000),
  difficulty: z.enum(['beginner', 'intermediate', 'advanced']),
  language: z.enum(['javascript', 'python']),
  testCases: z.array(z.object({
    input: jsonInput,
    expectedOutput: z.string().max(2000),
  })).min(1).max(20),
})

export const generatedRecommendationsSchema = z.object({
  recommendations: z.array(z.object({
    competencyId: z.number().int().positive(),
    activityId: z.number().int().positive(),
    recommendation: z.string().trim().min(10).max(1000),
  })).min(1).max(8),
})

export const generatedInterviewFeedbackSchema = z.object({
  score: z.number().int().min(0).max(100),
  feedback: z.string().trim().min(10).max(3000),
  rubric: z.object({
    relevance: z.number().int().min(1).max(5),
    clarity: z.number().int().min(1).max(5),
    evidence: z.number().int().min(1).max(5),
    communication: z.number().int().min(1).max(5),
  }),
})
