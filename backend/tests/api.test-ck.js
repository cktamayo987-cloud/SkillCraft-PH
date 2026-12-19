import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'

const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), 'skillcraft-api-'))
process.env.DATABASE_FILE = path.join(temporaryDirectory, 'test.sqlite')
process.env.NODE_ENV = 'test'
process.env.FRONTEND_ORIGIN = 'http://127.0.0.1:5173'

const [{ app }, { database }, { createAdminAccount }] = await Promise.all([
  import('../src/app.js'),
  import('../src/config/database.js'),
  import('../src/auth/service.js'),
])

let server
let origin
let student
let studentCookie
let secondStudent
let secondStudentCookie
let adminCookie

async function request(route, {
  method = 'GET',
  body,
  cookie,
  headers = {},
} = {}) {
  const requestHeaders = { ...headers }
  if (body !== undefined) requestHeaders['content-type'] = 'application/json'
  if (cookie) requestHeaders.cookie = cookie
  const response = await fetch(`${origin}${route}`, {
    method,
    headers: requestHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  const data = text ? JSON.parse(text) : null
  const setCookie = response.headers.get('set-cookie')
  return {
    response,
    data,
    cookie: setCookie ? setCookie.split(';')[0] : null,
  }
}

async function register(email, overrides = {}) {
  return request('/api/auth/register', {
    method: 'POST',
    body: {
      fullName: overrides.fullName || 'SkillCraft Student',
      email,
      password: overrides.password || 'Secure-Student-Password-2026',
      ...overrides,
    },
  })
}

async function login(email, password = 'Secure-Student-Password-2026') {
  return request('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  })
}

before(async () => {
  server = app.listen(0, '127.0.0.1')
  await new Promise((resolve, reject) => {
    server.once('listening', resolve)
    server.once('error', reject)
  })
  origin = `http://127.0.0.1:${server.address().port}`

  const registered = await register('learner.one@example.test')
  assert.equal(registered.response.status, 201)
  student = registered.data.data.user
  studentCookie = registered.cookie
  await createAdminAccount({
    fullName: 'Test Administrator',
    email: 'admin@example.test',
    password: 'Secure-Admin-Password-2026',
  })
  const admin = await login('admin@example.test', 'Secure-Admin-Password-2026')
  assert.equal(admin.response.status, 200)
  adminCookie = admin.cookie
})

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve))
  database.close()
  await rm(temporaryDirectory, { recursive: true, force: true })
})

test('health endpoint, registration, password storage, and protected routes', async () => {
  const health = await request('/api/health')
  assert.equal(health.response.status, 200)
  assert.equal(health.data.data.status, 'ok')

  const protectedResponse = await request('/api/capstone/dashboard')
  assert.equal(protectedResponse.response.status, 401)

  const forgedRole = await register('learner.two@example.test', { role: 'admin' })
  assert.equal(forgedRole.response.status, 201)
  secondStudent = forgedRole.data.data.user
  secondStudentCookie = forgedRole.cookie
  assert.equal(secondStudent.role, 'student')

  const passwordHash = database.prepare(
    'SELECT password_hash FROM users WHERE id = ?',
  ).get(student.id).password_hash
  assert.match(passwordHash, /^scrypt\$/)
  assert.notEqual(passwordHash, 'Secure-Student-Password-2026')

  const sessionHash = database.prepare(
    'SELECT token_hash FROM sessions WHERE user_id = ?',
  ).get(student.id).token_hash
  assert.match(sessionHash, /^[a-f0-9]{64}$/)
  assert.notEqual(sessionHash, studentCookie.split('=')[1])

  const invalidLogin = await login('learner.one@example.test', 'incorrect-password')
  assert.equal(invalidLogin.response.status, 401)
  assert.equal(invalidLogin.cookie, null)

  const duplicateLegacyAccount = await register('missy@example.com')
  assert.equal(duplicateLegacyAccount.response.status, 409)

  const invalidOrigin = await request('/api/auth/register', {
    method: 'POST',
    headers: { origin: 'https://untrusted.example' },
    body: {
      fullName: 'Untrusted Origin',
      email: 'untrusted@example.test',
      password: 'Secure-Student-Password-2026',
    },
  })
  assert.equal(invalidOrigin.response.status, 403)
})

