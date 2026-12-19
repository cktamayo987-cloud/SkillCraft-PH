import { database } from '../config/database.js'
import { HttpError } from '../middleware/errors.js'
import {
  awardBadge,
  awardPoints,
  checkStudentBadges,
  gamificationSummary,
  recordStudentDay,
  todayUtc,
} from '../services/gamification.js'
import { aiProviderStatus } from '../services/aiProvider.js'
import { codeRunnerConfigured, evaluateWithIsolatedRunner } from '../services/codeRunner.js'

function dayOffset(date) {
  return Math.floor(new Date(`${date}T00:00:00.000Z`).getTime() / 86400000)
}

function ensureDailyActivities(studentId, date = todayUtc()) {
  const activities = database.prepare(`
    SELECT id FROM learning_activities WHERE status = 'published' ORDER BY id
  `).all()
  if (!activities.length) return
  const offset = dayOffset(date) % activities.length
  const ordered = [...activities.slice(offset), ...activities.slice(0, offset)]
  const add = database.prepare(`
    INSERT OR IGNORE INTO daily_activity_assignments (student_id, activity_id, assigned_on)
    VALUES (?, ?, ?)
  `)
  ordered.slice(0, Math.min(3, ordered.length)).forEach(activity => add.run(studentId, activity.id, date))
}

function ensureDailyQuiz(studentId, date = todayUtc()) {
  const existing = database.prepare(`
    SELECT id FROM daily_quiz_assignments WHERE student_id = ? AND assigned_on = ?
  `).get(studentId, date)
  if (existing) return
  const quizzes = database.prepare(`
    SELECT id FROM quizzes WHERE status = 'published' ORDER BY id
  `).all()
  if (!quizzes.length) return
  const quiz = quizzes[dayOffset(date) % quizzes.length]
  database.prepare(`
    INSERT OR IGNORE INTO daily_quiz_assignments (student_id, quiz_id, assigned_on)
    VALUES (?, ?, ?)
  `).run(studentId, quiz.id, date)
}

export function competencySummary(studentId) {
  const rows = database.prepare(`
    SELECT c.id, c.slug, c.name, c.domain, c.description,
      (SELECT ROUND(AVG(a.score)) FROM competency_assessments a
       WHERE a.student_id = ? AND a.competency_id = c.id) AS assessed_score,
      (SELECT COUNT(*) FROM competency_assessments a
       WHERE a.student_id = ? AND a.competency_id = c.id) AS assessment_count,
      (SELECT COUNT(*) FROM activity_competencies ac
       JOIN learning_progress lp ON lp.activity_id = ac.activity_id
       WHERE ac.competency_id = c.id AND lp.student_id = ? AND lp.status = 'completed') AS completed_activities,
      (SELECT COUNT(*) FROM activity_competencies ac
       JOIN learning_activities la ON la.id = ac.activity_id AND la.status = 'published'
       WHERE ac.competency_id = c.id) AS total_activities
    FROM competencies c
    ORDER BY c.domain, c.name
  `).all(studentId, studentId, studentId)
  return rows.map(row => {
    const progress = row.assessed_score === null
      ? Math.min(40, row.completed_activities * 10)
      : row.assessed_score
    return {
      ...row,
      assessedScore: row.assessed_score,
      assessmentCount: row.assessment_count,
      completedActivities: row.completed_activities,
      totalActivities: row.total_activities,
      progress,
      needsAssessment: row.assessment_count === 0,
      gap: row.assessed_score !== null && row.assessed_score < 70,
    }
  })
}

