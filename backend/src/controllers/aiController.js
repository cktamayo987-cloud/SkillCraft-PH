import { database } from '../config/database.js'
import { HttpError } from '../middleware/errors.js'
import { competencySummary } from './capstoneController.js'
import {
  aiProviderStatus,
  generateStructuredContent,
  generatedChallengeSchema,
  generatedInterviewFeedbackSchema,
  generatedQuizSchema,
  generatedRecommendationsSchema,
} from '../services/aiProvider.js'

function logGeneration({ userId, type, status, input, output, error }) {
  const provider = process.env.AI_PROVIDER === 'openai' ? 'openai' : 'unconfigured'
  const model = process.env.AI_MODEL || (provider === 'openai' ? 'gpt-4o-mini' : 'unconfigured')
  database.prepare(`
    INSERT INTO ai_generation_records
      (requested_by_user_id, generation_type, provider, model, status, input_summary, output_json, error_message)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    userId,
    type,
    provider,
    model,
    status,
    JSON.stringify(input).slice(0, 4000),
    output ? JSON.stringify(output).slice(0, 20000) : null,
    error ? String(error.message || error).slice(0, 500) : null,
  )
}

function requireExistingCompetencies(ids) {
  const exists = database.prepare('SELECT 1 FROM competencies WHERE id = ?')
  ids.forEach(id => {
    if (!exists.get(id)) throw new HttpError(400, 'A selected competency does not exist.')
  })
}

async function generateAndRecord({ userId, type, instructions, input, schema }) {
  try {
    const result = await generateStructuredContent({ type, instructions, input })
    const parsed = schema.safeParse(result.output)
    if (!parsed.success) throw new HttpError(502, 'The AI provider returned content that did not pass validation.')
    logGeneration({ userId, type, status: 'completed', input, output: parsed.data })
    return { ...result, output: parsed.data }
  } catch (error) {
    logGeneration({ userId, type, status: 'failed', input, error })
    throw error
  }
}

export function getAiStatus(request, response) {
  response.json({ data: aiProviderStatus() })
}

export async function generateQuiz(request, response) {
  const input = request.validated
  if (!database.prepare('SELECT 1 FROM courses WHERE id = ?').get(input.courseId)) {
    throw new HttpError(404, 'Course not found.')
  }
  requireExistingCompetencies(input.competencyIds)
  const generated = await generateAndRecord({
    userId: request.user.id,
    type: 'quiz',
    schema: generatedQuizSchema,
    input: {
      topic: input.topic,
      questionCount: input.questionCount,
      difficulty: input.difficulty,
      language: 'English',
    },
    instructions: 'Create a technically accurate IT quiz. Each question must have one unambiguous correct answer and plausible distractors. Avoid trick questions, personal data, and harmful operational instructions. Return JSON with title and questions containing text, choices, correctIndex, and explanation.',
  })
  database.exec('BEGIN IMMEDIATE')
  try {
    const result = database.prepare(`
      INSERT INTO quizzes (course_id, title, difficulty, status, created_by)
      VALUES (?, ?, ?, 'draft', ?)
    `).run(input.courseId, generated.output.title, input.difficulty, request.user.id)
    const quizId = Number(result.lastInsertRowid)
    const addQuestion = database.prepare(`
      INSERT INTO quiz_questions (quiz_id, question_text, position, explanation)
      VALUES (?, ?, ?, ?)
    `)
    const addChoice = database.prepare(`
      INSERT INTO quiz_choices (question_id, choice_text, is_correct, position)
      VALUES (?, ?, ?, ?)
    `)
    generated.output.questions.forEach((question, index) => {
      const questionId = Number(addQuestion.run(
        quizId, question.text, index, question.explanation,
      ).lastInsertRowid)
      question.choices.forEach((choice, choiceIndex) => {
        addChoice.run(questionId, choice, choiceIndex === question.correctIndex ? 1 : 0, choiceIndex)
      })
    })
    const addCompetency = database.prepare('INSERT INTO quiz_competencies (quiz_id, competency_id) VALUES (?, ?)')
    input.competencyIds.forEach(id => addCompetency.run(quizId, id))
    database.exec('COMMIT')
    response.status(201).json({
      data: { id: quizId, title: generated.output.title, status: 'draft', generated: true },
    })
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
}

export async function generateChallenge(request, response) {
  const input = request.validated
  requireExistingCompetencies([input.competencyId])
  const generated = await generateAndRecord({
    userId: request.user.id,
    type: 'coding_challenge',
    schema: generatedChallengeSchema,
    input: {
      topic: input.topic,
      difficulty: input.difficulty,
      language: input.language,
    },
    instructions: 'Create a safe educational programming exercise about general IT skills. Do not request malware, exploitation, credential theft, evasion, or attacks on real systems. Include clear constraints and simple input/output test cases. Return JSON with title, description, instructions, difficulty, language, and testCases.',
  })
  database.exec('BEGIN IMMEDIATE')
  try {
    const result = database.prepare(`
      INSERT INTO coding_challenges
        (slug, title, description, instructions, difficulty, language, points, status, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?)
    `).run(
      `${generated.output.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`,
      generated.output.title,
      generated.output.description,
      generated.output.instructions,
      generated.output.difficulty,
      generated.output.language,
      input.points,
      request.user.id,
    )
    const challengeId = Number(result.lastInsertRowid)
    database.prepare(`
      INSERT INTO challenge_competencies (challenge_id, competency_id) VALUES (?, ?)
    `).run(challengeId, input.competencyId)
    const addCase = database.prepare(`
      INSERT INTO coding_test_cases (challenge_id, input_json, expected_output, is_hidden, position)
      VALUES (?, ?, ?, ?, ?)
    `)
    generated.output.testCases.forEach((testCase, index) => {
      addCase.run(challengeId, testCase.input, testCase.expectedOutput, index > 0 ? 1 : 0, index)
    })
    database.exec('COMMIT')
    response.status(201).json({
      data: { id: challengeId, title: generated.output.title, status: 'draft', generated: true },
    })
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
}

export async function generateRecommendations(request, response) {
  const competencies = competencySummary(request.user.id)
  const candidates = database.prepare(`
    SELECT la.id AS activityId, la.title, la.summary, ac.competency_id AS competencyId
    FROM learning_activities la
    JOIN activity_competencies ac ON ac.activity_id = la.id
    LEFT JOIN learning_progress lp ON lp.student_id = ? AND lp.activity_id = la.id
    WHERE la.status = 'published' AND lp.id IS NULL
  `).all(request.user.id)
  const generated = await generateAndRecord({
    userId: request.user.id,
    type: 'recommendation',
    schema: generatedRecommendationsSchema,
    input: {
      competencyGaps: competencies.map(({ id, name, domain, progress, needsAssessment }) => ({
        competencyId: id, name, domain, progress, needsAssessment,
      })),
      availableActivities: candidates,
    },
    instructions: 'Recommend only from the provided available activity and competency IDs. Do not infer sensitive traits. Return JSON with a recommendations array of competencyId, activityId, and a concise recommendation.',
  })
  const candidatePairs = new Set(candidates.map(item => `${item.competencyId}:${item.activityId}`))
  if (generated.output.recommendations.some(item => !candidatePairs.has(`${item.competencyId}:${item.activityId}`))) {
    throw new HttpError(502, 'The AI provider returned a recommendation outside the available learning catalog.')
  }
  const add = database.prepare(`
    INSERT INTO student_recommendations (student_id, competency_id, activity_id, recommendation, source)
    VALUES (?, ?, ?, ?, 'ai')
  `)
  generated.output.recommendations.forEach(item => {
    add.run(request.user.id, item.competencyId, item.activityId, item.recommendation)
  })
  response.json({ data: { source: 'ai', recommendations: generated.output.recommendations } })
}

export async function generateInterviewFeedback(request, response) {
  const session = database.prepare(`
    SELECT s.id, s.status, sc.title, sc.interview_type AS type, sc.prompt,
      sc.competency_id AS competencyId, r.response_text AS response
    FROM interview_sessions s
    JOIN interview_scenarios sc ON sc.id = s.scenario_id
    JOIN interview_responses r ON r.session_id = s.id
    WHERE s.id = ? AND s.student_id = ?
  `).get(request.id, request.user.id)
  if (!session) throw new HttpError(404, 'Interview response not found.')
  if (session.status !== 'submitted') throw new HttpError(409, 'Submit the interview before requesting feedback.')
  const generated = await generateAndRecord({
    userId: request.user.id,
    type: 'interview_feedback',
    schema: generatedInterviewFeedbackSchema,
    input: {
      scenarioTitle: session.title,
      interviewType: session.type,
      prompt: session.prompt,
      response: session.response,
    },
    instructions: 'Provide supportive, constructive interview practice feedback. Evaluate relevance, clarity, specific evidence, and communication using integer ratings 1-5. Do not claim to make a hiring decision. Return JSON with score from 0 to 100, feedback, and rubric.',
  })
  database.prepare(`
    INSERT INTO interview_evaluations
      (session_id, evaluation_type, rubric_json, overall_score, feedback)
    VALUES (?, 'ai', ?, ?, ?)
    ON CONFLICT(session_id) DO UPDATE SET
      evaluator_user_id = NULL,
      evaluation_type = 'ai',
      rubric_json = excluded.rubric_json,
      overall_score = excluded.overall_score,
      feedback = excluded.feedback,
      created_at = CURRENT_TIMESTAMP
  `).run(
    session.id,
    JSON.stringify(generated.output.rubric),
    generated.output.score,
    generated.output.feedback,
  )
  if (session.competencyId) {
    database.prepare(`
      INSERT OR REPLACE INTO competency_assessments
        (student_id, competency_id, source_type, source_id, score, feedback)
      VALUES (?, ?, 'interview_session', ?, ?, ?)
    `).run(request.user.id, session.competencyId, session.id, generated.output.score, generated.output.feedback)
  }
  database.prepare("UPDATE interview_sessions SET status = 'reviewed' WHERE id = ?").run(session.id)
  response.json({ data: { source: 'ai', ...generated.output } })
}
