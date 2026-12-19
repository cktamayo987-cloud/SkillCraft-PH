async function request(path, options = {}) {
  const headers = { ...options.headers }
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'
  let response
  try {
    response = await fetch(`/api${path}`, {
      credentials: 'include',
      ...options,
      headers,
    })
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error('Cannot reach the SkillCraft API. Start both services with `npm.cmd run dev` from the project root.')
    }
    throw error
  }

  if (response.status === 204) return null

  let payload
  try {
    payload = await response.json()
  } catch {
    throw new Error(response.ok
      ? 'The server returned an invalid response.'
      : `Request failed (${response.status}).`)
  }
  if (!response.ok) {
    const error = new Error(payload?.error?.message || `Request failed (${response.status}).`)
    error.status = response.status
    throw error
  }
  if (!Object.hasOwn(payload || {}, 'data')) {
    throw new Error('The server response did not include data.')
  }
  return payload.data
}

function jsonBody(method, body) {
  return { method, body: JSON.stringify(body) }
}

export const api = {
  auth: {
    me: () => request('/auth/me'),
    login: credentials => request('/auth/login', jsonBody('POST', credentials)),
    register: account => request('/auth/register', jsonBody('POST', account)),
    logout: () => request('/auth/logout', { method: 'POST' }),
    bootstrapStatus: () => request('/auth/bootstrap-status'),
  },
  dashboard: () => request('/dashboard'),
  profile: () => request('/student'),
  courses: () => request('/courses'),
  lessons: () => request('/lessons'),
  quizzes: () => request('/quizzes'),
  progress: () => request('/progress'),
  createCourse: course => request('/courses', jsonBody('POST', course)),
  updateCourse: (id, course) => request(`/courses/${id}`, jsonBody('PUT', course)),
  deleteCourse: id => request(`/courses/${id}`, { method: 'DELETE' }),
  createLesson: lesson => request('/lessons', jsonBody('POST', lesson)),
  updateLesson: (id, lesson) => request(`/lessons/${id}`, jsonBody('PUT', lesson)),
  deleteLesson: id => request(`/lessons/${id}`, { method: 'DELETE' }),
  updateLessonProgress: (id, completed) => request(
    `/lessons/${id}/progress`,
    jsonBody('PUT', { completed }),
  ),
  quizQuestions: id => request(`/quizzes/${id}/questions`),
  submitQuiz: (id, answers) => request(`/quizzes/${id}/attempts`, jsonBody('POST', { answers })),
  capstone: {
    dashboard: () => request('/capstone/dashboard'),
    activities: () => request('/capstone/activities'),
    dailyActivities: () => request('/capstone/activities/daily'),
    completeActivity: (id, reflection = '') => request(
      `/capstone/activities/${id}/complete`,
      jsonBody('POST', { reflection }),
    ),
    dailyQuizzes: () => request('/capstone/daily-quizzes'),
    assignments: () => request('/capstone/assignments'),
    competencies: () => request('/capstone/competencies'),
    gamification: () => request('/capstone/gamification'),
    leaderboard: () => request('/capstone/leaderboard'),
    challenges: () => request('/capstone/challenges'),
    challenge: id => request(`/capstone/challenges/${id}`),
    submissions: () => request('/capstone/submissions'),
    submitChallenge: (id, submission) => request(
      `/capstone/challenges/${id}/submissions`,
      jsonBody('POST', submission),
    ),
    interviewScenarios: () => request('/capstone/interviews/scenarios'),
    interviews: () => request('/capstone/interviews'),
    interviewSession: id => request(`/capstone/interviews/${id}`),
    startInterview: scenarioId => request('/capstone/interviews', jsonBody('POST', { scenarioId })),
    saveInterviewResponse: (id, response) => request(
      `/capstone/interviews/${id}/response`,
      jsonBody('PUT', { response }),
    ),
    submitInterview: id => request(`/capstone/interviews/${id}/submit`, jsonBody('POST', {})),
    runtimeStatus: () => request('/capstone/runtime-status'),
    aiRecommendations: () => request('/ai/recommendations', jsonBody('POST', {})),
    aiInterviewFeedback: id => request(`/ai/interviews/${id}/feedback`, jsonBody('POST', {})),
  },
  instructor: {
    dashboard: () => request('/instructor/dashboard'),
    cohorts: () => request('/instructor/cohorts'),
    createCohort: cohort => request('/instructor/cohorts', jsonBody('POST', cohort)),
    addStudentToCohort: (cohortId, studentId) => request(
      `/instructor/cohorts/${cohortId}/students`,
      jsonBody('POST', { studentId }),
    ),
    students: () => request('/instructor/students'),
    competencies: () => request('/instructor/competencies'),
    student: id => request(`/instructor/students/${id}`),
    competencyReport: () => request('/instructor/reports/competency-gaps'),
    assignments: () => request('/instructor/assignments'),
    createAssignment: assignment => request('/instructor/assignments', jsonBody('POST', assignment)),
    updateAssignment: (id, assignment) => request(`/instructor/assignments/${id}`, jsonBody('PUT', assignment)),
    activities: () => request('/instructor/activities'),
    createActivity: activity => request('/instructor/activities', jsonBody('POST', activity)),
    updateActivity: (id, activity) => request(`/instructor/activities/${id}`, jsonBody('PUT', activity)),
    archiveActivity: id => request(`/instructor/activities/${id}`, { method: 'DELETE' }),
    quizzes: () => request('/instructor/quizzes'),
    createQuiz: quiz => request('/instructor/quizzes', jsonBody('POST', quiz)),
    updateQuiz: (id, quiz) => request(`/instructor/quizzes/${id}`, jsonBody('PUT', quiz)),
    archiveQuiz: id => request(`/instructor/quizzes/${id}`, { method: 'DELETE' }),
    challenges: () => request('/instructor/challenges'),
    createChallenge: challenge => request('/instructor/challenges', jsonBody('POST', challenge)),
    updateChallenge: (id, challenge) => request(`/instructor/challenges/${id}`, jsonBody('PUT', challenge)),
    archiveChallenge: id => request(`/instructor/challenges/${id}`, { method: 'DELETE' }),
    codeReviews: () => request('/instructor/reviews/code'),
    reviewCode: (id, review) => request(`/instructor/reviews/code/${id}`, jsonBody('POST', review)),
    interviewReviews: () => request('/instructor/reviews/interviews'),
    reviewInterview: (id, review) => request(`/instructor/reviews/interviews/${id}`, jsonBody('POST', review)),
    generateQuiz: input => request('/ai/quizzes', jsonBody('POST', input)),
    generateChallenge: input => request('/ai/challenges', jsonBody('POST', input)),
    aiStatus: () => request('/ai/status'),
  },
  admin: {
    users: () => request('/admin/users'),
    createInstructor: instructor => request('/admin/instructors', jsonBody('POST', instructor)),
    setUserStatus: (id, active) => request(
      `/admin/users/${id}/status`,
      jsonBody('PATCH', { active }),
    ),
    resetUserPassword: (id, password) => request(
      `/admin/users/${id}/password`,
      jsonBody('PATCH', { password }),
    ),
  },
}