export function getStudentDashboard(request, response) {
  const studentId = request.user.id
  const date = todayUtc()
  ensureDailyActivities(studentId, date)
  ensureDailyQuiz(studentId, date)
  const profile = database.prepare(`
    SELECT u.full_name AS fullName, u.email, sp.program, sp.year_level AS yearLevel
    FROM users u JOIN student_profiles sp ON sp.user_id = u.id
    WHERE u.id = ?
  `).get(studentId)
  const activities = database.prepare(`
    SELECT d.id AS assignmentId, la.id, la.title, la.summary, la.category,
      la.duration_minutes AS durationMinutes, d.status AS assignmentStatus,
      CASE WHEN lp.status = 'completed' THEN 1 ELSE 0 END AS completed
    FROM daily_activity_assignments d
    JOIN learning_activities la ON la.id = d.activity_id
    LEFT JOIN learning_progress lp ON lp.student_id = d.student_id AND lp.activity_id = la.id
    WHERE d.student_id = ? AND d.assigned_on = ?
    ORDER BY d.id
  `).all(studentId, date).map(activity => ({ ...activity, completed: Boolean(activity.completed) }))
  const completedActivities = database.prepare(`
    SELECT COUNT(*) AS count FROM learning_progress
    WHERE student_id = ? AND status = 'completed'
  `).get(studentId).count
  const assessments = database.prepare(`
    SELECT COUNT(*) AS count, ROUND(AVG(score)) AS average
    FROM competency_assessments WHERE student_id = ?
  `).get(studentId)
  const competencies = competencySummary(studentId)
  const assessedCompetencies = competencies.filter(competency => competency.assessmentCount > 0)
  const readiness = assessedCompetencies.length
    ? Math.round(assessedCompetencies.reduce((sum, item) => sum + item.assessedScore, 0) / assessedCompetencies.length)
    : null
  const gamification = gamificationSummary(studentId)
  response.json({
    data: {
      student: profile,
      date,
      statistics: {
        dailyActivities: activities.length,
        dailyActivitiesCompleted: activities.filter(activity => activity.completed).length,
        completedActivities,
        points: gamification.points,
        streak: gamification.streak,
        overallSkillProgress: competencies.length
          ? Math.round(competencies.reduce((sum, item) => sum + item.progress, 0) / competencies.length)
          : 0,
        readiness,
        readinessLabel: assessments.count ? `${readiness}% assessed readiness` : 'Complete assessments to establish readiness',
      },
      dailyActivities: activities,
      badges: gamification.badges,
      competencies,
    },
  })
}

export function getCompetencies(request, response) {
  const competencies = competencySummary(request.user.id)
  const recommendations = database.prepare(`
    SELECT DISTINCT la.id, la.title, la.summary, la.category, la.duration_minutes AS durationMinutes,
      c.name AS competency
    FROM competencies c
    JOIN activity_competencies ac ON ac.competency_id = c.id
    JOIN learning_activities la ON la.id = ac.activity_id AND la.status = 'published'
    LEFT JOIN learning_progress lp ON lp.student_id = ? AND lp.activity_id = la.id
    WHERE lp.id IS NULL
    ORDER BY c.name, la.id
    LIMIT 8
  `).all(request.user.id)
  const aiRecommendations = database.prepare(`
    SELECT sr.id, sr.recommendation, c.name AS competency,
      la.title AS activityTitle, sr.created_at AS createdAt
    FROM student_recommendations sr
    LEFT JOIN competencies c ON c.id = sr.competency_id
    LEFT JOIN learning_activities la ON la.id = sr.activity_id
    WHERE sr.student_id = ? AND sr.source = 'ai'
    ORDER BY sr.created_at DESC, sr.id DESC
    LIMIT 8
  `).all(request.user.id)
  response.json({ data: { competencies, recommendations, aiRecommendations } })
}

export function getActivities(request, response) {
  const activities = database.prepare(`
    SELECT la.id, la.slug, la.title, la.summary, la.content, la.category,
      la.difficulty, la.duration_minutes AS durationMinutes,
      CASE WHEN lp.status = 'completed' THEN 1 ELSE 0 END AS completed,
      lp.completed_at AS completedAt,
      GROUP_CONCAT(c.name, ', ') AS competencies
    FROM learning_activities la
    LEFT JOIN learning_progress lp ON lp.activity_id = la.id AND lp.student_id = ?
    LEFT JOIN activity_competencies ac ON ac.activity_id = la.id
    LEFT JOIN competencies c ON c.id = ac.competency_id
    WHERE la.status = 'published'
    GROUP BY la.id
    ORDER BY la.category, la.id
  `).all(request.user.id).map(activity => ({
    ...activity,
    completed: Boolean(activity.completed),
    competencies: activity.competencies ? activity.competencies.split(', ') : [],
  }))
  response.json({ data: activities })
}

