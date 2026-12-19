import { randomBytes } from 'node:crypto'
import { database } from '../config/database.js'
import { createInstructorAccount, hashPassword } from '../auth/service.js'
import { competencySummary } from './capstoneController.js'
import { HttpError } from '../middleware/errors.js'
import { awardPoints, checkStudentBadges, recordStudentDay } from '../services/gamification.js'

function slugify(value) {
  const base = value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return `${base || 'item'}-${Date.now().toString(36)}`
}

function recordExists(table, id, label) {
  const row = database.prepare(`SELECT id FROM ${table} WHERE id = ?`).get(id)
  if (!row) throw new HttpError(404, `${label} not found.`)
  return row
}

function assertCohortAccess(user, cohortId) {
  if (user.role === 'admin') {
    recordExists('cohorts', cohortId, 'Cohort')
    return
  }
  const allowed = database.prepare(`
    SELECT 1 FROM cohort_instructors
    WHERE cohort_id = ? AND instructor_user_id = ?
  `).get(cohortId, user.id)
  if (!allowed) throw new HttpError(404, 'Cohort not found.')
}

function assertStudentAccess(user, studentId) {
  if (user.role === 'admin') {
    recordExists('students', studentId, 'Student')
    return
  }
  const allowed = database.prepare(`
    SELECT 1
    FROM cohort_members cm
    JOIN cohort_instructors ci ON ci.cohort_id = cm.cohort_id
    WHERE cm.student_id = ? AND ci.instructor_user_id = ?
  `).get(studentId, user.id)
  if (!allowed) throw new HttpError(404, 'Student not found.')
}

function replaceCompetencies(table, foreignKey, recordId, competencyIds) {
  const allowedTables = {
    activity_competencies: ['activity_id', 'learning_activities'],
    quiz_competencies: ['quiz_id', 'quizzes'],
    challenge_competencies: ['challenge_id', 'coding_challenges'],
  }
  const definition = allowedTables[table]
  if (!definition || definition[0] !== foreignKey) throw new Error('Unsupported competency relation.')
  database.prepare(`DELETE FROM ${table} WHERE ${foreignKey} = ?`).run(recordId)
  const insert = database.prepare(`INSERT INTO ${table} (${foreignKey}, competency_id) VALUES (?, ?)`)
  competencyIds.forEach(id => {
    recordExists('competencies', id, 'Competency')
    insert.run(recordId, id)
  })
}

export function getInstructorDashboard(request, response) {
  const user = request.user
  const filter = user.role === 'admin'
    ? ''
    : 'JOIN cohort_instructors ci ON ci.cohort_id = cm.cohort_id AND ci.instructor_user_id = ?'
  const params = user.role === 'admin' ? [] : [user.id]
  const students = database.prepare(`
    SELECT COUNT(DISTINCT cm.student_id) AS count
    FROM cohort_members cm ${filter}
  `).get(...params).count
  const pendingSubmissions = database.prepare(`
    SELECT COUNT(*) AS count FROM coding_submissions s
    ${user.role === 'admin'
      ? ''
      : `JOIN cohort_members cm ON cm.student_id = s.student_id
         JOIN cohort_instructors ci ON ci.cohort_id = cm.cohort_id AND ci.instructor_user_id = ?`}
    WHERE s.status IN ('pending_review', 'runner_error')
  `).get(...params).count
  const pendingInterviews = database.prepare(`
    SELECT COUNT(*) AS count FROM interview_sessions s
    ${user.role === 'admin'
      ? ''
      : `JOIN cohort_members cm ON cm.student_id = s.student_id
         JOIN cohort_instructors ci ON ci.cohort_id = cm.cohort_id AND ci.instructor_user_id = ?`}
    WHERE s.status = 'submitted'
  `).get(...params).count
  response.json({
    data: {
      students,
      cohorts: database.prepare(`
        SELECT COUNT(*) AS count FROM cohorts c
        ${user.role === 'admin'
          ? ''
          : 'JOIN cohort_instructors ci ON ci.cohort_id = c.id WHERE ci.instructor_user_id = ?'}
      `).get(...params).count,
      activities: database.prepare("SELECT COUNT(*) AS count FROM learning_activities WHERE status = 'published'").get().count,
      quizzes: database.prepare("SELECT COUNT(*) AS count FROM quizzes WHERE status = 'published'").get().count,
      pendingSubmissions,
      pendingInterviews,
    },
  })
}