test('student activities, quiz scoring, coding submissions, and interviews persist', async () => {
  const dashboard = await request('/api/capstone/dashboard', { cookie: studentCookie })
  assert.equal(dashboard.response.status, 200)
  assert.ok(dashboard.data.data.dailyActivities.length > 0)
  assert.equal(dashboard.data.data.student.email, 'learner.one@example.test')

  const activities = await request('/api/capstone/activities', { cookie: studentCookie })
  assert.equal(activities.response.status, 200)
  const activityId = activities.data.data[0].id
  const completion = await request(`/api/capstone/activities/${activityId}/complete`, {
    method: 'POST',
    cookie: studentCookie,
  })
  assert.equal(completion.response.status, 200)
  assert.equal(completion.data.data.newlyCompleted, true)
  assert.equal(database.prepare(
    "SELECT SUM(points) AS total FROM point_transactions WHERE student_id = ? AND source_type = 'learning_activity'",
  ).get(student.id).total, 10)
  const repeatedCompletion = await request(`/api/capstone/activities/${activityId}/complete`, {
    method: 'POST',
    cookie: studentCookie,
  })
  assert.equal(repeatedCompletion.response.status, 200)
  assert.equal(repeatedCompletion.data.data.newlyCompleted, false)
  assert.equal(database.prepare(
    'SELECT COUNT(*) AS count FROM learning_progress WHERE student_id = ? AND activity_id = ?',
  ).get(student.id, activityId).count, 1)

  const questions = await request('/api/quizzes/1/questions', { cookie: studentCookie })
  assert.equal(questions.response.status, 200)
  assert.ok(questions.data.data.length > 0)
  const answers = questions.data.data.map((question, index) => {
    const choices = database.prepare(
      'SELECT id, is_correct FROM quiz_choices WHERE question_id = ? ORDER BY id',
    ).all(question.id)
    const correctChoice = choices.find(choice => choice.is_correct)
    const wrongChoice = choices.find(choice => !choice.is_correct)
    assert.ok(correctChoice)
    return {
      questionId: question.id,
      choiceId: index === 0 && wrongChoice ? wrongChoice.id : correctChoice.id,
    }
  })
  const quizAttempt = await request('/api/quizzes/1/attempts', {
    method: 'POST',
    cookie: studentCookie,
    body: { answers },
  })
  assert.equal(quizAttempt.response.status, 201)
  assert.equal(quizAttempt.data.data.correctCount, questions.data.data.length - (answers.length > 0 ? 1 : 0))
  const attempt = database.prepare(
    'SELECT id FROM quiz_attempts WHERE student_id = ? AND quiz_id = ? ORDER BY id DESC LIMIT 1',
  ).get(student.id, 1)
  assert.equal(database.prepare(
    'SELECT student_id FROM quiz_attempts WHERE id = ?',
  ).get(attempt.id).student_id, student.id)
  assert.ok(database.prepare(
    'SELECT 1 FROM competency_assessments WHERE student_id = ? AND source_type = ?',
  ).get(student.id, 'quiz_attempt'))

  const challenges = await request('/api/capstone/challenges', { cookie: studentCookie })
  assert.equal(challenges.response.status, 200)
  const challenge = challenges.data.data.challenges[0]
  const codeSubmission = await request(`/api/capstone/challenges/${challenge.id}/submissions`, {
    method: 'POST',
    cookie: studentCookie,
    body: { language: 'javascript', sourceCode: 'function add(a, b) { return a + b }' },
  })
  assert.equal(codeSubmission.response.status, 201)
  assert.equal(codeSubmission.data.data.status, 'pending_review')
  const savedSubmission = database.prepare(
    'SELECT source_code FROM coding_submissions WHERE student_id = ? AND challenge_id = ? ORDER BY id DESC LIMIT 1',
  ).get(student.id, challenge.id)
  assert.equal(savedSubmission.source_code, 'function add(a, b) { return a + b }')

  const scenarios = await request('/api/capstone/interviews/scenarios', { cookie: studentCookie })
  assert.equal(scenarios.response.status, 200)
  const interview = await request('/api/capstone/interviews', {
    method: 'POST',
    cookie: studentCookie,
    body: { scenarioId: scenarios.data.data[0].id },
  })
  assert.equal(interview.response.status, 201)
  const responseSaved = await request(`/api/capstone/interviews/${interview.data.data.id}/response`, {
    method: 'PUT',
    cookie: studentCookie,
    body: {
      response: 'I would explain the problem, identify likely causes, and verify a fix with tests.',
    },
  })
  assert.equal(responseSaved.response.status, 200)
  const interviewSubmitted = await request(`/api/capstone/interviews/${interview.data.data.id}/submit`, {
    method: 'POST',
    cookie: studentCookie,
  })
  assert.equal(interviewSubmitted.response.status, 200)
  assert.equal(interviewSubmitted.data.data.status, 'submitted')
  assert.equal(database.prepare(
    'SELECT student_id FROM interview_sessions WHERE id = ?',
  ).get(interview.data.data.id).student_id, student.id)

  const otherStudentRead = await request(`/api/capstone/interviews/${interview.data.data.id}`, {
    cookie: secondStudentCookie,
  })
  assert.equal(otherStudentRead.response.status, 404)

  const refreshedDashboard = await request('/api/capstone/dashboard', { cookie: studentCookie })
  assert.equal(refreshedDashboard.response.status, 200)
  assert.ok(refreshedDashboard.data.data.statistics.points >= 10)
})