export function getDailyActivities(request, response) {
  const date = todayUtc()
  ensureDailyActivities(request.user.id, date)
  const activities = database.prepare(`
    SELECT d.id AS assignmentId, d.assigned_on AS assignedOn, d.status AS assignmentStatus,
      la.id, la.title, la.summary, la.content, la.category, la.difficulty,
      la.duration_minutes AS durationMinutes,
      CASE WHEN lp.status = 'completed' THEN 1 ELSE 0 END AS completed,
      GROUP_CONCAT(c.name, ', ') AS competencies
    FROM daily_activity_assignments d
    JOIN learning_activities la ON la.id = d.activity_id
    LEFT JOIN learning_progress lp ON lp.student_id = d.student_id AND lp.activity_id = la.id
    LEFT JOIN activity_competencies ac ON ac.activity_id = la.id
    LEFT JOIN competencies c ON c.id = ac.competency_id
    WHERE d.student_id = ? AND d.assigned_on = ?
    GROUP BY d.id
    ORDER BY d.id
  `).all(request.user.id, date).map(activity => ({
    ...activity,
    completed: Boolean(activity.completed),
    competencies: activity.competencies ? activity.competencies.split(', ') : [],
  }))
  response.json({ data: { date, activities } })
}

export function completeActivity(request, response) {
  const activity = database.prepare(`
    SELECT id FROM learning_activities WHERE id = ? AND status = 'published'
  `).get(request.id)
  if (!activity) throw new HttpError(404, 'Learning activity not found.')
  database.exec('BEGIN IMMEDIATE')
  let firstCompletion = false
  try {
    const progress = database.prepare(`
      INSERT OR IGNORE INTO learning_progress (student_id, activity_id, status, reflection, completed_at)
      VALUES (?, ?, 'completed', ?, CURRENT_TIMESTAMP)
    `).run(request.user.id, request.id, request.validated.reflection || '')
    firstCompletion = progress.changes > 0
    if (!firstCompletion && request.validated.reflection !== undefined) {
      database.prepare(`
        UPDATE learning_progress SET reflection = ?
        WHERE student_id = ? AND activity_id = ?
      `).run(request.validated.reflection, request.user.id, request.id)
    }
    database.prepare(`
      UPDATE daily_activity_assignments
      SET status = 'completed', completed_at = COALESCE(completed_at, CURRENT_TIMESTAMP)
      WHERE student_id = ? AND activity_id = ?
    `).run(request.user.id, request.id)
    if (firstCompletion) {
      awardPoints(request.user.id, 'learning_activity', request.id, 10, 'Completed a micro-learning activity')
      recordStudentDay(request.user.id, 'learning_activity', request.id)
      awardBadge(request.user.id, 'first-steps')
    }
    database.exec('COMMIT')
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
  checkStudentBadges(request.user.id)
  response.json({
    data: {
      activityId: request.id,
      completed: true,
      newlyCompleted: firstCompletion,
      gamification: gamificationSummary(request.user.id),
    },
  })
}

export function getDailyQuizzes(request, response) {
  const date = todayUtc()
  ensureDailyQuiz(request.user.id, date)
  const quizzes = database.prepare(`
    SELECT d.id AS assignmentId, d.assigned_on AS assignedOn,
      q.id, q.title, q.difficulty, q.due_date AS due,
      c.title AS courseTitle,
      (SELECT COUNT(*) FROM quiz_questions qq WHERE qq.quiz_id = q.id) AS questionCount,
      (SELECT score FROM quiz_attempts a WHERE a.quiz_id = q.id AND a.student_id = ?
       ORDER BY a.submitted_at DESC, a.id DESC LIMIT 1) AS latestScore
    FROM daily_quiz_assignments d
    JOIN quizzes q ON q.id = d.quiz_id
    JOIN courses c ON c.id = q.course_id
    WHERE d.student_id = ? AND d.assigned_on = ?
    ORDER BY d.id
  `).all(request.user.id, request.user.id, date)
  response.json({ data: { date, quizzes } })
}

export function getStudentAssignments(request, response) {
  const rows = database.prepare(`
    SELECT ia.id, ia.title, ia.instructions, ia.due_at AS dueAt, ia.created_at AS createdAt,
      CASE
        WHEN ia.activity_id IS NOT NULL THEN 'activity'
        WHEN ia.quiz_id IS NOT NULL THEN 'quiz'
        ELSE 'challenge'
      END AS type,
      COALESCE(ia.activity_id, ia.quiz_id, ia.challenge_id) AS resourceId,
      COALESCE(la.title, q.title, ch.title) AS resourceTitle
    FROM cohort_members cm
    JOIN instructor_assignments ia ON ia.cohort_id = cm.cohort_id
    LEFT JOIN learning_activities la ON la.id = ia.activity_id
    LEFT JOIN quizzes q ON q.id = ia.quiz_id
    LEFT JOIN coding_challenges ch ON ch.id = ia.challenge_id
    WHERE cm.student_id = ?
    ORDER BY ia.due_at IS NULL, ia.due_at, ia.created_at DESC
  `).all(request.user.id)
  response.json({ data: rows })
}

export function getGamification(request, response) {
  response.json({ data: gamificationSummary(request.user.id) })
}

export function getLeaderboard(request, response) {
  const rows = database.prepare(`
    SELECT substr(trim(u.full_name), 1, 1) || '***' AS displayName,
      COALESCE(SUM(pt.points), 0) AS points,
      (SELECT COUNT(*) FROM student_badges sb WHERE sb.student_id = u.id) AS badges
    FROM users u
    LEFT JOIN point_transactions pt ON pt.student_id = u.id
    WHERE u.role = 'student' AND u.is_active = 1
    GROUP BY u.id
    ORDER BY points DESC, u.full_name COLLATE NOCASE
    LIMIT 20
  `).all()
  response.json({
    data: rows.map((row, index) => ({ ...row, rank: index + 1, level: Math.floor(row.points / 100) + 1 })),
  })
}

export function getChallenges(request, response) {
  const challenges = database.prepare(`
    SELECT ch.id, ch.slug, ch.title, ch.description, ch.instructions,
      ch.difficulty, ch.language, ch.points,
      GROUP_CONCAT(c.name, ', ') AS competencies,
      (SELECT COUNT(*) FROM coding_test_cases tc WHERE tc.challenge_id = ch.id) AS testCaseCount
    FROM coding_challenges ch
    LEFT JOIN challenge_competencies cc ON cc.challenge_id = ch.id
    LEFT JOIN competencies c ON c.id = cc.competency_id
    WHERE ch.status = 'published'
    GROUP BY ch.id
    ORDER BY ch.difficulty, ch.id
  `).all().map(row => ({
    ...row,
    competencies: row.competencies ? row.competencies.split(', ') : [],
  }))
  response.json({
    data: {
      challenges,
      codeRunnerConfigured: codeRunnerConfigured(),
      evaluationMessage: codeRunnerConfigured()
        ? 'Submissions are sent to the configured isolated code runner.'
        : 'Submissions are saved for instructor review. Automated execution is disabled until an isolated code runner is configured.',
    },
  })
}

export function getChallenge(request, response) {
  const challenge = database.prepare(`
    SELECT id, slug, title, description, instructions, difficulty, language, points
    FROM coding_challenges WHERE id = ? AND status = 'published'
  `).get(request.id)
  if (!challenge) throw new HttpError(404, 'Coding challenge not found.')
  challenge.testCases = database.prepare(`
    SELECT input_json AS input, expected_output AS expectedOutput
    FROM coding_test_cases WHERE challenge_id = ? AND is_hidden = 0 ORDER BY position
  `).all(request.id)
  response.json({ data: challenge })
}

export async function createCodeSubmission(request, response) {
  const challenge = database.prepare(`
    SELECT id, language FROM coding_challenges WHERE id = ? AND status = 'published'
  `).get(request.id)
  if (!challenge) throw new HttpError(404, 'Coding challenge not found.')
  if (challenge.language.toLowerCase() !== request.validated.language.toLowerCase()) {
    throw new HttpError(400, `This challenge expects ${challenge.language} submissions.`)
  }
  const result = database.prepare(`
    INSERT INTO coding_submissions (student_id, challenge_id, language, source_code)
    VALUES (?, ?, ?, ?)
  `).run(request.user.id, request.id, request.validated.language, request.validated.sourceCode)
  const submissionId = Number(result.lastInsertRowid)
  recordStudentDay(request.user.id, 'coding_submission', submissionId)
  let evaluation = null
  let runnerFailure = null
  if (codeRunnerConfigured()) {
    try {
      const testCases = database.prepare(`
        SELECT input_json AS input, expected_output AS expectedOutput
        FROM coding_test_cases WHERE challenge_id = ? ORDER BY position
      `).all(request.id).map(testCase => ({
        input: JSON.parse(testCase.input),
        expectedOutput: testCase.expectedOutput,
      }))
      evaluation = await evaluateWithIsolatedRunner({
        language: request.validated.language,
        sourceCode: request.validated.sourceCode,
        testCases,
      })
    } catch (error) {
      runnerFailure = error
    }
  }
  if (runnerFailure) {
      database.prepare(`
        UPDATE coding_submissions SET status = 'runner_error', feedback = ? WHERE id = ?
      `).run(runnerFailure.message, submissionId)
  } else if (evaluation) {
    database.exec('BEGIN IMMEDIATE')
    try {
      database.prepare(`
        UPDATE coding_submissions SET status = 'evaluated', score = ?,
          runner_result_json = ?, reviewed_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(evaluation.score, JSON.stringify(evaluation.result), submissionId)
      database.prepare(`
        INSERT OR IGNORE INTO competency_assessments
          (student_id, competency_id, source_type, source_id, score)
        SELECT ?, competency_id, 'coding_submission', ?, ?
        FROM challenge_competencies WHERE challenge_id = ?
      `).run(request.user.id, submissionId, evaluation.score, request.id)
      const points = Math.round(
        database.prepare('SELECT points FROM coding_challenges WHERE id = ?').get(request.id).points
          * evaluation.score / 100,
      )
      if (points > 0) awardPoints(request.user.id, 'coding_submission', submissionId, points, 'Completed a coding challenge')
      database.exec('COMMIT')
    } catch (error) {
      database.exec('ROLLBACK')
      throw error
    }
  }
  checkStudentBadges(request.user.id)
  response.status(201).json({
    data: {
      id: submissionId,
      status: evaluation ? 'evaluated' : codeRunnerConfigured() ? 'runner_error' : 'pending_review',
      score: evaluation?.score ?? null,
      automatedExecution: Boolean(evaluation),
      message: evaluation
        ? 'Your code was evaluated by the configured isolated runner.'
        : codeRunnerConfigured()
          ? 'Your code was saved, but the isolated runner could not evaluate it. An instructor can review it.'
          : 'Your code was saved safely and is awaiting instructor review. It was not executed by the Express server.',
    },
  })
}

export function getMySubmissions(request, response) {
  const rows = database.prepare(`
    SELECT s.id, s.challenge_id AS challengeId, c.title AS challengeTitle,
      s.language, s.status, s.score, s.feedback, s.submitted_at AS submittedAt,
      s.reviewed_at AS reviewedAt
    FROM coding_submissions s
    JOIN coding_challenges c ON c.id = s.challenge_id
    WHERE s.student_id = ?
    ORDER BY s.submitted_at DESC, s.id DESC
  `).all(request.user.id)
  response.json({ data: rows })
}

export function getInterviewScenarios(request, response) {
  const scenarios = database.prepare(`
    SELECT s.id, s.title, s.interview_type AS type, s.prompt, s.guidance,
      s.duration_minutes AS durationMinutes, c.name AS competency
    FROM interview_scenarios s
    LEFT JOIN competencies c ON c.id = s.competency_id
    WHERE s.status = 'published'
    ORDER BY s.interview_type, s.id
  `).all()
  response.json({ data: scenarios })
}

export function startInterview(request, response) {
  const scenario = database.prepare(`
    SELECT id FROM interview_scenarios WHERE id = ? AND status = 'published'
  `).get(request.validated.scenarioId)
  if (!scenario) throw new HttpError(404, 'Interview scenario not found.')
  const result = database.prepare(`
    INSERT INTO interview_sessions (student_id, scenario_id)
    VALUES (?, ?)
  `).run(request.user.id, scenario.id)
  response.status(201).json({ data: { id: Number(result.lastInsertRowid), status: 'in_progress' } })
}

function ownedInterview(sessionId, studentId) {
  const session = database.prepare(`
    SELECT s.id, s.student_id AS studentId, s.status, s.scenario_id AS scenarioId,
      s.started_at AS startedAt, s.submitted_at AS submittedAt,
      sc.title AS scenarioTitle, sc.interview_type AS type, sc.prompt, sc.guidance
    FROM interview_sessions s
    JOIN interview_scenarios sc ON sc.id = s.scenario_id
    WHERE s.id = ? AND s.student_id = ?
  `).get(sessionId, studentId)
  if (!session) throw new HttpError(404, 'Interview session not found.')
  return session
}

export function saveInterviewResponse(request, response) {
  const session = ownedInterview(request.id, request.user.id)
  if (session.status !== 'in_progress') throw new HttpError(409, 'This interview is no longer accepting responses.')
  const existing = database.prepare(
    'SELECT id FROM interview_responses WHERE session_id = ?',
  ).get(session.id)
  if (existing) {
    database.prepare('UPDATE interview_responses SET response_text = ?, created_at = CURRENT_TIMESTAMP WHERE id = ?')
      .run(request.validated.response, existing.id)
  } else {
    database.prepare('INSERT INTO interview_responses (session_id, response_text) VALUES (?, ?)')
      .run(session.id, request.validated.response)
  }
  response.json({ data: { sessionId: session.id, saved: true } })
}

export function submitInterview(request, response) {
  const session = ownedInterview(request.id, request.user.id)
  if (session.status !== 'in_progress') throw new HttpError(409, 'This interview has already been submitted.')
  const responseRow = database.prepare(
    'SELECT id FROM interview_responses WHERE session_id = ?',
  ).get(session.id)
  if (!responseRow) throw new HttpError(400, 'Save a response before submitting the interview.')
  database.prepare(`
    UPDATE interview_sessions SET status = 'submitted', submitted_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(session.id)
  awardPoints(request.user.id, 'interview_session', session.id, 15, 'Submitted a mock interview response')
  recordStudentDay(request.user.id, 'interview_session', session.id)
  checkStudentBadges(request.user.id)
  response.json({
    data: {
      id: session.id,
      status: 'submitted',
      feedbackStatus: 'Awaiting instructor review or configured AI feedback.',
    },
  })
}

export function getInterviewHistory(request, response) {
  const history = database.prepare(`
    SELECT s.id, s.status, s.started_at AS startedAt, s.submitted_at AS submittedAt,
      sc.title AS scenarioTitle, sc.interview_type AS type,
      e.overall_score AS score, e.feedback,
      r.response_text AS response,
      CASE WHEN r.id IS NULL THEN 0 ELSE 1 END AS hasResponse
    FROM interview_sessions s
    JOIN interview_scenarios sc ON sc.id = s.scenario_id
    LEFT JOIN interview_responses r ON r.session_id = s.id
    LEFT JOIN interview_evaluations e ON e.session_id = s.id
    WHERE s.student_id = ?
    ORDER BY s.started_at DESC, s.id DESC
  `).all(request.user.id).map(row => ({ ...row, hasResponse: Boolean(row.hasResponse) }))
  response.json({ data: history })
}

export function getInterviewSession(request, response) {
  const session = ownedInterview(request.id, request.user.id)
  const responseRow = database.prepare(
    'SELECT response_text AS response FROM interview_responses WHERE session_id = ?',
  ).get(session.id)
  const evaluation = database.prepare(`
    SELECT evaluation_type AS type, overall_score AS score, feedback, rubric_json AS rubric
    FROM interview_evaluations WHERE session_id = ?
  `).get(session.id)
  response.json({ data: { ...session, response: responseRow?.response || '', evaluation: evaluation || null } })
}

export function getRuntimeStatus(request, response) {
  response.json({
    data: {
      ai: aiProviderStatus(),
      codeRunner: { configured: codeRunnerConfigured() },
    },
  })
}