export function getCohorts(request, response) {
  const cohorts = database.prepare(`
    SELECT c.id, c.name, c.description, c.invite_code AS inviteCode,
      c.start_date AS startDate, c.end_date AS endDate,
      c.status, COUNT(DISTINCT cm.student_id) AS studentCount
    FROM cohorts c
    LEFT JOIN cohort_members cm ON cm.cohort_id = c.id
    ${request.user.role === 'admin'
      ? ''
      : 'JOIN cohort_instructors ci ON ci.cohort_id = c.id AND ci.instructor_user_id = ?'}
    GROUP BY c.id
    ORDER BY c.created_at DESC
  `).all(...(request.user.role === 'admin' ? [] : [request.user.id]))
  response.json({ data: cohorts })
}

export function createCohort(request, response) {
  const inviteCode = randomBytes(5).toString('hex').toUpperCase()
  const result = database.prepare(`
    INSERT INTO cohorts (name, description, invite_code, start_date, end_date, created_by)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    request.validated.name,
    request.validated.description,
    inviteCode,
    request.validated.startDate || null,
    request.validated.endDate || null,
    request.user.id,
  )
  const cohortId = Number(result.lastInsertRowid)
  database.prepare(`
    INSERT INTO cohort_instructors (cohort_id, instructor_user_id, assigned_by)
    VALUES (?, ?, ?)
  `).run(cohortId, request.user.id, request.user.id)
  response.status(201).json({ data: { id: cohortId, name: request.validated.name, inviteCode } })
}

export function addCohortStudent(request, response) {
  assertCohortAccess(request.user, request.id)
  const student = database.prepare(`
    SELECT id FROM users WHERE id = ? AND role = 'student' AND is_active = 1
  `).get(request.validated.studentId)
  if (!student) throw new HttpError(404, 'Student account not found.')
  database.prepare(`
    INSERT OR IGNORE INTO cohort_members (cohort_id, student_id) VALUES (?, ?)
  `).run(request.id, student.id)
  response.status(201).json({ data: { cohortId: request.id, studentId: student.id, added: true } })
}

export function getInstructorStudents(request, response) {
  const students = database.prepare(`
    SELECT DISTINCT u.id, u.full_name AS fullName, u.email, sp.program,
      (SELECT COUNT(*) FROM learning_progress lp WHERE lp.student_id = u.id AND lp.status = 'completed') AS completedActivities,
      (SELECT COUNT(*) FROM quiz_attempts qa WHERE qa.student_id = u.id) AS quizAttempts,
      (SELECT COALESCE(SUM(pt.points), 0) FROM point_transactions pt WHERE pt.student_id = u.id) AS points,
      (SELECT ROUND(AVG(ca.score)) FROM competency_assessments ca WHERE ca.student_id = u.id) AS averageCompetencyScore
    FROM users u
    JOIN student_profiles sp ON sp.user_id = u.id
    JOIN cohort_members cm ON cm.student_id = u.id
    ${request.user.role === 'admin'
      ? ''
      : 'JOIN cohort_instructors ci ON ci.cohort_id = cm.cohort_id AND ci.instructor_user_id = ?'}
    WHERE u.role = 'student' AND u.is_active = 1
    ORDER BY u.full_name COLLATE NOCASE
  `).all(...(request.user.role === 'admin' ? [] : [request.user.id]))
  response.json({ data: students })
}

export function getInstructorStudent(request, response) {
  assertStudentAccess(request.user, request.id)
  const profile = database.prepare(`
    SELECT u.id, u.full_name AS fullName, u.email, sp.program, sp.year_level AS yearLevel, sp.bio
    FROM users u JOIN student_profiles sp ON sp.user_id = u.id
    WHERE u.id = ?
  `).get(request.id)
  const competencies = competencySummary(request.id)
  const quizzes = database.prepare(`
    SELECT q.title, a.score, a.correct_count AS correctCount,
      a.question_count AS questionCount, a.submitted_at AS submittedAt
    FROM quiz_attempts a JOIN quizzes q ON q.id = a.quiz_id
    WHERE a.student_id = ? ORDER BY a.submitted_at DESC
  `).all(request.id)
  const submissions = database.prepare(`
    SELECT s.id, c.title, s.status, s.score, s.submitted_at AS submittedAt
    FROM coding_submissions s JOIN coding_challenges c ON c.id = s.challenge_id
    WHERE s.student_id = ? ORDER BY s.submitted_at DESC
  `).all(request.id)
  response.json({ data: { profile, competencies, quizzes, submissions } })
}

export function getCompetencyReport(request, response) {
  const studentIds = request.user.role === 'admin'
    ? database.prepare("SELECT id FROM users WHERE role = 'student' AND is_active = 1").all().map(row => row.id)
    : database.prepare(`
      SELECT DISTINCT cm.student_id AS id
      FROM cohort_members cm
      JOIN cohort_instructors ci ON ci.cohort_id = cm.cohort_id
      WHERE ci.instructor_user_id = ?
    `).all(request.user.id).map(row => row.id)
  response.json({
    data: studentIds.map(studentId => ({
      studentId,
      competencies: competencySummary(studentId).filter(item => item.gap || item.needsAssessment),
    })),
  })
}

export function createInstructor(request, response) {
  return createInstructorAccount(request.validated).then(user => response.status(201).json({ data: user }))
}

export function listUsers(request, response) {
  const users = database.prepare(`
    SELECT id, full_name AS fullName, email, role, is_active AS active, created_at AS createdAt
    FROM users ORDER BY created_at DESC, id DESC
  `).all().map(user => ({ ...user, active: Boolean(user.active) }))
  response.json({ data: users })
}

export function setUserStatus(request, response) {
  const target = database.prepare('SELECT id, role FROM users WHERE id = ?').get(request.id)
  if (!target) throw new HttpError(404, 'User not found.')
  if (target.role === 'admin' && !request.validated.active) {
    const activeAdmins = database.prepare(`
      SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND is_active = 1
    `).get().count
    if (activeAdmins <= 1) throw new HttpError(409, 'The last active administrator cannot be disabled.')
  }
  database.prepare(`
    UPDATE users SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
  `).run(request.validated.active ? 1 : 0, request.id)
  if (!request.validated.active) database.prepare('DELETE FROM sessions WHERE user_id = ?').run(request.id)
  response.json({ data: { id: request.id, active: request.validated.active } })
}

export async function resetUserPassword(request, response) {
  const target = database.prepare('SELECT id FROM users WHERE id = ?').get(request.id)
  if (!target) throw new HttpError(404, 'User not found.')
  if (request.id === request.user.id) {
    throw new HttpError(409, 'You cannot reset your own password from the administrator console.')
  }

  const passwordHash = await hashPassword(request.validated.password)
  database.exec('BEGIN IMMEDIATE')
  try {
    database.prepare(`
      UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
    `).run(passwordHash, request.id)
    database.prepare('DELETE FROM sessions WHERE user_id = ?').run(request.id)
    database.exec('COMMIT')
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }

  response.json({ data: { id: request.id, passwordReset: true } })
}

export function createActivity(request, response) {
  const input = request.validated
  const result = database.prepare(`
    INSERT INTO learning_activities
      (slug, title, summary, content, category, difficulty, duration_minutes, status, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    slugify(input.title), input.title, input.summary, input.content, input.category,
    input.difficulty, input.durationMinutes, input.status, request.user.id,
  )
  const activityId = Number(result.lastInsertRowid)
  if (input.competencyIds.length) replaceCompetencies('activity_competencies', 'activity_id', activityId, input.competencyIds)
  response.status(201).json({ data: { id: activityId, title: input.title } })
}

export function updateActivity(request, response) {
  const input = request.validated
  recordExists('learning_activities', request.id, 'Learning activity')
  const fields = {
    title: 'title', summary: 'summary', content: 'content', category: 'category',
    difficulty: 'difficulty', durationMinutes: 'duration_minutes', status: 'status',
  }
  const updates = Object.entries(input).filter(([key]) => key !== 'competencyIds')
  if (updates.length) {
    const columns = updates.map(([key]) => `${fields[key]} = ?`)
    const values = updates.map(([, value]) => value)
    database.prepare(`
      UPDATE learning_activities SET ${columns.join(', ')}, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(...values, request.id)
  }
  if (input.competencyIds) replaceCompetencies('activity_competencies', 'activity_id', request.id, input.competencyIds)
  response.json({ data: database.prepare('SELECT id, title, status FROM learning_activities WHERE id = ?').get(request.id) })
}

export function archiveActivity(request, response) {
  recordExists('learning_activities', request.id, 'Learning activity')
  database.prepare("UPDATE learning_activities SET status = 'archived', updated_at = CURRENT_TIMESTAMP WHERE id = ?")
    .run(request.id)
  response.json({ data: { id: request.id, status: 'archived' } })
}

export function getManagedActivities(request, response) {
  const activities = database.prepare(`
    SELECT id, title, summary, content, category, difficulty,
      duration_minutes AS durationMinutes, status, created_at AS createdAt
    FROM learning_activities ORDER BY created_at DESC, id DESC
  `).all()
  response.json({
    data: activities.map(activity => ({
      ...activity,
      competencyIds: database.prepare(
        'SELECT competency_id AS id FROM activity_competencies WHERE activity_id = ? ORDER BY competency_id',
      ).all(activity.id).map(item => item.id),
    })),
  })
}

export function getManagedCompetencies(request, response) {
  response.json({
    data: database.prepare(`
      SELECT id, slug, name, domain, description FROM competencies ORDER BY domain, name
    `).all(),
  })
}

function saveQuizQuestions(quizId, questions) {
  const addQuestion = database.prepare(`
    INSERT INTO quiz_questions (quiz_id, question_text, position, explanation)
    VALUES (?, ?, ?, ?)
  `)
  const addChoice = database.prepare(`
    INSERT INTO quiz_choices (question_id, choice_text, is_correct, position)
    VALUES (?, ?, ?, ?)
  `)
  questions.forEach((question, index) => {
    const result = addQuestion.run(quizId, question.text, index, question.explanation || '')
    question.choices.forEach((choice, choiceIndex) => {
      addChoice.run(Number(result.lastInsertRowid), choice, choiceIndex === question.correctIndex ? 1 : 0, choiceIndex)
    })
  })
}

export function createQuiz(request, response) {
  const input = request.validated
  recordExists('courses', input.courseId, 'Course')
  database.exec('BEGIN IMMEDIATE')
  try {
    const result = database.prepare(`
      INSERT INTO quizzes (course_id, title, due_date, difficulty, status, created_by)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(input.courseId, input.title, input.dueDate || null, input.difficulty, input.status, request.user.id)
    const quizId = Number(result.lastInsertRowid)
    saveQuizQuestions(quizId, input.questions)
    replaceCompetencies('quiz_competencies', 'quiz_id', quizId, input.competencyIds)
    database.exec('COMMIT')
    response.status(201).json({ data: { id: quizId, title: input.title } })
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
}

export function updateQuiz(request, response) {
  const input = request.validated
  recordExists('quizzes', request.id, 'Quiz')
  const existingAttempts = database.prepare(
    'SELECT 1 FROM quiz_attempts WHERE quiz_id = ? LIMIT 1',
  ).get(request.id)
  if (existingAttempts) {
    throw new HttpError(409, 'This quiz has saved attempts. Archive it and create a new quiz to preserve history.')
  }
  recordExists('courses', input.courseId, 'Course')
  database.exec('BEGIN IMMEDIATE')
  try {
    database.prepare(`
      UPDATE quizzes SET course_id = ?, title = ?, due_date = ?, difficulty = ?, status = ?
      WHERE id = ?
    `).run(input.courseId, input.title, input.dueDate || null, input.difficulty, input.status, request.id)
    database.prepare('DELETE FROM quiz_questions WHERE quiz_id = ?').run(request.id)
    database.prepare('DELETE FROM quiz_competencies WHERE quiz_id = ?').run(request.id)
    saveQuizQuestions(request.id, input.questions)
    replaceCompetencies('quiz_competencies', 'quiz_id', request.id, input.competencyIds)
    database.exec('COMMIT')
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
  response.json({ data: { id: request.id, title: input.title } })
}

export function archiveQuiz(request, response) {
  recordExists('quizzes', request.id, 'Quiz')
  database.prepare("UPDATE quizzes SET status = 'archived' WHERE id = ?").run(request.id)
  response.json({ data: { id: request.id, status: 'archived' } })
}

export function getManagedQuizzes(request, response) {
  const quizzes = database.prepare(`
    SELECT q.id, q.title, q.course_id AS courseId, c.title AS courseTitle,
      q.difficulty, q.due_date AS dueDate, q.status,
      (SELECT COUNT(*) FROM quiz_questions qq WHERE qq.quiz_id = q.id) AS questionCount
    FROM quizzes q JOIN courses c ON c.id = q.course_id
    ORDER BY q.created_at DESC, q.id DESC
  `).all()
  response.json({
    data: quizzes.map(quiz => ({
      ...quiz,
      competencyIds: database.prepare(
        'SELECT competency_id AS id FROM quiz_competencies WHERE quiz_id = ? ORDER BY competency_id',
      ).all(quiz.id).map(item => item.id),
      questions: database.prepare(`
        SELECT id, question_text AS text, explanation
        FROM quiz_questions WHERE quiz_id = ? ORDER BY position, id
      `).all(quiz.id).map(question => {
        const choices = database.prepare(`
          SELECT choice_text AS text, is_correct AS isCorrect
          FROM quiz_choices WHERE question_id = ? ORDER BY position, id
        `).all(question.id)
        return {
          text: question.text,
          explanation: question.explanation,
          choices: choices.map(choice => choice.text),
          correctIndex: choices.findIndex(choice => Boolean(choice.isCorrect)),
        }
      }),
    })),
  })
}

export function createChallenge(request, response) {
  const input = request.validated
  database.exec('BEGIN IMMEDIATE')
  try {
    const result = database.prepare(`
      INSERT INTO coding_challenges
        (slug, title, description, instructions, difficulty, language, points, status, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      slugify(input.title), input.title, input.description, input.instructions,
      input.difficulty, input.language, input.points, input.status, request.user.id,
    )
    const challengeId = Number(result.lastInsertRowid)
    replaceCompetencies('challenge_competencies', 'challenge_id', challengeId, input.competencyIds)
    const insertCase = database.prepare(`
      INSERT INTO coding_test_cases (challenge_id, input_json, expected_output, is_hidden, position)
      VALUES (?, ?, ?, ?, ?)
    `)
    input.testCases.forEach((testCase, index) => insertCase.run(
      challengeId, testCase.input, testCase.expectedOutput, testCase.hidden ? 1 : 0, index,
    ))
    database.exec('COMMIT')
    response.status(201).json({ data: { id: challengeId, title: input.title } })
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
}

export function updateChallenge(request, response) {
  const input = request.validated
  recordExists('coding_challenges', request.id, 'Coding challenge')
  const existingSubmissions = database.prepare(
    'SELECT 1 FROM coding_submissions WHERE challenge_id = ? LIMIT 1',
  ).get(request.id)
  if (existingSubmissions) {
    throw new HttpError(409, 'This challenge has saved submissions. Archive it and create a new challenge to preserve review history.')
  }
  database.exec('BEGIN IMMEDIATE')
  try {
    database.prepare(`
      UPDATE coding_challenges SET title = ?, description = ?, instructions = ?,
        difficulty = ?, language = ?, points = ?, status = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      input.title, input.description, input.instructions, input.difficulty,
      input.language, input.points, input.status, request.id,
    )
    replaceCompetencies('challenge_competencies', 'challenge_id', request.id, input.competencyIds)
    database.prepare('DELETE FROM coding_test_cases WHERE challenge_id = ?').run(request.id)
    const insertCase = database.prepare(`
      INSERT INTO coding_test_cases (challenge_id, input_json, expected_output, is_hidden, position)
      VALUES (?, ?, ?, ?, ?)
    `)
    input.testCases.forEach((testCase, index) => insertCase.run(
      request.id, testCase.input, testCase.expectedOutput, testCase.hidden ? 1 : 0, index,
    ))
    database.exec('COMMIT')
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
  response.json({ data: { id: request.id, title: input.title } })
}

export function archiveChallenge(request, response) {
  recordExists('coding_challenges', request.id, 'Coding challenge')
  database.prepare("UPDATE coding_challenges SET status = 'archived' WHERE id = ?").run(request.id)
  response.json({ data: { id: request.id, status: 'archived' } })
}

export function getManagedChallenges(request, response) {
  const challenges = database.prepare(`
    SELECT c.id, c.title, c.description, c.instructions, c.difficulty,
      c.language, c.points, c.status,
      (SELECT COUNT(*) FROM coding_test_cases tc WHERE tc.challenge_id = c.id) AS testCaseCount
    FROM coding_challenges c ORDER BY c.created_at DESC, c.id DESC
  `).all()
  response.json({
    data: challenges.map(challenge => ({
      ...challenge,
      competencyIds: database.prepare(
        'SELECT competency_id AS id FROM challenge_competencies WHERE challenge_id = ? ORDER BY competency_id',
      ).all(challenge.id).map(item => item.id),
      testCases: database.prepare(`
        SELECT input_json AS input, expected_output AS expectedOutput,
          is_hidden AS hidden
        FROM coding_test_cases WHERE challenge_id = ? ORDER BY position, id
      `).all(challenge.id).map(testCase => ({
        ...testCase,
        hidden: Boolean(testCase.hidden),
      })),
    })),
  })
}

export function createAssignment(request, response) {
  const input = request.validated
  assertCohortAccess(request.user, input.cohortId)
  const resource = input.type === 'activity'
    ? recordExists('learning_activities', input.resourceId, 'Learning activity')
    : input.type === 'quiz'
      ? recordExists('quizzes', input.resourceId, 'Quiz')
      : recordExists('coding_challenges', input.resourceId, 'Coding challenge')
  const column = { activity: 'activity_id', quiz: 'quiz_id', challenge: 'challenge_id' }[input.type]
  const result = database.prepare(`
    INSERT INTO instructor_assignments
      (instructor_user_id, cohort_id, ${column}, title, instructions, due_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(request.user.id, input.cohortId, resource.id, input.title, input.instructions, input.dueAt || null)
  const students = database.prepare(
    'SELECT student_id FROM cohort_members WHERE cohort_id = ?',
  ).all(input.cohortId)
  if (input.type === 'activity') {
    const assignedOn = (input.dueAt || new Date().toISOString()).slice(0, 10)
    const assign = database.prepare(`
      INSERT OR IGNORE INTO daily_activity_assignments (student_id, activity_id, assigned_on)
      VALUES (?, ?, ?)
    `)
    students.forEach(student => assign.run(student.student_id, resource.id, assignedOn))
  }
  if (input.type === 'quiz') {
    const assignedOn = (input.dueAt || new Date().toISOString()).slice(0, 10)
    const assign = database.prepare(`
      INSERT OR IGNORE INTO daily_quiz_assignments (student_id, quiz_id, assigned_on, due_at)
      VALUES (?, ?, ?, ?)
    `)
    students.forEach(student => assign.run(student.student_id, resource.id, assignedOn, input.dueAt || null))
  }
  response.status(201).json({ data: { id: Number(result.lastInsertRowid), title: input.title, assignedStudents: students.length } })
}

export function getInstructorAssignments(request, response) {
  const rows = database.prepare(`
    SELECT ia.id, ia.cohort_id AS cohortId, c.name AS cohortName, ia.title,
      ia.instructions, ia.due_at AS dueAt, ia.created_at AS createdAt,
      CASE
        WHEN ia.activity_id IS NOT NULL THEN 'activity'
        WHEN ia.quiz_id IS NOT NULL THEN 'quiz'
        ELSE 'challenge'
      END AS type,
      COALESCE(ia.activity_id, ia.quiz_id, ia.challenge_id) AS resourceId,
      COALESCE(la.title, q.title, ch.title) AS resourceTitle,
      (SELECT COUNT(*) FROM cohort_members cm WHERE cm.cohort_id = ia.cohort_id) AS assignedStudents
    FROM instructor_assignments ia
    JOIN cohorts c ON c.id = ia.cohort_id
    LEFT JOIN learning_activities la ON la.id = ia.activity_id
    LEFT JOIN quizzes q ON q.id = ia.quiz_id
    LEFT JOIN coding_challenges ch ON ch.id = ia.challenge_id
    ${request.user.role === 'admin' ? '' : 'WHERE ia.instructor_user_id = ?'}
    ORDER BY ia.created_at DESC, ia.id DESC
  `).all(...(request.user.role === 'admin' ? [] : [request.user.id]))
  response.json({ data: rows })
}

export function updateInstructorAssignment(request, response) {
  const assignment = database.prepare(`
    SELECT id, instructor_user_id AS instructorUserId
    FROM instructor_assignments WHERE id = ?
  `).get(request.id)
  if (!assignment) throw new HttpError(404, 'Assignment not found.')
  if (request.user.role !== 'admin' && assignment.instructorUserId !== request.user.id) {
    throw new HttpError(404, 'Assignment not found.')
  }
  const fields = { title: 'title', instructions: 'instructions' }
  const updates = Object.entries(request.validated)
  const assignments = updates.map(([key]) => `${fields[key]} = ?`)
  database.prepare(`
    UPDATE instructor_assignments SET ${assignments.join(', ')} WHERE id = ?
  `).run(...updates.map(([, value]) => value), request.id)
  response.json({
    data: database.prepare(`
      SELECT id, title, instructions FROM instructor_assignments WHERE id = ?
    `).get(request.id),
  })
}

export function getPendingReviews(request, response) {
  const submissions = database.prepare(`
    SELECT s.id, s.student_id AS studentId, u.full_name AS studentName,
      c.title AS challengeTitle, s.language, s.source_code AS sourceCode,
      s.status, s.submitted_at AS submittedAt
    FROM coding_submissions s
    JOIN users u ON u.id = s.student_id
    JOIN coding_challenges c ON c.id = s.challenge_id
    ${request.user.role === 'admin'
      ? ''
      : `JOIN cohort_members cm ON cm.student_id = s.student_id
         JOIN cohort_instructors ci ON ci.cohort_id = cm.cohort_id AND ci.instructor_user_id = ?`}
    WHERE s.status IN ('pending_review', 'runner_error')
    ORDER BY s.submitted_at
  `).all(...(request.user.role === 'admin' ? [] : [request.user.id]))
  response.json({ data: submissions })
}

export function reviewCodeSubmission(request, response) {
  const submission = database.prepare(`
    SELECT id, student_id AS studentId, challenge_id AS challengeId, status
    FROM coding_submissions WHERE id = ?
  `).get(request.id)
  if (!submission) throw new HttpError(404, 'Coding submission not found.')
  assertStudentAccess(request.user, submission.studentId)
  if (!['pending_review', 'runner_error'].includes(submission.status)) {
    throw new HttpError(409, 'This submission has already been reviewed.')
  }
  database.exec('BEGIN IMMEDIATE')
  try {
    database.prepare(`
      UPDATE coding_submissions
      SET status = 'evaluated', score = ?, feedback = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(request.validated.score, request.validated.feedback, request.user.id, request.id)
    database.prepare(`
      INSERT OR IGNORE INTO competency_assessments
        (student_id, competency_id, source_type, source_id, score, feedback)
      SELECT ?, cc.competency_id, 'coding_submission', ?, ?, ?
      FROM challenge_competencies cc WHERE cc.challenge_id = ?
    `).run(submission.studentId, request.id, request.validated.score, request.validated.feedback, submission.challengeId)
    const challenge = database.prepare('SELECT points FROM coding_challenges WHERE id = ?').get(submission.challengeId)
    const points = Math.round(challenge.points * request.validated.score / 100)
    if (points > 0) awardPoints(submission.studentId, 'coding_submission', request.id, points, 'Instructor-reviewed coding challenge')
    database.exec('COMMIT')
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
  checkStudentBadges(submission.studentId)
  response.json({ data: { id: request.id, status: 'evaluated', score: request.validated.score } })
}

export function getPendingInterviews(request, response) {
  const rows = database.prepare(`
    SELECT s.id, s.student_id AS studentId, u.full_name AS studentName,
      sc.title AS scenarioTitle, sc.interview_type AS type, s.submitted_at AS submittedAt,
      r.response_text AS response
    FROM interview_sessions s
    JOIN users u ON u.id = s.student_id
    JOIN interview_scenarios sc ON sc.id = s.scenario_id
    JOIN interview_responses r ON r.session_id = s.id
    ${request.user.role === 'admin'
      ? ''
      : `JOIN cohort_members cm ON cm.student_id = s.student_id
         JOIN cohort_instructors ci ON ci.cohort_id = cm.cohort_id AND ci.instructor_user_id = ?`}
    WHERE s.status = 'submitted'
    ORDER BY s.submitted_at
  `).all(...(request.user.role === 'admin' ? [] : [request.user.id]))
  response.json({ data: rows })
}

export function evaluateInterview(request, response) {
  const session = database.prepare(`
    SELECT s.id, s.student_id AS studentId, sc.competency_id AS competencyId
    FROM interview_sessions s JOIN interview_scenarios sc ON sc.id = s.scenario_id
    WHERE s.id = ? AND s.status = 'submitted'
  `).get(request.id)
  if (!session) throw new HttpError(404, 'Submitted interview not found.')
  assertStudentAccess(request.user, session.studentId)
  database.exec('BEGIN IMMEDIATE')
  try {
    database.prepare(`
      INSERT INTO interview_evaluations
        (session_id, evaluator_user_id, evaluation_type, rubric_json, overall_score, feedback)
      VALUES (?, ?, 'instructor', ?, ?, ?)
      ON CONFLICT(session_id) DO UPDATE SET
        evaluator_user_id = excluded.evaluator_user_id,
        evaluation_type = excluded.evaluation_type,
        rubric_json = excluded.rubric_json,
        overall_score = excluded.overall_score,
        feedback = excluded.feedback,
        created_at = CURRENT_TIMESTAMP
    `).run(request.id, request.user.id, JSON.stringify(request.validated.rubric), request.validated.score, request.validated.feedback)
    database.prepare("UPDATE interview_sessions SET status = 'reviewed' WHERE id = ?").run(request.id)
    if (session.competencyId) {
      database.prepare(`
        INSERT OR REPLACE INTO competency_assessments
          (student_id, competency_id, source_type, source_id, score, feedback)
        VALUES (?, ?, 'interview_session', ?, ?, ?)
      `).run(session.studentId, session.competencyId, request.id, request.validated.score, request.validated.feedback)
    }
    database.exec('COMMIT')
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
  response.json({ data: { sessionId: request.id, status: 'reviewed', score: request.validated.score } })
}
