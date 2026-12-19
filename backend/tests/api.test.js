import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { after, before, test } from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const temporaryDirectory = await mkdtemp(join(tmpdir(), 'student-learning-api-'))
process.env.DATABASE_FILE = join(temporaryDirectory, 'integration.sqlite')
process.env.AI_PROVIDER = ''
process.env.AI_API_KEY = ''
process.env.CODE_RUNNER_URL = ''
process.env.CODE_RUNNER_TOKEN = ''

const { app } = await import('../src/app.js')
const { database } = await import('../src/config/database.js')
const { createAdminAccount, createInstructorAccount } = await import('../src/auth/service.js')
let server
let baseUrl
let sessionCookie
let testStudent
let instructorCookie

before(async () => {
  server = app.listen(0, '127.0.0.1')
  await new Promise(resolve => server.once('listening', resolve))
  baseUrl = `http://127.0.0.1:${server.address().port}/api`
  const registration = await fetch(`${baseUrl}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'Integration Test Student',
      email: 'integration.student@example.test',
      password: 'Secure-Student-Password-2026',
    }),
  })
  assert.equal(registration.status, 201)
  testStudent = (await registration.json()).data.user
  sessionCookie = registration.headers.get('set-cookie').split(';')[0]
  await createInstructorAccount({
    fullName: 'Test Instructor',
    email: 'setup.instructor@example.test',
    password: 'Secure-Instructor-Password-2026',
  })
  const instructorLogin = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'setup.instructor@example.test',
      password: 'Secure-Instructor-Password-2026',
    }),
  })
  instructorCookie = instructorLogin.headers.get('set-cookie').split(';')[0]
})

after(async () => {
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  database.close()
  await rm(temporaryDirectory, { recursive: true, force: true })
})

async function request(path, options) {
  const { headers = {}, ...requestOptions } = options || {}
  const response = await fetch(`${baseUrl}${path}`, {
    ...requestOptions,
    headers: {
      'Content-Type': 'application/json',
      Cookie: sessionCookie,
      ...headers,
    },
  })
  return { response, body: response.status === 204 ? null : await response.json() }
}

function instructorRequest(path, options = {}) {
  return request(path, {
    ...options,
    headers: { ...(options.headers || {}), Cookie: instructorCookie },
  })
}

test('health and seeded records are available from SQLite', async () => {
  const health = await request('/health')
  assert.equal(health.response.status, 200)
  assert.equal(health.body.data.database, 'connected')

  const rootResponse = await fetch(baseUrl.replace(/\/api$/, '/'))
  const rootBody = await rootResponse.json()
  assert.equal(rootResponse.status, 404)
  assert.match(rootBody.error.message, /Route not found/)

  const courses = await request('/courses')
  const lessons = await request('/lessons')
  const quizzes = await request('/quizzes')
  assert.equal(courses.body.data.length, 3)
  assert.equal(lessons.body.data.length, 6)
  assert.equal(quizzes.body.data.length, 3)

  const dashboard = await request('/dashboard')
  assert.equal(dashboard.response.status, 200)
  assert.equal(dashboard.body.data.statistics.courses, 3)
  assert.equal(dashboard.body.data.statistics.lessonsTotal, 6)

  const progress = await request('/progress')
  assert.equal(progress.body.data.averageScore, 0)
})

test('server refuses non-loopback HOST configuration', () => {
  const serverPath = fileURLToPath(new URL('../src/server.js', import.meta.url))
  const result = spawnSync(process.execPath, [serverPath], {
    env: {
      ...process.env,
      HOST: '0.0.0.0',
      PORT: '4001',
      DATABASE_FILE: join(temporaryDirectory, 'host-guard.sqlite'),
    },
    encoding: 'utf8',
    timeout: 5000,
    windowsHide: true,
  })

  assert.equal(result.error, undefined)
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /HOST must be 127\.0\.0\.1/)
})

test('student profile can be retrieved and updated with validated fields', async () => {
  const updated = await request('/student', {
    method: 'PUT',
    body: JSON.stringify({ fullName: 'Test Student', email: 'test.student@example.com' }),
  })
  assert.equal(updated.response.status, 200)
  assert.equal(updated.body.data.fullName, 'Test Student')

  const retrieved = await request('/student')
  assert.equal(retrieved.body.data.email, 'test.student@example.com')

  const restored = await request('/student', {
    method: 'PUT',
    body: JSON.stringify({
      fullName: 'Integration Test Student',
      email: 'integration.student@example.test',
    }),
  })
  assert.equal(restored.body.data.fullName, 'Integration Test Student')
})

test('courses and lessons support create, update, completion, delete, and progress reads', async () => {
  const createdCourse = await instructorRequest('/courses', {
    method: 'POST',
    body: JSON.stringify({ title: 'API test course', description: 'temporary', category: 'Testing' }),
  })
  assert.equal(createdCourse.response.status, 201)
  const courseId = createdCourse.body.data.id
  const retrievedCourse = await request(`/courses/${courseId}`)
  assert.equal(retrievedCourse.body.data.title, 'API test course')
  const courseLessonsBeforeAdd = await request(`/courses/${courseId}/lessons`)
  assert.deepEqual(courseLessonsBeforeAdd.body.data, [])

  const updatedCourse = await instructorRequest(`/courses/${courseId}`, {
    method: 'PUT',
    body: JSON.stringify({ title: 'Updated API test course' }),
  })
  assert.equal(updatedCourse.body.data.title, 'Updated API test course')

  const createdLesson = await instructorRequest('/lessons', {
    method: 'POST',
    body: JSON.stringify({ courseId, title: 'API test lesson', duration: '5 min' }),
  })
  assert.equal(createdLesson.response.status, 201)
  const lessonId = createdLesson.body.data.id
  const retrievedLesson = await request(`/lessons/${lessonId}`)
  assert.equal(retrievedLesson.body.data.title, 'API test lesson')
  const courseLessonsAfterAdd = await request(`/courses/${courseId}/lessons`)
  assert.equal(courseLessonsAfterAdd.body.data.length, 1)

  const updatedLesson = await instructorRequest(`/lessons/${lessonId}`, {
    method: 'PUT',
    body: JSON.stringify({ title: 'Updated API test lesson' }),
  })
  assert.equal(updatedLesson.body.data.title, 'Updated API test lesson')

  const markedComplete = await request(`/lessons/${lessonId}/progress`, {
    method: 'PUT',
    body: JSON.stringify({ completed: true }),
  })
  assert.equal(markedComplete.body.data.completed, true)

  const progress = await request('/progress')
  assert.ok(progress.body.data.courses.find(course => course.id === courseId).progress === 100)

  const markedIncomplete = await request(`/lessons/${lessonId}/progress`, {
    method: 'PUT',
    body: JSON.stringify({ completed: false }),
  })
  assert.equal(markedIncomplete.body.data.completed, false)
  assert.equal((await request('/progress')).body.data.courses.find(course => course.id === courseId).progress, 0)

  const deletedLesson = await instructorRequest(`/lessons/${lessonId}`, { method: 'DELETE' })
  assert.equal(deletedLesson.response.status, 204)
  const deletedCourse = await instructorRequest(`/courses/${courseId}`, { method: 'DELETE' })
  assert.equal(deletedCourse.response.status, 204)
  const missingCourse = await request(`/courses/${courseId}`)
  assert.equal(missingCourse.response.status, 404)
})

test('quiz submissions are calculated, persisted, and reject incomplete answers', async () => {
  const questionResponse = await request('/quizzes/1/questions')
  const questions = questionResponse.body.data
  assert.equal(questions.length, 3)
  assert.equal(Object.hasOwn(questions[0].choices[0], 'is_correct'), false)

  const incomplete = await request('/quizzes/1/attempts', {
    method: 'POST',
    body: JSON.stringify({ answers: [] }),
  })
  assert.equal(incomplete.response.status, 400)

  const answers = questions.map(question => {
    const correctChoice = question.choices.find(choice => {
      const correctId = database.prepare(
        'SELECT id FROM quiz_choices WHERE question_id = ? AND is_correct = 1',
      ).get(question.id).id
      return choice.id === correctId
    })
    return { questionId: question.id, choiceId: correctChoice.id }
  })
  const submitted = await request('/quizzes/1/attempts', {
    method: 'POST',
    body: JSON.stringify({ answers }),
  })
  assert.equal(submitted.response.status, 201)
  assert.equal(submitted.body.data.score, 100)
  assert.equal(submitted.body.data.answers.length, questions.length)
  assert.equal(submitted.body.data.answers[0].isCorrect, true)
  assert.equal(submitted.body.data.answers[0].selectedAnswer, submitted.body.data.answers[0].correctAnswer)

  const incorrectAnswers = [...answers]
  const firstQuestion = questions[0]
  const correctChoiceId = answers[0].choiceId
  const incorrectChoice = firstQuestion.choices.find(choice => choice.id !== correctChoiceId)
  incorrectAnswers[0] = { questionId: firstQuestion.id, choiceId: incorrectChoice.id }
  const recalculated = await request('/quizzes/1/attempts', {
    method: 'POST',
    body: JSON.stringify({ answers: incorrectAnswers }),
  })
  assert.equal(recalculated.body.data.score, 67)
  assert.equal(recalculated.body.data.answers[0].isCorrect, false)
  assert.notEqual(recalculated.body.data.answers[0].selectedAnswer, recalculated.body.data.answers[0].correctAnswer)
  assert.equal((await request('/quizzes')).body.data.find(quiz => quiz.id === 1).score, 67)

  const savedProgress = await request('/progress')
  assert.ok(savedProgress.body.data.attempts.some(attempt => attempt.quizId === 1 && attempt.score === 100))
  assert.equal(savedProgress.body.data.averageScore, 67)
})

test('invalid course input returns a validation error', async () => {
  const invalid = await instructorRequest('/courses', {
    method: 'POST',
    body: JSON.stringify({ title: 'x' }),
  })
  assert.equal(invalid.response.status, 400)
  assert.equal(invalid.body.error.message, 'Request validation failed.')
})

test('learning materials can be created, updated, retrieved, and deleted', async () => {
  const unsafeUrl = await instructorRequest('/materials', {
    method: 'POST',
    body: JSON.stringify({
      lessonId: 1,
      title: 'Unsafe URL resource',
      type: 'link',
      url: 'javascript:alert(1)',
    }),
  })
  assert.equal(unsafeUrl.response.status, 400)

  const created = await instructorRequest('/materials', {
    method: 'POST',
    body: JSON.stringify({
      lessonId: 1,
      title: 'API test resource',
      type: 'link',
      url: 'https://example.com/learning-resource',
      description: 'temporary integration test resource',
    }),
  })
  assert.equal(created.response.status, 201)
  const materialId = created.body.data.id
  assert.equal(created.body.data.type, 'link')
  const retrieved = await request(`/materials/${materialId}`)
  assert.equal(retrieved.body.data.title, 'API test resource')

  const updated = await instructorRequest(`/materials/${materialId}`, {
    method: 'PUT',
    body: JSON.stringify({ title: 'Updated API test resource' }),
  })
  assert.equal(updated.body.data.title, 'Updated API test resource')

  const listing = await request('/materials')
  assert.ok(listing.body.data.some(material => material.id === materialId))

  const deleted = await instructorRequest(`/materials/${materialId}`, { method: 'DELETE' })
  assert.equal(deleted.response.status, 204)
})

test('student accounts use hashed credentials and cannot promote their own role', async () => {
  const user = database.prepare(
    'SELECT role, password_hash FROM users WHERE id = ?',
  ).get(testStudent.id)
  assert.equal(user.role, 'student')
  assert.match(user.password_hash, /^scrypt\$/)
  assert.notEqual(user.password_hash, 'Secure-Student-Password-2026')

  const savedSession = database.prepare(
    'SELECT token_hash FROM sessions WHERE user_id = ?',
  ).get(testStudent.id)
  assert.match(savedSession.token_hash, /^[a-f0-9]{64}$/)
  assert.notEqual(savedSession.token_hash, sessionCookie.split('=')[1])

  const forgedRegistration = await request('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      fullName: 'Second Student',
      email: 'second.student@example.test',
      password: 'Secure-Student-Password-2026',
      role: 'admin',
    }),
  })
  assert.equal(forgedRegistration.response.status, 201)
  assert.equal(forgedRegistration.body.data.user.role, 'student')

  const duplicate = await request('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      fullName: 'Legacy Account Claim',
      email: 'missy@example.com',
      password: 'Secure-Student-Password-2026',
    }),
  })
  assert.equal(duplicate.response.status, 409)

  const invalidCredentials = await request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: 'integration.student@example.test',
      password: 'wrong-password',
    }),
  })
  assert.equal(invalidCredentials.response.status, 401)
})

test('student activities and quiz submissions award points and save records by owner', async () => {
  const dashboard = await request('/capstone/dashboard')
  assert.equal(dashboard.response.status, 200)
  assert.ok(dashboard.body.data.dailyActivities.length > 0)
  assert.equal(dashboard.body.data.student.email, 'integration.student@example.test')

  const activities = await request('/capstone/activities')
  assert.ok(activities.body.data.length > 0)
  const activityId = activities.body.data[0].id
  const completion = await request(`/capstone/activities/${activityId}/complete`, {
    method: 'POST',
    body: JSON.stringify({}),
  })
  assert.equal(completion.response.status, 200)
  assert.equal(completion.body.data.newlyCompleted, true)
  const repeat = await request(`/capstone/activities/${activityId}/complete`, {
    method: 'POST',
    body: JSON.stringify({}),
  })
  assert.equal(repeat.body.data.newlyCompleted, false)
  assert.equal(database.prepare(`
    SELECT SUM(points) AS total FROM point_transactions
    WHERE student_id = ? AND source_type = 'learning_activity'
  `).get(testStudent.id).total, 10)

  const questions = await request('/quizzes/1/questions')
  const answers = questions.body.data.map((question, index) => {
    const choices = database.prepare(
      'SELECT id, is_correct FROM quiz_choices WHERE question_id = ? ORDER BY id',
    ).all(question.id)
    const choice = choices.find(item => index === 0 ? !item.is_correct : item.is_correct)
    return { questionId: question.id, choiceId: choice.id }
  })
  const attempt = await request('/quizzes/1/attempts', {
    method: 'POST',
    body: JSON.stringify({ answers }),
  })
  assert.equal(attempt.response.status, 201)
  assert.equal(attempt.body.data.correctCount, questions.body.data.length - 1)
  const savedAttempt = database.prepare(
    'SELECT id, student_id FROM quiz_attempts WHERE quiz_id = 1 ORDER BY id DESC LIMIT 1',
  ).get()
  assert.equal(savedAttempt.student_id, testStudent.id)
  assert.equal(database.prepare(
    'SELECT COUNT(*) AS count FROM quiz_answers WHERE attempt_id = ?',
  ).get(savedAttempt.id).count, questions.body.data.length)

  const progress = await request('/progress')
  assert.ok(progress.body.data.attempts.some(item => item.id === savedAttempt.id))
  const leaderboard = await request('/capstone/leaderboard')
  assert.equal(leaderboard.response.status, 200)
  assert.ok(leaderboard.body.data.length > 0)
  assert.equal(Object.hasOwn(leaderboard.body.data[0], 'id'), false)
})

test('coding and interview submissions stay private until cohort instructor review', async () => {
  const admin = await createAdminAccount({
    fullName: 'Integration Admin',
    email: 'integration.admin@example.test',
    password: 'Secure-Admin-Password-2026',
  })
  assert.equal(admin.role, 'admin')
  const adminLogin = await request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: 'integration.admin@example.test',
      password: 'Secure-Admin-Password-2026',
    }),
  })
  const adminCookie = adminLogin.response.headers.get('set-cookie').split(';')[0]
  const instructor = await request('/admin/instructors', {
    method: 'POST',
    headers: { Cookie: adminCookie },
    body: JSON.stringify({
      fullName: 'Integration Instructor',
      email: 'integration.instructor@example.test',
      password: 'Secure-Instructor-Password-2026',
    }),
  })
  assert.equal(instructor.response.status, 201)
  assert.equal(instructor.body.data.role, 'instructor')
  const instructorLogin = await request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: 'integration.instructor@example.test',
      password: 'Secure-Instructor-Password-2026',
    }),
  })
  const instructorCookie = instructorLogin.response.headers.get('set-cookie').split(';')[0]
  const instructorRequest = (path, options = {}) => request(path, {
    ...options,
    headers: { ...(options.headers || {}), Cookie: instructorCookie },
  })

  const forbiddenStudentView = await request('/instructor/students')
  assert.equal(forbiddenStudentView.response.status, 403)
  const forbiddenAdminView = await instructorRequest('/admin/instructors')
  assert.equal(forbiddenAdminView.response.status, 403)

  const cohort = await instructorRequest('/instructor/cohorts', {
    method: 'POST',
    body: JSON.stringify({ name: 'Integration Cohort', description: 'Testing access boundaries' }),
  })
  assert.equal(cohort.response.status, 201)
  const secondStudent = database.prepare(
    "SELECT id FROM users WHERE email = 'second.student@example.test'",
  ).get()
  const membership = await instructorRequest(`/instructor/cohorts/${cohort.body.data.id}/students`, {
    method: 'POST',
    body: JSON.stringify({ studentId: secondStudent.id }),
  })
  assert.equal(membership.response.status, 201)
  const competencies = await instructorRequest('/instructor/competencies')
  const competencyId = competencies.body.data[0].id
  const activityInput = {
    title: 'Editable integration activity',
    summary: 'A practical activity for instructor edit testing.',
    content: 'Describe a safe input validation approach and check a representative edge case.',
    category: 'Programming',
    difficulty: 'beginner',
    durationMinutes: 8,
    status: 'published',
    competencyIds: [competencyId],
  }
  const createdActivity = await instructorRequest('/instructor/activities', {
    method: 'POST',
    body: JSON.stringify(activityInput),
  })
  assert.equal(createdActivity.response.status, 201)
  const managedActivities = await instructorRequest('/instructor/activities')
  assert.deepEqual(managedActivities.body.data.find(item => item.id === createdActivity.body.data.id).competencyIds, [competencyId])
  const updatedActivity = await instructorRequest(`/instructor/activities/${createdActivity.body.data.id}`, {
    method: 'PUT',
    body: JSON.stringify({ content: 'Updated: validate expected values and edge cases before storing input.' }),
  })
  assert.equal(updatedActivity.body.data.title, activityInput.title)
  assert.equal(database.prepare('SELECT content FROM learning_activities WHERE id = ?')
    .get(createdActivity.body.data.id).content, 'Updated: validate expected values and edge cases before storing input.')
  const createdAssignment = await instructorRequest('/instructor/assignments', {
    method: 'POST',
    body: JSON.stringify({
      cohortId: cohort.body.data.id,
      type: 'activity',
      resourceId: createdActivity.body.data.id,
      title: 'Editable integration assignment',
      instructions: 'Complete and submit the activity.',
    }),
  })
  assert.equal(createdAssignment.response.status, 201)
  const updatedAssignment = await instructorRequest(`/instructor/assignments/${createdAssignment.body.data.id}`, {
    method: 'PUT',
    body: JSON.stringify({ title: 'Updated integration assignment', instructions: 'Save the activity completion.' }),
  })
  assert.equal(updatedAssignment.body.data.title, 'Updated integration assignment')

  const quizInput = {
    courseId: 1,
    title: 'Editable integration quiz',
    difficulty: 'beginner',
    status: 'published',
    competencyIds: [competencyId],
    questions: [{
      text: 'Which value is a boolean?',
      choices: ['true', '[]', '{}', 'null'],
      correctIndex: 0,
      explanation: 'Boolean values are true or false.',
    }],
  }
  const createdQuiz = await instructorRequest('/instructor/quizzes', {
    method: 'POST',
    body: JSON.stringify(quizInput),
  })
  assert.equal(createdQuiz.response.status, 201)
  const managedQuizzes = await instructorRequest('/instructor/quizzes')
  const quizForEdit = managedQuizzes.body.data.find(item => item.id === createdQuiz.body.data.id)
  assert.equal(quizForEdit.questions[0].choices[quizForEdit.questions[0].correctIndex], 'true')
  assert.deepEqual(quizForEdit.competencyIds, [competencyId])
  const updatedQuiz = await instructorRequest(`/instructor/quizzes/${createdQuiz.body.data.id}`, {
    method: 'PUT',
    body: JSON.stringify({ ...quizInput, title: 'Updated integration quiz' }),
  })
  assert.equal(updatedQuiz.body.data.title, 'Updated integration quiz')

  const challengeInput = {
    title: 'Test JSON input challenge',
    description: 'Exercise a small function with explicit JSON test input.',
    instructions: 'Implement the requested function and return the expected value.',
    difficulty: 'beginner',
    language: 'javascript',
    points: 10,
    status: 'published',
    competencyIds: [competencyId],
    testCases: [{ input: '[3,4]', expectedOutput: '7', hidden: false }],
  }
  const managedChallenge = await instructorRequest('/instructor/challenges', {
    method: 'POST',
    body: JSON.stringify(challengeInput),
  })
  assert.equal(managedChallenge.response.status, 201)
  assert.equal(database.prepare(
    'SELECT input_json FROM coding_test_cases WHERE challenge_id = ?',
  ).get(managedChallenge.body.data.id).input_json, '[3,4]')
  const managedChallenges = await instructorRequest('/instructor/challenges')
  const challengeForEdit = managedChallenges.body.data.find(item => item.id === managedChallenge.body.data.id)
  assert.deepEqual(challengeForEdit.competencyIds, [competencyId])
  assert.equal(challengeForEdit.testCases[0].input, '[3,4]')
  const updatedChallengeInput = { ...challengeInput, title: 'Updated test JSON input challenge' }
  const updatedChallenge = await instructorRequest(`/instructor/challenges/${managedChallenge.body.data.id}`, {
    method: 'PUT',
    body: JSON.stringify(updatedChallengeInput),
  })
  assert.equal(updatedChallenge.body.data.title, updatedChallengeInput.title)
  const invalidTestInput = await instructorRequest('/instructor/challenges', {
    method: 'POST',
    body: JSON.stringify({
      ...challengeInput,
      title: 'Invalid JSON input challenge',
      testCases: [{ input: 'not json', expectedOutput: '', hidden: false }],
    }),
  })
  assert.equal(invalidTestInput.response.status, 400)
  const scopedStudents = await instructorRequest('/instructor/students')
  assert.deepEqual(scopedStudents.body.data.map(item => item.id), [secondStudent.id])
  const forbiddenStudentRecord = await instructorRequest(`/instructor/students/${testStudent.id}`)
  assert.equal(forbiddenStudentRecord.response.status, 404)

  const secondStudentLogin = await request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: 'second.student@example.test',
      password: 'Secure-Student-Password-2026',
    }),
  })
  const secondStudentCookie = secondStudentLogin.response.headers.get('set-cookie').split(';')[0]
  const secondStudentRequest = (path, options = {}) => request(path, {
    ...options,
    headers: { ...(options.headers || {}), Cookie: secondStudentCookie },
  })
  const challenges = await secondStudentRequest('/capstone/challenges')
  const challengeId = managedChallenge.body.data.id
  assert.ok(challenges.body.data.challenges.some(item => item.id === challengeId))
  const submission = await secondStudentRequest(`/capstone/challenges/${challengeId}/submissions`, {
    method: 'POST',
    body: JSON.stringify({
      language: 'javascript',
      sourceCode: 'function add(a, b) { return a + b }',
    }),
  })
  assert.equal(submission.response.status, 201)
  assert.equal(submission.body.data.status, 'pending_review')
  const lockedChallengeUpdate = await instructorRequest(`/instructor/challenges/${managedChallenge.body.data.id}`, {
    method: 'PUT',
    body: JSON.stringify(updatedChallengeInput),
  })
  assert.equal(lockedChallengeUpdate.response.status, 409)
  const submissionId = database.prepare(
    'SELECT id FROM coding_submissions WHERE student_id = ? AND challenge_id = ?',
  ).get(secondStudent.id, challengeId).id

  const reviews = await instructorRequest('/instructor/reviews/code')
  assert.ok(reviews.body.data.some(item => item.id === submissionId))
  const review = await instructorRequest(`/instructor/reviews/code/${submissionId}`, {
    method: 'POST',
    body: JSON.stringify({
      score: 85,
      feedback: 'Clear implementation; add edge-case tests before final submission.',
    }),
  })
  assert.equal(review.response.status, 200)
  assert.equal(review.body.data.status, 'evaluated')

  const scenarios = await secondStudentRequest('/capstone/interviews/scenarios')
  const interview = await secondStudentRequest('/capstone/interviews', {
    method: 'POST',
    body: JSON.stringify({ scenarioId: scenarios.body.data[0].id }),
  })
  const responseSaved = await secondStudentRequest(`/capstone/interviews/${interview.body.data.id}/response`, {
    method: 'PUT',
    body: JSON.stringify({
      response: 'I would clarify requirements, explain trade-offs, and verify the outcome with a test.',
    }),
  })
  assert.equal(responseSaved.response.status, 200)
  const submittedInterview = await secondStudentRequest(`/capstone/interviews/${interview.body.data.id}/submit`, {
    method: 'POST',
  })
  assert.equal(submittedInterview.body.data.status, 'submitted')
  const interviewReview = await instructorRequest(`/instructor/reviews/interviews/${interview.body.data.id}`, {
    method: 'POST',
    body: JSON.stringify({
      score: 90,
      feedback: 'Strong structured response with an appropriate validation approach.',
      rubric: { relevance: 5, clarity: 4, evidence: 4, communication: 5 },
    }),
  })
  assert.equal(interviewReview.response.status, 200)
  assert.equal(interviewReview.body.data.status, 'reviewed')
})

test('administrator resets legacy passwords without changing student records', async () => {
  const legacyRegistration = await request('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      fullName: 'Legacy Password Test',
      email: 'legacy.password@example.test',
      password: 'Legacy-Password-Test-2026',
    }),
  })
  assert.equal(legacyRegistration.response.status, 201)
  const legacyStudent = legacyRegistration.body.data.user
  const legacyCookie = legacyRegistration.response.headers.get('set-cookie').split(';')[0]
  database.prepare('INSERT INTO lesson_progress (student_id, lesson_id) VALUES (?, 1)')
    .run(legacyStudent.id)
  database.prepare('UPDATE users SET password_hash = NULL WHERE id = ?').run(legacyStudent.id)

  const unavailableLogin = await request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: 'legacy.password@example.test',
      password: 'Legacy-Password-Test-2026',
    }),
  })
  assert.equal(unavailableLogin.response.status, 401)
  assert.equal(unavailableLogin.body.error.message, 'Email or password is incorrect.')

  const adminLogin = await request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: 'integration.admin@example.test',
      password: 'Secure-Admin-Password-2026',
    }),
  })
  assert.equal(adminLogin.response.status, 200)
  const adminCookie = adminLogin.response.headers.get('set-cookie').split(';')[0]

  const deniedStudentReset = await request(`/admin/users/${legacyStudent.id}/password`, {
    method: 'PATCH',
    headers: { Cookie: legacyCookie },
    body: JSON.stringify({ password: 'New-Legacy-Password-2026' }),
  })
  assert.equal(deniedStudentReset.response.status, 403)

  const reset = await request(`/admin/users/${legacyStudent.id}/password`, {
    method: 'PATCH',
    headers: { Cookie: adminCookie },
    body: JSON.stringify({ password: 'New-Legacy-Password-2026' }),
  })
  assert.equal(reset.response.status, 200)
  assert.deepEqual(reset.body.data, { id: legacyStudent.id, passwordReset: true })
  assert.match(database.prepare('SELECT password_hash FROM users WHERE id = ?')
    .get(legacyStudent.id).password_hash, /^scrypt\$/)
  assert.equal(database.prepare(
    'SELECT COUNT(*) AS count FROM lesson_progress WHERE student_id = ? AND lesson_id = 1',
  ).get(legacyStudent.id).count, 1)
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM sessions WHERE user_id = ?')
    .get(legacyStudent.id).count, 0)
  assert.equal((await request('/capstone/dashboard', {
    headers: { Cookie: legacyCookie },
  })).response.status, 401)

  const oldPasswordLogin = await request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: 'legacy.password@example.test',
      password: 'Legacy-Password-Test-2026',
    }),
  })
  assert.equal(oldPasswordLogin.response.status, 401)
  const newPasswordLogin = await request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: 'legacy.password@example.test',
      password: 'New-Legacy-Password-2026',
    }),
  })
  assert.equal(newPasswordLogin.response.status, 200)

  const selfReset = await request(`/admin/users/${adminLogin.body.data.user.id}/password`, {
    method: 'PATCH',
    headers: { Cookie: adminCookie },
    body: JSON.stringify({ password: 'Another-New-Password-2026' }),
  })
  assert.equal(selfReset.response.status, 409)
})

test('AI status and code runner status are explicit when external services are unconfigured', async () => {
  const aiStatus = await request('/ai/status')
  assert.equal(aiStatus.body.data.configured, false)
  const generated = await request('/ai/recommendations', { method: 'POST' })
  assert.equal(generated.response.status, 503)
  assert.match(generated.body.error.message, /Configure AI_PROVIDER=openai/)
  const runtime = await request('/capstone/runtime-status')
  assert.equal(runtime.body.data.codeRunner.configured, false)
})

test('logout revokes the authenticated session', async () => {
  const loggedOut = await request('/auth/logout', { method: 'POST' })
  assert.equal(loggedOut.response.status, 200)
  const currentSession = await request('/auth/me')
  assert.equal(currentSession.response.status, 200)
  assert.equal(currentSession.body.data.user, null)
  const protectedAfterLogout = await request('/dashboard')
  assert.equal(protectedAfterLogout.response.status, 401)
})