test('admin and cohort instructor permissions, management, and review workflows', async () => {
  const createdInstructor = await request('/api/admin/instructors', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      fullName: 'Test Instructor',
      email: 'instructor@example.test',
      password: 'Secure-Instructor-Password-2026',
    },
  })
  assert.equal(createdInstructor.response.status, 201)
  assert.equal(createdInstructor.data.data.role, 'instructor')
  const instructorLogin = await login('instructor@example.test', 'Secure-Instructor-Password-2026')
  assert.equal(instructorLogin.response.status, 200)
  const instructorCookie = instructorLogin.cookie

  const deniedAdminCreation = await request('/api/admin/instructors', {
    method: 'POST',
    cookie: studentCookie,
    body: {
      fullName: 'Forged Instructor',
      email: 'forged@example.test',
      password: 'Secure-Instructor-Password-2026',
    },
  })
  assert.equal(deniedAdminCreation.response.status, 403)
  const deniedInstructorDashboard = await request('/api/instructor/dashboard', {
    cookie: studentCookie,
  })
  assert.equal(deniedInstructorDashboard.response.status, 403)
  const deniedStudentManagement = await request('/api/instructor/students', {
    cookie: studentCookie,
  })
  assert.equal(deniedStudentManagement.response.status, 403)
  const deniedAdminApi = await request('/api/admin/instructors', {
    cookie: instructorCookie,
  })
  assert.equal(deniedAdminApi.response.status, 403)

  const cohort = await request('/api/instructor/cohorts', {
    method: 'POST',
    cookie: instructorCookie,
    body: { name: 'Spring IT Cohort', description: 'Capstone integration test group' },
  })
  assert.equal(cohort.response.status, 201)
  const cohortId = cohort.data.data.id
  const membership = await request(`/api/instructor/cohorts/${cohortId}/students`, {
    method: 'POST',
    cookie: instructorCookie,
    body: { studentId: secondStudent.id },
  })
  assert.equal(membership.response.status, 201)
  const students = await request('/api/instructor/students', { cookie: instructorCookie })
  assert.equal(students.response.status, 200)
  assert.deepEqual(students.data.data.map(item => item.id), [secondStudent.id])
  const unauthorizedStudentDetail = await request(`/api/instructor/students/${student.id}`, {
    cookie: instructorCookie,
  })
  assert.equal(unauthorizedStudentDetail.response.status, 404)

  const course = await request('/api/courses', {
    method: 'POST',
    cookie: instructorCookie,
    body: { title: 'Instructor Test Course', description: 'A temporary test course' },
  })
  assert.equal(course.response.status, 201)
  const courseId = course.data.data.id
  const updatedCourse = await request(`/api/courses/${courseId}`, {
    method: 'PUT',
    cookie: instructorCookie,
    body: { title: 'Updated Instructor Test Course', description: 'Updated course description' },
  })
  assert.equal(updatedCourse.response.status, 200)
  const lesson = await request('/api/lessons', {
    method: 'POST',
    cookie: instructorCookie,
    body: { courseId, title: 'Test lesson', content: 'Test lesson content' },
  })
  assert.equal(lesson.response.status, 201)
  const deletedCourse = await request(`/api/courses/${courseId}`, {
    method: 'DELETE',
    cookie: instructorCookie,
  })
  assert.equal(deletedCourse.response.status, 204)

  const competencies = await request('/api/instructor/competencies', { cookie: instructorCookie })
  const competencyId = competencies.data.data[0].id
  const activity = await request('/api/instructor/activities', {
    method: 'POST',
    cookie: instructorCookie,
    body: {
      title: 'Instructor-created activity',
      description: 'Complete this practical activity to show a database skill.',
      summary: 'Practice a database skill using an applied example.',
      content: 'Review the schema, identify appropriate keys, and explain how referential integrity protects stored records.',
      category: 'database',
      difficulty: 'beginner',
      estimatedMinutes: 10,
      points: 15,
      durationMinutes: 10,
      competencyIds: [competencyId],
    },
  })
  assert.equal(activity.response.status, 201)
  const updatedActivity = await request(`/api/instructor/activities/${activity.data.data.id}`, {
    method: 'PUT',
    cookie: instructorCookie,
    body: { title: 'Updated instructor-created activity' },
  })
  assert.equal(updatedActivity.response.status, 200)
  const assignment = await request('/api/instructor/assignments', {
    method: 'POST',
    cookie: instructorCookie,
    body: {
      cohortId,
      type: 'activity',
      resourceId: activity.data.data.id,
      title: 'Assigned activity',
    },
  })
  assert.equal(assignment.response.status, 201)
  const studentAssignments = await request('/api/capstone/assignments', {
    cookie: secondStudentCookie,
  })
  assert.equal(studentAssignments.response.status, 200)
  assert.ok(studentAssignments.data.data.some(item => item.resourceId === activity.data.data.id))
  assert.ok(studentAssignments.data.data.some(item => item.resourceTitle === updatedActivity.data.data.title))

  const challenges = await request('/api/capstone/challenges', { cookie: secondStudentCookie })
  const challengeId = challenges.data.data.challenges[0].id
  const submittedCode = await request(`/api/capstone/challenges/${challengeId}/submissions`, {
    method: 'POST',
    cookie: secondStudentCookie,
    body: { language: 'javascript', sourceCode: 'function multiply(a, b) { return a * b }' },
  })
  assert.equal(submittedCode.response.status, 201)
  assert.equal(submittedCode.data.data.status, 'pending_review')
  const codeSubmissionId = database.prepare(
    'SELECT id FROM coding_submissions WHERE student_id = ? AND challenge_id = ? ORDER BY id DESC LIMIT 1',
  ).get(secondStudent.id, challengeId).id
  const pendingReviews = await request('/api/instructor/reviews/code', { cookie: instructorCookie })
  assert.equal(pendingReviews.response.status, 200)
  assert.ok(pendingReviews.data.data.some(item => item.id === codeSubmissionId))
  const reviewedCode = await request(`/api/instructor/reviews/code/${codeSubmissionId}`, {
    method: 'POST',
    cookie: instructorCookie,
    body: { score: 85, feedback: 'Clear implementation; add edge-case tests before final submission.' },
  })
  assert.equal(reviewedCode.response.status, 200)
  assert.equal(reviewedCode.data.data.status, 'evaluated')
  database.prepare("UPDATE coding_submissions SET status = 'runner_error' WHERE id = ?").run(codeSubmissionId)
  const runnerErrorReviews = await request('/api/instructor/reviews/code', { cookie: instructorCookie })
  assert.ok(runnerErrorReviews.data.data.some(item => item.id === codeSubmissionId))
  const recoveredReview = await request(`/api/instructor/reviews/code/${codeSubmissionId}`, {
    method: 'POST',
    cookie: instructorCookie,
    body: { score: 85, feedback: 'The runner was unavailable; the instructor review is now saved.' },
  })
  assert.equal(recoveredReview.response.status, 200)

  const scenarios = await request('/api/capstone/interviews/scenarios', { cookie: secondStudentCookie })
  const session = await request('/api/capstone/interviews', {
    method: 'POST',
    cookie: secondStudentCookie,
    body: { scenarioId: scenarios.data.data[0].id },
  })
  const savedResponse = await request(`/api/capstone/interviews/${session.data.data.id}/response`, {
    method: 'PUT',
    cookie: secondStudentCookie,
    body: {
      response: 'I would gather requirements, communicate trade-offs, and verify the outcome.',
    },
  })
  assert.equal(savedResponse.response.status, 200)
  const submittedInterview = await request(`/api/capstone/interviews/${session.data.data.id}/submit`, {
    method: 'POST',
    cookie: secondStudentCookie,
  })
  assert.equal(submittedInterview.response.status, 200)
  const interviewReviews = await request('/api/instructor/reviews/interviews', {
    cookie: instructorCookie,
  })
  assert.ok(interviewReviews.data.data.some(item => item.id === session.data.data.id))
  const interviewReview = await request(`/api/instructor/reviews/interviews/${session.data.data.id}`, {
    method: 'POST',
    cookie: instructorCookie,
    body: {
      score: 90,
      feedback: 'Strong structured response with an appropriate validation approach.',
      rubric: { relevance: 5, clarity: 4, evidence: 4, communication: 5 },
    },
  })
  assert.equal(interviewReview.response.status, 200)
  assert.equal(interviewReview.data.data.status, 'reviewed')

  const reports = await request(`/api/instructor/students/${secondStudent.id}`, {
    cookie: instructorCookie,
  })
  assert.equal(reports.response.status, 200)
  assert.ok(Array.isArray(reports.data.data.competencies))
})

test('AI is clearly unavailable without credentials and logout revokes the session', async () => {
  const aiStatus = await request('/api/ai/status', { cookie: studentCookie })
  assert.equal(aiStatus.response.status, 200)
  assert.equal(aiStatus.data.data.configured, false)
  const aiGeneration = await request('/api/ai/recommendations', {
    method: 'POST',
    cookie: studentCookie,
  })
  assert.equal(aiGeneration.response.status, 503)

  const logout = await request('/api/auth/logout', {
    method: 'POST',
    cookie: studentCookie,
  })
  assert.equal(logout.response.status, 200)
  const afterLogout = await request('/api/auth/me', { cookie: studentCookie })
  assert.equal(afterLogout.response.status, 200)
  assert.equal(afterLogout.data.data.user, null)
  const protectedAfterLogout = await request('/api/capstone/dashboard', { cookie: studentCookie })
  assert.equal(protectedAfterLogout.response.status, 401)

  const secondStudentLogin = await login('learner.two@example.test')
  assert.equal(secondStudentLogin.response.status, 200)
  assert.equal(secondStudentLogin.data.data.user.role, 'student')
})
