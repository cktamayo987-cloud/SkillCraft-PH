import { useState } from 'react'
import { api } from './api.js'

function PageHeading({ title, subtitle, action }) {
  return (
    <div className="page-heading skill-heading">
      <div><h1>{title}</h1><p>{subtitle}</p></div>
      {action}
    </div>
  )
}

function Stat({ label, value, detail, tone = 'green' }) {
  return (
    <article className="stat-card skill-stat">
      <div className={`stat-icon ${tone}`}><span aria-hidden="true">{tone === 'blue' ? '◈' : tone === 'orange' ? '✦' : tone === 'purple' ? '◎' : '✓'}</span></div>
      <div><span>{label}</span><strong>{value}</strong>{detail && <small>{detail}</small>}</div>
    </article>
  )
}

function Empty({ children = 'Nothing here yet. Your saved records will appear here.' }) {
  return <div className="empty-state">{children}</div>
}

function Panel({ title, subtitle, children, className = '' }) {
  return (
    <section className={`panel skill-panel ${className}`}>
      {(title || subtitle) && <div className="panel-heading"><div>{title && <h2>{title}</h2>}{subtitle && <p>{subtitle}</p>}</div></div>}
      {children}
    </section>
  )
}

function ActivityCards({ activities, onComplete, busy }) {
  if (!activities.length) return <Empty>No micro-learning activities are assigned yet.</Empty>
  return (
    <div className="skill-card-grid">
      {activities.map(activity => (
        <article className="skill-card" key={`${activity.assignmentId || 'catalog'}-${activity.id}`}>
          <div className="skill-card-top">
            <span className="category-chip">{activity.category || activity.competency}</span>
            <span className="duration-chip">{activity.durationMinutes} min</span>
          </div>
          <h3>{activity.title}</h3>
          <p className="learning-objective"><strong>Learning objective:</strong> {activity.summary}</p>
          {activity.content && <details className="activity-details"><summary>Open learning activity</summary><p>{activity.content}</p></details>}
          {activity.competencies?.length > 0 && <div className="tag-row">{activity.competencies.map(item => <span key={item}>{item}</span>)}</div>}
          <button className={activity.completed ? 'secondary-button' : 'primary-button'} disabled={busy || activity.completed} onClick={() => onComplete(activity.id)}>
            {activity.completed ? 'Completed' : 'Mark activity complete'}
          </button>
        </article>
      ))}
    </div>
  )
}

function StudentDashboard({ data, onNavigate, onComplete, busy }) {
  const dashboard = data.dashboard
  if (!dashboard) return <Empty>Dashboard data is not available. Retry the request.</Empty>
  const stats = dashboard.statistics
  return (
    <>
      <section className="hero skill-hero">
        <div>
          <span className="hero-kicker">YOUR DAILY PRACTICE</span>
          <h1>Welcome back, {dashboard.student?.fullName || 'learner'}.</h1>
          <p>Build your IT skills one focused activity at a time.</p>
        </div>
        <div className="readiness-pill">
          <span>Internship readiness</span>
          <strong>{stats.readiness === null ? 'Not assessed' : `${stats.readiness}%`}</strong>
          <small>{stats.readinessLabel}</small>
        </div>
      </section>
      <div className="stat-grid">
        <Stat label="Points" value={stats.points} detail={`Level ${data.gamification?.level || 1}`} tone="orange" />
        <Stat label="Activities completed" value={stats.completedActivities} detail={`${stats.dailyActivitiesCompleted}/${stats.dailyActivities} today`} tone="green" />
        <Stat label="Learning streak" value={`${stats.streak} days`} detail="Based on saved activity dates" tone="blue" />
        <Stat label="Skill progress" value={`${stats.overallSkillProgress}%`} detail="From recorded learning and assessments" tone="purple" />
      </div>
      <div className="content-columns">
        <Panel title="Today's learning plan" subtitle="Short activities assigned for today" className="wide-panel">
          <ActivityCards activities={dashboard.dailyActivities || []} onComplete={onComplete} busy={busy} />
          <button className="text-button" onClick={() => onNavigate('Micro-learning')}>Browse all learning activities →</button>
        </Panel>
        <Panel title="Your badges" subtitle="Achievements earned from recorded activity">
          <BadgeList badges={dashboard.badges || []} />
          <button className="text-button" onClick={() => onNavigate('Achievements')}>View achievements →</button>
        </Panel>
      </div>
    </>
  )
}

function StudentActivities({ data, onComplete, busy }) {
  const [view, setView] = useState('daily')
  const activities = view === 'daily'
    ? data.dailyActivities?.activities || []
    : data.activities || []
  return (
    <>
      <PageHeading title="Micro-learning" subtitle="Short, practical lessons across core IT competencies." />
      <div className="toolbar">
        <div className="segmented-control">
          <button className={view === 'daily' ? 'active' : ''} onClick={() => setView('daily')}>Today's plan</button>
          <button className={view === 'all' ? 'active' : ''} onClick={() => setView('all')}>All activities</button>
        </div>
        <span>{activities.length} activities</span>
      </div>
      {view === 'daily' && data.assignments?.length > 0 && (
        <Panel title="Instructor assignments" subtitle="Activities assigned to your cohort">
          <div className="simple-list">
            {data.assignments.map(item => <div className="simple-list-row" key={item.id}><strong>{item.resourceTitle}</strong><span>{item.type}{item.dueAt ? ` · Due ${new Date(item.dueAt).toLocaleDateString()}` : ''}</span></div>)}
          </div>
        </Panel>
      )}
      <ActivityCards activities={activities} onComplete={onComplete} busy={busy} />
    </>
  )
}

function StudentCourses({ courses, lessons, onNavigate }) {
  return (
    <>
      <PageHeading title="Courses" subtitle="Explore the IT learning tracks and their course lessons." />
      <div className="course-grid">
        {courses.map(course => (
          <article className="course-card" key={course.id}>
            <div className={`course-cover ${course.color || 'green'}`}><span>{course.category}</span><strong>{course.lessonCount || 0} lessons</strong></div>
            <div className="course-body">
              <h2>{course.title}</h2><p>{course.description}</p>
              <div className="progress-meta"><span>{course.completedLessons || 0} of {course.lessonCount || 0} completed</span><strong>{course.progress || 0}%</strong></div>
              <div className="progress-track"><span style={{ width: `${course.progress || 0}%` }} /></div>
              <div className="card-actions"><button className="text-button" onClick={() => onNavigate('Lessons')}>Open lessons →</button><span>{lessons.filter(lesson => lesson.courseId === course.id).length} available</span></div>
            </div>
          </article>
        ))}
      </div>
      {!courses.length && <Empty>No courses are currently available.</Empty>}
    </>
  )
}

function StudentLessons({ courses, lessons, runAction, busy }) {
  const [filter, setFilter] = useState('all')
  const visible = filter === 'all' ? lessons : lessons.filter(lesson => lesson.courseId === Number(filter))
  return (
    <>
      <PageHeading title="Lessons" subtitle="Track completion of your existing course lessons." />
      <div className="toolbar">
        <label className="filter-control"><span>Course</span><select value={filter} onChange={event => setFilter(event.target.value)}><option value="all">All courses</option>{courses.map(course => <option key={course.id} value={course.id}>{course.title}</option>)}</select></label>
        <span>{visible.filter(lesson => lesson.completed).length} of {visible.length} complete</span>
      </div>
      <section className="lesson-list">
        {visible.map(lesson => (
          <article className="lesson-row skill-lesson" key={lesson.id}>
            <span className={`lesson-status ${lesson.completed ? 'done' : ''}`}>{lesson.completed ? '✓' : '•'}</span>
            <div className="lesson-copy"><h2>{lesson.title}</h2><p>{lesson.courseTitle} · {lesson.duration}</p>{lesson.description && <small>{lesson.description}</small>}</div>
            <button className={lesson.completed ? 'secondary-button' : 'primary-button'} disabled={busy} onClick={() => runAction(() => api.updateLessonProgress(lesson.id, !lesson.completed), lesson.completed ? 'Lesson marked incomplete.' : 'Lesson completion saved.')}>{lesson.completed ? 'Undo completion' : 'Mark complete'}</button>
          </article>
        ))}
        {!visible.length && <Empty>No lessons match this course.</Empty>}
      </section>
    </>
  )
}

function StudentQuizzes({ quizzes, runAction, busy }) {
  const [activeQuiz, setActiveQuiz] = useState(null)
  const [questions, setQuestions] = useState([])
  const [answers, setAnswers] = useState({})
  const [loadingQuestions, setLoadingQuestions] = useState(false)
  const [localError, setLocalError] = useState('')
  const [result, setResult] = useState(null)

  async function startQuiz(quiz) {
    setLocalError('')
    setResult(null)
    setAnswers({})
    setLoadingQuestions(true)
    try {
      const loaded = await api.quizQuestions(quiz.id)
      setQuestions(loaded)
      setActiveQuiz(quiz)
    } catch (error) {
      setLocalError(error.message)
    } finally {
      setLoadingQuestions(false)
    }
  }

  async function submitQuiz(event) {
    event.preventDefault()
    const submitted = questions.map(question => ({
      questionId: question.id,
      choiceId: Number(answers[question.id]),
    })).filter(answer => Number.isInteger(answer.choiceId) && answer.choiceId > 0)
    if (submitted.length !== questions.length) {
      setLocalError('Select one answer for every question before submitting.')
      return
    }
    const saved = await runAction(() => api.submitQuiz(activeQuiz.id, submitted), 'Quiz result saved to your progress.')
    if (saved) setResult(saved)
  }

  return (
    <>
      <PageHeading title="Daily Technical Quizzes" subtitle="Answer real questions. Scores are calculated and saved by the backend." />
      {dataDailyQuiz(quizzes) && <p className="notice-line">Today's assigned quiz: <strong>{dataDailyQuiz(quizzes).title}</strong></p>}
      <div className="quiz-grid">
        {quizzes.map(quiz => (
          <article className="quiz-card skill-quiz-card" key={quiz.id}>
            <div className="quiz-card-header"><span className={`quiz-status ${quiz.score === null ? 'available' : 'complete'}`}>{quiz.score === null ? 'Ready' : 'Attempted'}</span><strong>{quiz.questions} questions</strong></div>
            <h2>{quiz.title}</h2><p>{quiz.courseTitle} · {quiz.difficulty || 'beginner'}</p>
            {quiz.score !== null && <div className="quiz-result"><span>Latest saved score</span><strong>{quiz.score}%</strong></div>}
            <button className="primary-button" disabled={busy || loadingQuestions} onClick={() => startQuiz(quiz)}>{quiz.score === null ? 'Start quiz' : 'Retake quiz'}</button>
          </article>
        ))}
      </div>
      {!quizzes.length && <Empty>No technical quizzes have been published yet.</Empty>}
      {loadingQuestions && <div className="inline-loading"><span className="loading-spinner" />Loading quiz questions…</div>}
      {localError && <div className="system-alert error-alert" role="alert">{localError}</div>}
      {activeQuiz && (
        <div className="modal-backdrop" role="presentation">
          <form className="quiz-modal skill-quiz-modal" onSubmit={submitQuiz}>
            <button type="button" className="modal-close" onClick={() => setActiveQuiz(null)} aria-label="Close quiz">×</button>
            <span className="modal-kicker">{activeQuiz.difficulty || 'TECHNICAL'} QUIZ</span>
            <h2>{activeQuiz.title}</h2>
            {questions.map((question, index) => (
              <fieldset className="question-block" key={question.id}>
                <legend>{index + 1}. {question.text}</legend>
                <div className="answer-list">{question.choices.map(choice => (
                  <label className={`quiz-choice ${Number(answers[question.id]) === choice.id ? 'selected' : ''}`} key={choice.id}>
                    <input type="radio" name={`question-${question.id}`} value={choice.id} checked={Number(answers[question.id]) === choice.id} onChange={() => setAnswers(current => ({ ...current, [question.id]: choice.id }))} />
                    <span>{choice.text}</span>
                  </label>
                ))}</div>
              </fieldset>
            ))}
            {result && (
              <section className="quiz-submission-review" aria-live="polite" aria-label="Quiz answer feedback">
                <div className="result-banner">Saved score: <strong>{result.score}%</strong> ({result.correctCount}/{result.questionCount} correct)</div>
                <div className="quiz-feedback-list">
                  {result.answers.map((answer, index) => (
                    <article className={`quiz-feedback-item ${answer.isCorrect ? 'correct' : 'incorrect'}`} key={answer.questionId}>
                      <strong>{index + 1}. {answer.isCorrect ? 'Correct' : 'Incorrect'}</strong>
                      <p>{answer.questionText}</p>
                      <small>Your answer: {answer.selectedAnswer}</small>
                      {!answer.isCorrect && <small>Correct answer: {answer.correctAnswer}</small>}
                      {answer.explanation && <p className="helper-text">{answer.explanation}</p>}
                    </article>
                  ))}
                </div>
              </section>
            )}
            <div className="form-actions"><button type="button" className="secondary-button" onClick={() => setActiveQuiz(null)}>Close</button><button type="submit" className="primary-button" disabled={busy}>{busy ? 'Saving…' : 'Submit answers'}</button></div>
          </form>
        </div>
      )}
    </>
  )
}

function dataDailyQuiz(quizzes) {
  return quizzes.find(quiz => quiz.assignedToday)
}

function StudentChallenges({ data, runAction, busy }) {
  const [challengeId, setChallengeId] = useState('')
  const [sourceCode, setSourceCode] = useState('')
  const [activeChallenge, setActiveChallenge] = useState(null)
  const [sampleCases, setSampleCases] = useState([])
  const [detailError, setDetailError] = useState('')
  const challengeData = data.challenges || { challenges: [], codeRunnerConfigured: false }

  async function selectChallenge(id) {
    setChallengeId(String(id))
    setSourceCode('')
    try {
      const challenge = await api.capstone.challenge(id)
      setActiveChallenge(challenge)
      setSampleCases(challenge.testCases || [])
      setDetailError('')
    } catch (error) {
      setActiveChallenge(null)
      setSampleCases([])
      setDetailError(error.message)
    }
  }

  async function submit(event) {
    event.preventDefault()
    if (!challengeId) return
    const saved = await runAction(
      () => api.capstone.submitChallenge(Number(challengeId), {
        language: activeChallenge.language,
        sourceCode,
      }),
      'Coding submission saved.',
    )
    if (saved) setSourceCode('')
  }

  return (
    <>
      <PageHeading title="Coding Challenges" subtitle="Submit programming exercises for isolated evaluation or instructor review." />
      <div className={`system-alert ${challengeData.codeRunnerConfigured ? 'success-alert' : 'warning-alert'}`}>
        {challengeData.evaluationMessage || 'Automated execution is not configured.'}
      </div>
      <div className="two-column-layout">
        <Panel title="Available challenges" subtitle="Choose a task to review its instructions">
          <div className="simple-list">
            {(challengeData.challenges || []).map(challenge => (
              <button className={`simple-list-row selectable-row ${challengeId === String(challenge.id) ? 'selected' : ''}`} key={challenge.id} onClick={() => selectChallenge(challenge.id)}>
                <strong>{challenge.title}</strong><span>{challenge.difficulty} · {challenge.points} points · {challenge.testCaseCount} tests</span>
              </button>
            ))}
            {!challengeData.challenges?.length && <Empty>No coding challenges are published yet.</Empty>}
          </div>
        </Panel>
        <Panel title={activeChallenge?.title || 'Select a challenge'} subtitle={activeChallenge ? `${activeChallenge.difficulty} · ${activeChallenge.language}` : 'Challenge instructions will appear here'}>
          {detailError && <div className="system-alert error-alert" role="alert">{detailError}</div>}
          {activeChallenge ? (
            <>
              <p>{activeChallenge.description}</p><p className="instruction-copy">{activeChallenge.instructions}</p>
              {sampleCases.length > 0 && <div className="test-case-list"><strong>Sample cases</strong>{sampleCases.map((item, index) => <pre key={index}>Input: {item.input}{'\n'}Expected: {item.expectedOutput}</pre>)}</div>}
              <form className="stack-form" onSubmit={submit}>
                <p className="helper-text">Language: {activeChallenge.language}</p>
                <label>Your code<textarea value={sourceCode} onChange={event => setSourceCode(event.target.value)} minLength={1} maxLength={20000} rows={10} required placeholder="Write your solution here…" /></label>
                <button className="primary-button" type="submit" disabled={busy}>{busy ? 'Submitting…' : 'Submit code'}</button>
              </form>
            </>
          ) : <Empty>Choose a challenge to view details.</Empty>}
        </Panel>
      </div>
      <Panel title="Submission history" subtitle="Saved SQLite submissions and evaluation status">
        <div className="simple-list">
          {(data.submissions || []).map(submission => <div className="simple-list-row" key={submission.id}><strong>{submission.challengeTitle}</strong><span>{submission.status.replace('_', ' ')}{submission.score === null ? '' : ` · ${submission.score}%`}</span><small>{submission.feedback || submission.submittedAt}</small></div>)}
          {!data.submissions?.length && <Empty>No challenge submissions yet.</Empty>}
        </div>
      </Panel>
    </>
  )
}

function StudentInterviews({ data, runAction, busy }) {
  const [active, setActive] = useState(null)
  const [response, setResponse] = useState('')
  const [localError, setLocalError] = useState('')
  const aiAvailable = Boolean(data.runtimeStatus?.ai?.configured)

  async function begin(scenarioId) {
    const result = await runAction(() => api.capstone.startInterview(scenarioId), 'Interview session started.')
    if (result) {
      const scenario = data.interviewScenarios.find(item => item.id === scenarioId)
      setActive({ id: result.id, status: 'in_progress', ...scenario, response: '' })
      setResponse('')
    }
  }

  async function resume(id) {
    try {
      const session = await api.capstone.interviewSession(id)
      setActive(session)
      setResponse(session.response || '')
      setLocalError('')
    } catch (error) {
      setLocalError(error.message)
    }
  }

  async function saveResponse(event) {
    event.preventDefault()
    const result = await runAction(
      () => api.capstone.saveInterviewResponse(active.id, response),
      'Interview response saved.',
    )
    if (result) setActive(current => ({ ...current, response }))
  }

  async function submitInterview() {
    const result = await runAction(() => api.capstone.submitInterview(active.id), 'Interview submitted for review.')
    if (result) setActive(current => ({ ...current, status: 'submitted' }))
  }

  async function requestAiFeedback() {
    const result = await runAction(() => api.capstone.aiInterviewFeedback(active.id), 'AI feedback saved.')
    if (result) setActive(current => ({ ...current, evaluation: result }))
  }

  return (
    <>
      <PageHeading title="Interview Practice" subtitle="Practice technical and behavioral questions and save your responses." />
      {localError && <div className="system-alert error-alert" role="alert">{localError}</div>}
      {active && (
        <Panel title={active.scenarioTitle || active.title} subtitle={`${active.type} · ${active.status}`}>
          <p className="interview-prompt">{active.prompt}</p>
          {active.guidance && <p className="helper-text">{active.guidance}</p>}
          {active.status === 'in_progress' ? (
            <form className="stack-form" onSubmit={saveResponse}>
              <label>Your response<textarea rows={8} value={response} onChange={event => setResponse(event.target.value)} minLength={10} maxLength={8000} required placeholder="Structure your answer with a clear example…" /></label>
              <div className="form-actions"><button className="secondary-button" type="submit" disabled={busy}>Save response</button><button className="primary-button" type="button" onClick={submitInterview} disabled={busy || response.trim().length < 10}>Submit for review</button></div>
            </form>
          ) : (
            <div className="interview-feedback">
              <p>{active.response}</p>
              {active.evaluation && <div className="result-banner">Feedback score: <strong>{active.evaluation.score}%</strong><p>{active.evaluation.feedback}</p></div>}
              {active.status === 'submitted' && (
                <button className="primary-button" disabled={busy || !aiAvailable} onClick={requestAiFeedback}>
                  {aiAvailable ? 'Request AI feedback' : 'AI feedback needs provider setup'}
                </button>
              )}
            </div>
          )}
        </Panel>
      )}
      <div className="two-column-layout">
        <Panel title="Practice scenarios" subtitle="Choose a saved technical or behavioral prompt">
          <div className="skill-card-grid compact-grid">
            {(data.interviewScenarios || []).map(scenario => (
              <article className="skill-card" key={scenario.id}>
                <span className="category-chip">{scenario.type}</span><h3>{scenario.title}</h3><p>{scenario.prompt}</p><small>{scenario.competency} · {scenario.durationMinutes} minutes</small>
                <button className="primary-button" onClick={() => begin(scenario.id)} disabled={busy}>Start practice</button>
              </article>
            ))}
            {!data.interviewScenarios?.length && <Empty>No interview scenarios are available.</Empty>}
          </div>
        </Panel>
        <Panel title="Interview history" subtitle="Your saved practice sessions">
          <div className="simple-list">
            {(data.interviews || []).map(item => (
              <div className="simple-list-row" key={item.id}>
                <strong>{item.scenarioTitle}</strong><span>{item.status}{item.score === null ? '' : ` · ${item.score}%`}</span>
                {item.status === 'in_progress' && <button className="text-button" onClick={() => resume(item.id)}>Resume →</button>}
                {item.status !== 'in_progress' && <button className="text-button" onClick={() => resume(item.id)}>View →</button>}
                {item.feedback && <small>{item.feedback}</small>}
              </div>
            ))}
            {!data.interviews?.length && <Empty>No interview sessions yet.</Empty>}
          </div>
        </Panel>
      </div>
    </>
  )
}

function CompetencyProgress({ data, runAction, busy }) {
  const [aiNotice, setAiNotice] = useState('')
  const competencyData = data.competencies || { competencies: [], recommendations: [], aiRecommendations: [] }
  async function getAiRecommendations() {
    const result = await runAction(() => api.capstone.aiRecommendations(), 'AI recommendations saved.')
    if (result) setAiNotice('AI recommendations are saved and shown with your competency plan.')
  }
  return (
    <>
      <PageHeading title="Competency Progress" subtitle="Skill indicators are based on saved assessment evidence and completed activities." />
      <Panel title="Skills map" subtitle="A skill without assessment evidence is marked as needing assessment.">
        <div className="competency-list">
          {(competencyData.competencies || []).map(item => (
            <div className="competency-row" key={item.id}>
              <div className="competency-heading"><div><strong>{item.name}</strong><span>{item.domain} · {item.completedActivities}/{item.totalActivities} activities</span></div><b>{item.needsAssessment ? 'Assessment needed' : `${item.progress}%`}</b></div>
              <div className="progress-track"><span style={{ width: `${item.progress}%` }} /></div>
              {item.gap && <small className="gap-label">Needs improvement based on recorded assessments</small>}
            </div>
          ))}
          {!competencyData.competencies?.length && <Empty>Competency data is not available.</Empty>}
        </div>
      </Panel>
      <div className="two-column-layout">
        <Panel title="Recommended next activities" subtitle="Selected from skills you have not practiced yet">
          <div className="simple-list">{(competencyData.recommendations || []).map(item => <div className="simple-list-row" key={item.id}><strong>{item.title}</strong><span>{item.competency} · {item.durationMinutes} min</span><small>{item.summary}</small></div>)}{!competencyData.recommendations?.length && <Empty>No recommendations are currently available.</Empty>}</div>
        </Panel>
        <Panel title="AI learning recommendations" subtitle={data.runtimeStatus?.ai?.configured ? 'Generated by the configured server-side AI provider.' : 'AI is not connected until provider credentials are configured on the backend.'}>
          <button className="primary-button" disabled={busy || !data.runtimeStatus?.ai?.configured} onClick={getAiRecommendations}>{data.runtimeStatus?.ai?.configured ? 'Generate recommendations' : 'AI provider not configured'}</button>
          {aiNotice && <p className="helper-text">{aiNotice}</p>}
          {(competencyData.aiRecommendations || []).map(item => <p className="recommendation-item" key={item.id}>{item.recommendation}</p>)}
        </Panel>
      </div>
    </>
  )
}

function BadgeList({ badges }) {
  if (!badges.length) return <Empty>Complete an activity to earn your first badge.</Empty>
  return <div className="badge-list">{badges.map(badge => <div className="badge-item" key={badge.code}><span className="badge-icon">✦</span><div><strong>{badge.title}</strong><small>{badge.description}</small></div></div>)}</div>
}

function Achievements({ data }) {
  const gamification = data.gamification || { points: 0, level: 1, pointsToNextLevel: 100, streak: 0, badges: [], history: [] }
  return (
    <>
      <PageHeading title="Achievements" subtitle="Points, levels, badges, and learning history are computed from saved activity." />
      <div className="stat-grid">
        <Stat label="Total points" value={gamification.points} tone="orange" />
        <Stat label="Current level" value={gamification.level} detail={`${gamification.pointsToNextLevel} points to next level`} tone="purple" />
        <Stat label="Learning streak" value={`${gamification.streak} days`} tone="green" />
        <Stat label="Badges earned" value={gamification.badges.length} tone="blue" />
      </div>
      <div className="two-column-layout">
        <Panel title="Achievement badges"><BadgeList badges={gamification.badges} /></Panel>
        <Panel title="Points history" subtitle="Recorded rewards"><div className="simple-list">{gamification.history.map((item, index) => <div className="simple-list-row" key={`${item.sourceType}-${index}`}><strong>{item.description}</strong><span>+{item.points} pts</span><small>{item.createdAt}</small></div>)}{!gamification.history.length && <Empty>Points are awarded when activities are completed and assessments reviewed.</Empty>}</div></Panel>
      </div>
      <Panel title="Leaderboard" subtitle="Names are pseudonymized to protect student records.">
        <div className="leaderboard-list">{(data.leaderboard || []).map(row => <div className="leaderboard-row" key={row.rank}><b>#{row.rank}</b><span>{row.displayName}</span><small>Level {row.level}</small><strong>{row.points} pts</strong></div>)}{!data.leaderboard?.length && <Empty>No leaderboard entries.</Empty>}</div>
      </Panel>
    </>
  )
}

function StudentProgress({ data }) {
  const progress = data.progress
  const dashboard = data.dashboard?.statistics || {}
  const competencies = data.competencies?.competencies || []
  return (
    <>
      <PageHeading title="Student Progress" subtitle="Your persisted course progress, quiz results, and competency indicators." />
      <div className="stat-grid">
        <Stat label="Course progress" value={`${progress?.courseProgress ?? 0}%`} tone="green" />
        <Stat label="Lessons completed" value={`${progress?.completedLessons ?? 0}/${progress?.totalLessons ?? 0}`} tone="blue" />
        <Stat label="Quiz attempts" value={progress?.attempts?.length ?? 0} tone="orange" />
        <Stat label="Internship readiness" value={dashboard.readiness === null || dashboard.readiness === undefined ? 'Not assessed' : `${dashboard.readiness}%`} tone="purple" />
      </div>
      <Panel title="Progress by course"><div className="simple-list">{(progress?.courses || []).map(course => <div className="course-progress-row" key={course.id}><div><strong>{course.title}</strong><span>{course.completedLessons} / {course.lessonCount} lessons</span></div><div className="progress-track"><span style={{ width: `${course.progress}%` }} /></div><strong>{course.progress}%</strong></div>)}{!progress?.courses?.length && <Empty>No course progress is available.</Empty>}</div></Panel>
      <div className="two-column-layout">
        <Panel title="Saved quiz attempts"><div className="simple-list">{(progress?.attempts || []).map(attempt => <div className="simple-list-row" key={attempt.id}><strong>{attempt.quizTitle}</strong><span>{attempt.score}% · {attempt.correctCount}/{attempt.questionCount}</span><small>{attempt.submittedAt}</small></div>)}{!progress?.attempts?.length && <Empty>Quiz results appear here after submission.</Empty>}</div></Panel>
        <Panel title="Competency evidence"><div className="simple-list">{competencies.map(item => <div className="simple-list-row" key={item.id}><strong>{item.name}</strong><span>{item.needsAssessment ? 'Assessment needed' : `${item.assessedScore}% assessed`}</span></div>)}</div></Panel>
      </div>
    </>
  )
}

export function StudentPage({ page, data, runAction, busy, navigate }) {
  const onComplete = id => runAction(() => api.capstone.completeActivity(id), 'Activity completion saved and points updated.')
  switch (page) {
    case 'Micro-learning': return <StudentActivities data={data} onComplete={onComplete} busy={busy} />
    case 'Courses': return <StudentCourses courses={data.courses || []} lessons={data.lessons || []} onNavigate={navigate} />
    case 'Lessons': return <StudentLessons courses={data.courses || []} lessons={data.lessons || []} runAction={runAction} busy={busy} />
    case 'Daily Quizzes': return <StudentQuizzes quizzes={(data.quizzes || []).map(quiz => ({ ...quiz, assignedToday: data.dailyQuizzes?.quizzes?.some(item => item.id === quiz.id) }))} runAction={runAction} busy={busy} />
    case 'Coding Challenges': return <StudentChallenges data={data} runAction={runAction} busy={busy} />
    case 'Interview Practice': return <StudentInterviews data={data} runAction={runAction} busy={busy} />
    case 'Competency Progress': return <CompetencyProgress data={data} runAction={runAction} busy={busy} />
    case 'Achievements': return <Achievements data={data} />
    case 'Student Progress': return <StudentProgress data={data} />
    default: return <StudentDashboard data={data} onNavigate={navigate} onComplete={onComplete} busy={busy} />
  }
}

function InstructorDashboard({ data }) {
  const stats = data.dashboard || {}
  return (
    <>
      <section className="hero skill-hero"><div><span className="hero-kicker">INSTRUCTOR WORKSPACE</span><h1>Monitor growth. Guide the next step.</h1><p>Review saved learning evidence and support your cohorts.</p></div><div className="readiness-pill"><span>AI provider</span><strong>{data.aiStatus?.configured ? 'Connected' : 'Not configured'}</strong></div></section>
      <div className="stat-grid">
        <Stat label="Students in your cohorts" value={stats.students ?? 0} tone="blue" />
        <Stat label="Active cohorts" value={stats.cohorts ?? 0} tone="green" />
        <Stat label="Pending code reviews" value={stats.pendingSubmissions ?? 0} tone="orange" />
        <Stat label="Interviews to review" value={stats.pendingInterviews ?? 0} tone="purple" />
      </div>
      <Panel title="Instructor actions" subtitle="Use the portal navigation to manage content and review student progress.">
        <div className="action-shortcuts"><span>Set up a cohort and share its invite code.</span><span>Review submissions from students in your assigned cohorts.</span><span>Use competency reports to identify missing or low assessment evidence.</span></div>
      </Panel>
    </>
  )
}

function InstructorStudents({ data, runAction }) {
  const [selected, setSelected] = useState(null)
  async function viewStudent(id) {
    const result = await runAction(() => api.instructor.student(id), '')
    if (result) setSelected(result)
  }
  return (
    <>
      <PageHeading title="Student Management" subtitle="Only students in your assigned cohorts are visible." />
      <Panel title="Cohort students">
        <div className="table-scroll"><table className="data-table"><thead><tr><th>Student</th><th>Program</th><th>Activities</th><th>Quiz attempts</th><th>Points</th><th /></tr></thead><tbody>
          {(data.students || []).map(student => <tr key={student.id}><td><strong>{student.fullName}</strong><small>{student.email}</small></td><td>{student.program}</td><td>{student.completedActivities}</td><td>{student.quizAttempts}</td><td>{student.points}</td><td><button className="text-button" onClick={() => viewStudent(student.id)}>View details →</button></td></tr>)}
        </tbody></table></div>
        {!data.students?.length && <Empty>Create a cohort and add students using an invite code to begin monitoring.</Empty>}
      </Panel>
      {selected && <Panel title={`Progress: ${selected.profile.fullName}`} subtitle={`${selected.profile.program} · ${selected.profile.email}`}><button className="text-button" onClick={() => setSelected(null)}>Close details</button><div className="competency-list">{selected.competencies.map(item => <div className="competency-row" key={item.id}><div className="competency-heading"><strong>{item.name}</strong><b>{item.needsAssessment ? 'Not assessed' : `${item.assessedScore}%`}</b></div><div className="progress-track"><span style={{ width: `${item.progress}%` }} /></div></div>)}</div><h3>Recent quiz results</h3><div className="simple-list">{selected.quizzes.map((item, index) => <div className="simple-list-row" key={`${item.title}-${index}`}><strong>{item.title}</strong><span>{item.score}% · {item.correctCount}/{item.questionCount}</span></div>)}</div></Panel>}
    </>
  )
}

function InstructorCohorts({ data, runAction, busy }) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [studentId, setStudentId] = useState('')
  const [cohortId, setCohortId] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  async function create(event) {
    event.preventDefault()
    const result = await runAction(() => api.instructor.createCohort({ name, description }), 'Cohort created.')
    if (result) { setInviteCode(result.inviteCode); setName(''); setDescription('') }
  }
  async function addStudent(event) {
    event.preventDefault()
    const result = await runAction(() => api.instructor.addStudentToCohort(Number(cohortId), Number(studentId)), 'Student added to cohort.')
    if (result) setStudentId('')
  }
  return (
    <>
      <PageHeading title="Cohorts" subtitle="Create a cohort and share a private invite code with students." />
      <div className="two-column-layout">
        <Panel title="Create a cohort"><form className="stack-form" onSubmit={create}><label>Cohort name<input value={name} onChange={event => setName(event.target.value)} minLength={2} maxLength={120} required /></label><label>Description<input value={description} onChange={event => setDescription(event.target.value)} maxLength={1000} /></label><button className="primary-button" disabled={busy}>Create cohort</button></form>{inviteCode && <div className="invite-code">Invite code <strong>{inviteCode}</strong><small>Students enter this code during registration.</small></div>}</Panel>
        <Panel title="Add an existing student" subtitle="The student ID must be known to you; other accounts are not exposed in search."><form className="stack-form" onSubmit={addStudent}><label>Your cohort<select value={cohortId} onChange={event => setCohortId(event.target.value)} required><option value="">Select cohort</option>{(data.cohorts || []).map(cohort => <option key={cohort.id} value={cohort.id}>{cohort.name}</option>)}</select></label><label>Student account ID<input type="number" min="1" value={studentId} onChange={event => setStudentId(event.target.value)} required /></label><button className="secondary-button" disabled={busy || !cohortId}>Add student</button></form></Panel>
      </div>
      <Panel title="Your cohorts"><div className="simple-list">{(data.cohorts || []).map(cohort => <div className="simple-list-row" key={cohort.id}><strong>{cohort.name}</strong><span>{cohort.studentCount} students · invite {cohort.inviteCode}</span><small>{cohort.description}</small></div>)}{!data.cohorts?.length && <Empty>No cohorts created yet.</Empty>}</div></Panel>
    </>
  )
}

function InstructorCourses({ data, runAction, busy }) {
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState('Programming')
  const [editing, setEditing] = useState(null)
  const [editTitle, setEditTitle] = useState('')
  async function addCourse(event) {
    event.preventDefault()
    const result = await runAction(() => api.createCourse({ title, description, category }), 'Course created.')
    if (result) { setTitle(''); setDescription('') }
  }
  async function updateCourse(event) {
    event.preventDefault()
    const result = await runAction(() => api.updateCourse(editing, { title: editTitle }), 'Course updated.')
    if (result) setEditing(null)
  }
  return (
    <>
      <PageHeading title="Course Management" subtitle="Manage the catalog used by course lessons and technical quizzes." />
      <Panel title="Add a course"><form className="form-grid manager-form" onSubmit={addCourse}><label>Title<input value={title} onChange={event => setTitle(event.target.value)} minLength={2} maxLength={120} required /></label><label>Category<select value={category} onChange={event => setCategory(event.target.value)}><option>Programming</option><option>Web Development</option><option>Database Management</option><option>Mobile Development</option><option>Cybersecurity</option></select></label><label className="full-field">Description<input value={description} onChange={event => setDescription(event.target.value)} maxLength={1000} /></label><button className="primary-button" disabled={busy}>Save course</button></form></Panel>
      <Panel title="Existing courses"><div className="simple-list">{(data.courses || []).map(course => <div className="simple-list-row manager-row" key={course.id}>{editing === course.id ? <form className="inline-edit" onSubmit={updateCourse}><input value={editTitle} onChange={event => setEditTitle(event.target.value)} minLength={2} required /><button className="text-button" disabled={busy}>Save</button><button type="button" className="text-button" onClick={() => setEditing(null)}>Cancel</button></form> : <><strong>{course.title}</strong><span>{course.category} · {course.lessonCount} lessons</span><div><button className="text-button" onClick={() => { setEditing(course.id); setEditTitle(course.title) }}>Edit</button><button className="delete-button" disabled={busy} onClick={() => runAction(() => api.deleteCourse(course.id), 'Course deleted.')}>Delete</button></div></>}</div>)}{!data.courses?.length && <Empty>No courses have been created.</Empty>}</div></Panel>
    </>
  )
}

function InstructorLessons({ data, runAction, busy }) {
  const [courseId, setCourseId] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [duration, setDuration] = useState('10 min')
  const [editingId, setEditingId] = useState(null)
  const [editForm, setEditForm] = useState({ title: '', description: '', duration: '' })
  async function addLesson(event) {
    event.preventDefault()
    const result = await runAction(() => api.createLesson({ courseId: Number(courseId), title, description, duration }), 'Lesson created.')
    if (result) { setTitle(''); setDescription('') }
  }
  async function saveLesson(event) {
    event.preventDefault()
    const result = await runAction(() => api.updateLesson(editingId, editForm), 'Lesson updated.')
    if (result) setEditingId(null)
  }
  return (
    <>
      <PageHeading title="Lesson Management" subtitle="Create and maintain lessons attached to course records." />
      <Panel title="Add a lesson"><form className="form-grid manager-form" onSubmit={addLesson}><label>Course<select value={courseId} onChange={event => setCourseId(event.target.value)} required><option value="">Select a course</option>{(data.courses || []).map(course => <option value={course.id} key={course.id}>{course.title}</option>)}</select></label><label>Duration<input value={duration} onChange={event => setDuration(event.target.value)} maxLength={30} required /></label><label className="full-field">Lesson title<input value={title} onChange={event => setTitle(event.target.value)} minLength={2} maxLength={160} required /></label><label className="full-field">Description<input value={description} onChange={event => setDescription(event.target.value)} maxLength={1000} /></label><button className="primary-button" disabled={busy || !courseId}>Save lesson</button></form></Panel>
      <Panel title="Lessons"><div className="simple-list">{(data.lessons || []).map(lesson => <div className="simple-list-row manager-row" key={lesson.id}>{editingId === lesson.id ? <form className="inline-edit" onSubmit={saveLesson}><input aria-label="Lesson title" value={editForm.title} onChange={event => setEditForm({ ...editForm, title: event.target.value })} minLength={2} maxLength={160} required /><input aria-label="Lesson description" value={editForm.description} onChange={event => setEditForm({ ...editForm, description: event.target.value })} maxLength={1000} /><input aria-label="Lesson duration" value={editForm.duration} onChange={event => setEditForm({ ...editForm, duration: event.target.value })} maxLength={30} required /><button className="text-button" disabled={busy}>Save</button><button type="button" className="text-button" onClick={() => setEditingId(null)}>Cancel</button></form> : <><strong>{lesson.title}</strong><span>{lesson.courseTitle} · {lesson.duration}</span><div><button className="text-button" onClick={() => { setEditingId(lesson.id); setEditForm({ title: lesson.title, description: lesson.description || '', duration: lesson.duration }) }}>Edit</button><button className="delete-button" disabled={busy} onClick={() => runAction(() => api.deleteLesson(lesson.id), 'Lesson deleted.')}>Delete</button></div></>}</div>)}{!data.lessons?.length && <Empty>No lessons have been created.</Empty>}</div></Panel>
    </>
  )
}

function InstructorActivities({ data, runAction, busy }) {
  const competencies = data.competencies || []
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState({
    title: '', summary: '', content: '', category: 'Programming', difficulty: 'beginner',
    durationMinutes: 8, competencyIds: [], status: 'published',
  })
  function reset() {
    setEditingId(null)
    setForm({
      title: '', summary: '', content: '', category: 'Programming', difficulty: 'beginner',
      durationMinutes: 8, competencyIds: [], status: 'published',
    })
  }
  function edit(activity) {
    setEditingId(activity.id)
    setForm({
      title: activity.title,
      summary: activity.summary,
      content: activity.content,
      category: activity.category,
      difficulty: activity.difficulty,
      durationMinutes: activity.durationMinutes,
      competencyIds: activity.competencyIds,
      status: activity.status,
    })
  }
  async function save(event) {
    event.preventDefault()
    const activity = {
      ...form,
      durationMinutes: Number(form.durationMinutes),
    }
    const result = await runAction(
      () => editingId
        ? api.instructor.updateActivity(editingId, activity)
        : api.instructor.createActivity(activity),
      editingId ? 'Learning activity updated.' : 'Learning activity published.',
    )
    if (result) reset()
  }
  return (
    <>
      <PageHeading title="Learning Activity Management" subtitle="Create short IT activities and map each one to a competency." />
      <Panel title={editingId ? 'Edit micro-learning activity' : 'Create a micro-learning activity'}><form className="stack-form" onSubmit={save}>
        <div className="form-grid"><label>Title<input value={form.title} onChange={event => setForm({ ...form, title: event.target.value })} minLength={3} maxLength={160} required /></label><label>Category<input value={form.category} onChange={event => setForm({ ...form, category: event.target.value })} maxLength={80} required /></label><label>Difficulty<select value={form.difficulty} onChange={event => setForm({ ...form, difficulty: event.target.value })}><option>beginner</option><option>intermediate</option><option>advanced</option></select></label><label>Duration (minutes)<input type="number" min="1" max="60" value={form.durationMinutes} onChange={event => setForm({ ...form, durationMinutes: event.target.value })} required /></label><label>Competencies<select multiple size="4" value={form.competencyIds.map(String)} onChange={event => setForm({ ...form, competencyIds: Array.from(event.target.selectedOptions, option => Number(option.value)) })} required>{competencies.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select><small>Use Ctrl or Command to select multiple competencies.</small></label><label>Status<select value={form.status} onChange={event => setForm({ ...form, status: event.target.value })}><option value="published">published</option><option value="draft">draft</option><option value="archived">archived</option></select></label><label className="full-field">Learning objective<input value={form.summary} onChange={event => setForm({ ...form, summary: event.target.value })} minLength={10} maxLength={500} required /></label><label className="full-field">Learning content<textarea rows={5} value={form.content} onChange={event => setForm({ ...form, content: event.target.value })} minLength={20} maxLength={12000} required /></label></div>
        <div className="form-actions"><button className="primary-button" disabled={busy || !form.competencyIds.length}>{editingId ? 'Save activity' : 'Publish activity'}</button>{editingId && <button className="secondary-button" type="button" onClick={reset}>Cancel</button>}</div>
      </form></Panel>
      <ManagedList title="Activities" items={data.activities} onEdit={edit} onArchive={id => runAction(() => api.instructor.archiveActivity(id), 'Activity archived.')} busy={busy} />
    </>
  )
}

function newQuizQuestion() {
  return { text: '', choices: ['', '', '', ''], correctIndex: 0, explanation: '' }
}

function InstructorQuizzes({ data, runAction, busy }) {
  const competencies = data.competencies || []
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState({
    courseId: '', title: '', dueDate: '', difficulty: 'beginner', status: 'published',
    competencyIds: [], questions: [newQuizQuestion()],
  })
  function reset() {
    setEditingId(null)
    setForm({
      courseId: '', title: '', dueDate: '', difficulty: 'beginner', status: 'published',
      competencyIds: [], questions: [newQuizQuestion()],
    })
  }
  function edit(quiz) {
    setEditingId(quiz.id)
    setForm({
      courseId: String(quiz.courseId),
      title: quiz.title,
      dueDate: quiz.dueDate || '',
      difficulty: quiz.difficulty,
      status: quiz.status,
      competencyIds: quiz.competencyIds,
      questions: quiz.questions.map(question => ({
        ...question,
        choices: [...question.choices],
      })),
    })
  }
  function updateQuestion(index, changes) {
    setForm(current => ({
      ...current,
      questions: current.questions.map((question, itemIndex) => (
        itemIndex === index ? { ...question, ...changes } : question
      )),
    }))
  }
  async function save(event) {
    event.preventDefault()
    const { dueDate, ...quiz } = form
    const payload = {
      ...quiz,
      courseId: Number(form.courseId),
      competencyIds: form.competencyIds,
      questions: form.questions.map(question => ({
        ...question,
        correctIndex: Number(question.correctIndex),
      })),
      ...(dueDate ? { dueDate } : {}),
    }
    const result = await runAction(
      () => editingId
        ? api.instructor.updateQuiz(editingId, payload)
        : api.instructor.createQuiz(payload),
      editingId ? 'Quiz updated.' : 'Quiz published with answer choices.',
    )
    if (result) reset()
  }
  return (
    <>
      <PageHeading title="Quiz Management" subtitle="Create published multiple-choice quizzes with server-calculated scores." />
      <Panel title={editingId ? 'Edit quiz' : 'Create a quiz'}><form className="stack-form" onSubmit={save}>
        <div className="form-grid">
          <label>Course<select value={form.courseId} onChange={event => setForm({ ...form, courseId: event.target.value })} required><option value="">Select course</option>{(data.courses || []).map(course => <option value={course.id} key={course.id}>{course.title}</option>)}</select></label>
          <label>Competencies<select multiple size="4" value={form.competencyIds.map(String)} onChange={event => setForm({ ...form, competencyIds: Array.from(event.target.selectedOptions, option => Number(option.value)) })} required>{competencies.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select><small>Use Ctrl or Command to select multiple competencies.</small></label>
          <label>Quiz title<input value={form.title} onChange={event => setForm({ ...form, title: event.target.value })} minLength={3} maxLength={160} required /></label>
          <label>Difficulty<select value={form.difficulty} onChange={event => setForm({ ...form, difficulty: event.target.value })}><option>beginner</option><option>intermediate</option><option>advanced</option></select></label>
          <label>Due date<input type="date" value={form.dueDate} onChange={event => setForm({ ...form, dueDate: event.target.value })} /></label>
          <label>Status<select value={form.status} onChange={event => setForm({ ...form, status: event.target.value })}><option value="published">published</option><option value="draft">draft</option><option value="archived">archived</option></select></label>
        </div>
        {form.questions.map((question, questionIndex) => (
          <fieldset className="question-block manager-question" key={questionIndex}>
            <legend>Question {questionIndex + 1}</legend>
            <div className="form-grid">
              <label className="full-field">Question<input value={question.text} onChange={event => updateQuestion(questionIndex, { text: event.target.value })} minLength={8} maxLength={1000} required /></label>
              {question.choices.map((choice, choiceIndex) => (
                <label key={choiceIndex}>Choice {String.fromCharCode(65 + choiceIndex)}
                  <span className="choice-edit-row">
                    <input value={choice} onChange={event => updateQuestion(questionIndex, { choices: question.choices.map((item, index) => index === choiceIndex ? event.target.value : item) })} minLength={1} maxLength={300} required />
                    <button className="text-button" type="button" disabled={question.choices.length <= 2} aria-label={`Remove choice ${String.fromCharCode(65 + choiceIndex)}`} onClick={() => updateQuestion(questionIndex, {
                      choices: question.choices.filter((_, index) => index !== choiceIndex),
                      correctIndex: Math.max(0, Number(question.correctIndex) > choiceIndex ? Number(question.correctIndex) - 1 : Number(question.correctIndex) === choiceIndex ? 0 : Number(question.correctIndex)),
                    })}>Remove</button>
                  </span>
                </label>
              ))}
              <label>Correct choice<select value={question.correctIndex} onChange={event => updateQuestion(questionIndex, { correctIndex: Number(event.target.value) })}>{question.choices.map((choice, index) => <option value={index} key={index}>{String.fromCharCode(65 + index)} — {choice || 'Choice text'}</option>)}</select></label>
              <label className="full-field">Explanation<textarea rows={2} value={question.explanation || ''} onChange={event => updateQuestion(questionIndex, { explanation: event.target.value })} maxLength={1000} /></label>
            </div>
            <div className="form-actions">
              <button className="text-button" type="button" disabled={question.choices.length >= 6} onClick={() => updateQuestion(questionIndex, { choices: [...question.choices, ''] })}>Add choice</button>
              <button className="text-button" type="button" disabled={form.questions.length <= 1} onClick={() => setForm(current => ({ ...current, questions: current.questions.filter((_, index) => index !== questionIndex) }))}>Remove question</button>
            </div>
          </fieldset>
        ))}
        <div className="form-actions">
          <button className="secondary-button" type="button" disabled={form.questions.length >= 50} onClick={() => setForm(current => ({ ...current, questions: [...current.questions, newQuizQuestion()] }))}>Add question</button>
          <button className="primary-button" disabled={busy || !form.courseId || !form.competencyIds.length}>{editingId ? 'Save quiz' : 'Publish quiz'}</button>
          {editingId && <button className="secondary-button" type="button" onClick={reset}>Cancel</button>}
        </div>
        {editingId && <p className="helper-text">Quizzes with saved student attempts are locked to preserve assessment history.</p>}
      </form></Panel>
      <ManagedList title="Quizzes" items={data.quizzes} onEdit={edit} onArchive={id => runAction(() => api.instructor.archiveQuiz(id), 'Quiz archived.')} busy={busy} />
    </>
  )
}

function InstructorChallenges({ data, runAction, busy }) {
  const competencies = data.competencies || []
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState({
    title: '', description: '', instructions: '', difficulty: 'beginner', language: 'javascript',
    points: 25, competencyIds: [], status: 'published',
    testCases: [{ input: '[]', expectedOutput: '', hidden: false }],
  })
  function reset() {
    setEditingId(null)
    setForm({
      title: '', description: '', instructions: '', difficulty: 'beginner', language: 'javascript',
      points: 25, competencyIds: [], status: 'published',
      testCases: [{ input: '[]', expectedOutput: '', hidden: false }],
    })
  }
  function edit(challenge) {
    setEditingId(challenge.id)
    setForm({
      title: challenge.title,
      description: challenge.description,
      instructions: challenge.instructions,
      difficulty: challenge.difficulty,
      language: challenge.language,
      points: challenge.points,
      competencyIds: challenge.competencyIds,
      status: challenge.status,
      testCases: challenge.testCases.map(testCase => ({
        ...testCase,
        input: typeof testCase.input === 'string' ? testCase.input : JSON.stringify(testCase.input),
      })),
    })
  }
  async function save(event) {
    event.preventDefault()
    const challenge = {
      ...form,
      points: Number(form.points),
    }
    const result = await runAction(
      () => editingId
        ? api.instructor.updateChallenge(editingId, challenge)
        : api.instructor.createChallenge(challenge),
      editingId ? 'Coding challenge updated.' : 'Coding challenge published.',
    )
    if (result) reset()
  }
  return (
    <>
      <PageHeading title="Coding Challenge Management" subtitle="Publish exercises and sample/hidden test data. Submitted code is never run by Express." />
      <Panel title={editingId ? 'Edit coding challenge' : 'Create a coding challenge'}><form className="form-grid manager-form" onSubmit={save}>
        <label>Title<input value={form.title} onChange={event => setForm({ ...form, title: event.target.value })} minLength={3} maxLength={160} required /></label>
        <label>Competencies<select multiple size="4" value={form.competencyIds.map(String)} onChange={event => setForm({ ...form, competencyIds: Array.from(event.target.selectedOptions, option => Number(option.value)) })} required>{competencies.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select><small>Use Ctrl or Command to select multiple competencies.</small></label>
        <label>Difficulty<select value={form.difficulty} onChange={event => setForm({ ...form, difficulty: event.target.value })}><option>beginner</option><option>intermediate</option><option>advanced</option></select></label>
        <label>Language<select value={form.language} onChange={event => setForm({ ...form, language: event.target.value })}><option>javascript</option><option>python</option></select></label>
        <label>Points<input type="number" min="0" max="1000" value={form.points} onChange={event => setForm({ ...form, points: event.target.value })} required /></label>
        <label>Status<select value={form.status} onChange={event => setForm({ ...form, status: event.target.value })}><option value="published">published</option><option value="draft">draft</option><option value="archived">archived</option></select></label>
        <label className="full-field">Description<input value={form.description} onChange={event => setForm({ ...form, description: event.target.value })} minLength={10} maxLength={2000} required /></label>
        <label className="full-field">Instructions<textarea rows={4} value={form.instructions} onChange={event => setForm({ ...form, instructions: event.target.value })} minLength={10} maxLength={10000} required /></label>
        {form.testCases.map((testCase, index) => (
          <fieldset className="question-block manager-question full-field" key={index}>
            <legend>Test case {index + 1}</legend>
            <div className="form-grid">
              <label>Input (JSON)<textarea rows={2} value={testCase.input} onChange={event => setForm(current => ({ ...current, testCases: current.testCases.map((item, itemIndex) => itemIndex === index ? { ...item, input: event.target.value } : item) }))} maxLength={2000} required /></label>
              <label>Expected output<input value={testCase.expectedOutput} onChange={event => setForm(current => ({ ...current, testCases: current.testCases.map((item, itemIndex) => itemIndex === index ? { ...item, expectedOutput: event.target.value } : item) }))} maxLength={2000} required /></label>
              <label className="checkbox-field"><input type="checkbox" checked={testCase.hidden} onChange={event => setForm(current => ({ ...current, testCases: current.testCases.map((item, itemIndex) => itemIndex === index ? { ...item, hidden: event.target.checked } : item) }))} /> Hidden from students</label>
            </div>
            <button className="text-button" type="button" disabled={form.testCases.length <= 1} onClick={() => setForm(current => ({ ...current, testCases: current.testCases.filter((_, itemIndex) => itemIndex !== index) }))}>Remove test case</button>
          </fieldset>
        ))}
        <div className="form-actions">
          <button className="secondary-button" type="button" disabled={form.testCases.length >= 30} onClick={() => setForm(current => ({ ...current, testCases: [...current.testCases, { input: '[]', expectedOutput: '', hidden: true }] }))}>Add test case</button>
          <button className="primary-button" disabled={busy || !form.competencyIds.length}>{editingId ? 'Save challenge' : 'Publish challenge'}</button>
          {editingId && <button className="secondary-button" type="button" onClick={reset}>Cancel</button>}
        </div>
      </form></Panel>
      <ManagedList title="Challenges" items={data.challenges} onEdit={edit} onArchive={id => runAction(() => api.instructor.archiveChallenge(id), 'Challenge archived.')} busy={busy} />
    </>
  )
}

function ManagedList({ title, items = [], onEdit, onArchive, busy }) {
  return <Panel title={title}><div className="simple-list">{items.map(item => <div className="simple-list-row manager-row" key={item.id}><strong>{item.title}</strong><span>{item.status}{item.difficulty ? ` · ${item.difficulty}` : ''}{item.questionCount ? ` · ${item.questionCount} questions` : ''}</span><div>{onEdit && <button className="text-button" disabled={busy} onClick={() => onEdit(item)}>Edit</button>}{item.status !== 'archived' && <button className="delete-button" disabled={busy} onClick={() => onArchive(item.id)}>Archive</button>}</div></div>)}{!items.length && <Empty>No records yet.</Empty>}</div></Panel>
}

function InstructorAssignments({ data, runAction, busy }) {
  const [form, setForm] = useState({ cohortId: '', type: 'activity', resourceId: '', title: '', instructions: '', dueAt: '' })
  const [editingId, setEditingId] = useState(null)
  const [editForm, setEditForm] = useState({ title: '', instructions: '' })
  const resources = form.type === 'activity' ? data.activities || [] : form.type === 'quiz' ? data.quizzes || [] : data.challenges || []
  async function submit(event) {
    event.preventDefault()
    const { dueAt, ...assignment } = form
    const result = await runAction(() => api.instructor.createAssignment({
      ...assignment,
      cohortId: Number(form.cohortId),
      resourceId: Number(form.resourceId),
      ...(dueAt ? { dueAt: new Date(dueAt).toISOString() } : {}),
    }), 'Assignment saved for the selected cohort.')
    if (result) setForm(current => ({ ...current, title: '', instructions: '', resourceId: '' }))
  }
  async function saveAssignment(event) {
    event.preventDefault()
    const result = await runAction(
      () => api.instructor.updateAssignment(editingId, editForm),
      'Assignment updated.',
    )
    if (result) setEditingId(null)
  }
  return (
    <>
      <PageHeading title="Assignments" subtitle="Assign activities and quizzes to students in a cohort." />
      <Panel title="Create assignment"><form className="form-grid manager-form" onSubmit={submit}><label>Cohort<select value={form.cohortId} onChange={event => setForm({ ...form, cohortId: event.target.value })} required><option value="">Select cohort</option>{(data.cohorts || []).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Type<select value={form.type} onChange={event => setForm({ ...form, type: event.target.value, resourceId: '' })}><option value="activity">Learning activity</option><option value="quiz">Quiz</option><option value="challenge">Coding challenge</option></select></label><label className="full-field">Learning record<select value={form.resourceId} onChange={event => setForm({ ...form, resourceId: event.target.value })} required><option value="">Select record</option>{resources.map(item => <option value={item.id} key={item.id}>{item.title}</option>)}</select></label><label className="full-field">Assignment title<input value={form.title} onChange={event => setForm({ ...form, title: event.target.value })} minLength={3} maxLength={160} required /></label><label className="full-field">Instructions<input value={form.instructions} onChange={event => setForm({ ...form, instructions: event.target.value })} maxLength={2000} /></label><label>Due date<input type="datetime-local" value={form.dueAt} onChange={event => setForm({ ...form, dueAt: event.target.value })} /></label><button className="primary-button" disabled={busy || !form.cohortId}>Save assignment</button></form></Panel>
      <Panel title="Saved assignments"><div className="simple-list">{(data.assignments || []).map(item => <div className="simple-list-row manager-row" key={item.id}>{editingId === item.id ? <form className="inline-edit" onSubmit={saveAssignment}><input aria-label="Assignment title" value={editForm.title} onChange={event => setEditForm({ ...editForm, title: event.target.value })} minLength={3} maxLength={160} required /><input aria-label="Assignment instructions" value={editForm.instructions} onChange={event => setEditForm({ ...editForm, instructions: event.target.value })} maxLength={2000} /><button className="text-button" disabled={busy}>Save</button><button type="button" className="text-button" onClick={() => setEditingId(null)}>Cancel</button></form> : <><strong>{item.title}</strong><span>{item.cohortName} · {item.type} · {item.assignedStudents} learners</span><small>{item.resourceTitle}{item.dueAt ? ` · due ${item.dueAt}` : ''}</small><div><button className="text-button" onClick={() => { setEditingId(item.id); setEditForm({ title: item.title, instructions: item.instructions || '' }) }}>Edit</button></div></>}</div>)}{!data.assignments?.length && <Empty>No assignments have been created.</Empty>}</div></Panel>
    </>
  )
}

function ReviewCard({ item, type, runAction, busy }) {
  const [score, setScore] = useState(75)
  const [feedback, setFeedback] = useState('')
  const [rubric, setRubric] = useState({ relevance: 3, clarity: 3, evidence: 3, communication: 3 })
  async function submit(event) {
    event.preventDefault()
    const review = type === 'code'
      ? { score: Number(score), feedback }
      : { score: Number(score), feedback, rubric: Object.fromEntries(Object.entries(rubric).map(([key, value]) => [key, Number(value)])) }
    const result = await runAction(
      () => type === 'code' ? api.instructor.reviewCode(item.id, review) : api.instructor.reviewInterview(item.id, review),
      'Review saved to the student record.',
    )
    if (result) setFeedback('')
  }
  return (
    <article className="review-card">
      <div><strong>{item.challengeTitle || item.scenarioTitle}</strong><span>{item.studentName} · {item.type || item.language}</span></div>
      {item.sourceCode && <details><summary>View submitted code</summary><pre>{item.sourceCode}</pre></details>}
      {item.response && <details><summary>View interview response</summary><p>{item.response}</p></details>}
      <form className="review-form" onSubmit={submit}>
        <label>Score<input type="number" min="0" max="100" value={score} onChange={event => setScore(event.target.value)} required /></label>
        {type === 'interview' && <div className="rubric-row">{Object.entries(rubric).map(([key, value]) => <label key={key}>{key}<select value={value} onChange={event => setRubric({ ...rubric, [key]: event.target.value })}>{[1, 2, 3, 4, 5].map(level => <option key={level}>{level}</option>)}</select></label>)}</div>}
        <label>Feedback<textarea rows={3} value={feedback} onChange={event => setFeedback(event.target.value)} minLength={10} maxLength={3000} required /></label>
        <button className="primary-button" disabled={busy}>Save evaluation</button>
      </form>
    </article>
  )
}

function InstructorReviews({ data, runAction, busy }) {
  return (
    <>
      <PageHeading title="Reviews" subtitle="Evaluate submissions from students in your assigned cohorts." />
      <Panel title="Coding submissions" subtitle="Code is displayed for human review; no code runs in the Express process.">
        <div className="review-list">{(data.codeReviews || []).map(item => <ReviewCard key={`code-${item.id}`} item={item} type="code" runAction={runAction} busy={busy} />)}{!data.codeReviews?.length && <Empty>No coding submissions are waiting for review.</Empty>}</div>
      </Panel>
      <Panel title="Interview responses"><div className="review-list">{(data.interviewReviews || []).map(item => <ReviewCard key={`interview-${item.id}`} item={item} type="interview" runAction={runAction} busy={busy} />)}{!data.interviewReviews?.length && <Empty>No interview responses are waiting for review.</Empty>}</div></Panel>
    </>
  )
}

function CompetencyReports({ data }) {
  return (
    <>
      <PageHeading title="Competency-Gap Reports" subtitle="Reports are limited to students in cohorts assigned to this instructor." />
      {(data.competencyReport || []).map(report => {
        const student = data.students?.find(item => item.id === report.studentId)
        return <Panel key={report.studentId} title={student?.fullName || `Student ${report.studentId}`} subtitle={student?.email}><div className="simple-list">{report.competencies.map(item => <div className="simple-list-row" key={item.id}><strong>{item.name}</strong><span>{item.needsAssessment ? 'Needs assessment' : `Gap: ${item.assessedScore}%`}</span><small>{item.completedActivities} learning activities completed</small></div>)}{!report.competencies.length && <Empty>No identified competency gaps for current evidence.</Empty>}</div></Panel>
      })}
      {!data.competencyReport?.length && <Empty>No cohort student records are available for reporting.</Empty>}
    </>
  )
}

function AiStudio({ data, runAction, busy }) {
  const [quizForm, setQuizForm] = useState({ courseId: '', topic: '', questionCount: 5, difficulty: 'beginner', competencyId: '' })
  const [challengeForm, setChallengeForm] = useState({ topic: '', difficulty: 'beginner', language: 'javascript', competencyId: '', points: 25 })
  const [generated, setGenerated] = useState('')
  const status = data.aiStatus
  async function generateQuiz(event) {
    event.preventDefault()
    const result = await runAction(() => api.instructor.generateQuiz({
      ...quizForm, courseId: Number(quizForm.courseId), questionCount: Number(quizForm.questionCount),
      competencyIds: [Number(quizForm.competencyId)],
    }), 'AI-generated quiz saved as a draft for instructor review.')
    if (result) setGenerated(`Quiz draft "${result.title}" created. Review and publish it in Quiz Management.`)
  }
  async function generateChallenge(event) {
    event.preventDefault()
    const result = await runAction(() => api.instructor.generateChallenge({
      ...challengeForm, points: Number(challengeForm.points), competencyId: Number(challengeForm.competencyId),
    }), 'AI-generated challenge saved as a draft for instructor review.')
    if (result) setGenerated(`Challenge draft "${result.title}" created. Review it in Coding Challenge Management.`)
  }
  return (
    <>
      <PageHeading title="AI Studio" subtitle="Real provider-backed generation. Generated materials are drafts and require instructor review." />
      <div className={`system-alert ${status?.configured ? 'success-alert' : 'warning-alert'}`}>
        {status?.configured ? `Connected to ${status.provider} (${status.model}). Credentials remain on the backend.` : 'AI provider is not configured. Set AI_PROVIDER=openai and AI_API_KEY in backend environment configuration. Generation is disabled until then.'}
      </div>
      {generated && <div className="result-banner">{generated}</div>}
      <div className="two-column-layout">
        <Panel title="Generate a quiz">
          <form className="stack-form" onSubmit={generateQuiz}>
            <label>Course<select value={quizForm.courseId} onChange={event => setQuizForm({ ...quizForm, courseId: event.target.value })} required><option value="">Select course</option>{(data.courses || []).map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
            <label>Topic<input value={quizForm.topic} onChange={event => setQuizForm({ ...quizForm, topic: event.target.value })} minLength={5} maxLength={300} required /></label>
            <label>Competency<select value={quizForm.competencyId} onChange={event => setQuizForm({ ...quizForm, competencyId: event.target.value })} required><option value="">Select competency</option>{(data.competencies || []).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
            <label>Question count<input type="number" min="3" max="20" value={quizForm.questionCount} onChange={event => setQuizForm({ ...quizForm, questionCount: event.target.value })} required /></label>
            <label>Difficulty<select value={quizForm.difficulty} onChange={event => setQuizForm({ ...quizForm, difficulty: event.target.value })}><option>beginner</option><option>intermediate</option><option>advanced</option></select></label>
            <button className="primary-button" disabled={busy || !status?.configured}>Generate quiz draft</button>
          </form>
        </Panel>
        <Panel title="Generate a coding challenge">
          <form className="stack-form" onSubmit={generateChallenge}>
            <label>Topic<input value={challengeForm.topic} onChange={event => setChallengeForm({ ...challengeForm, topic: event.target.value })} minLength={5} maxLength={300} required /></label>
            <label>Competency<select value={challengeForm.competencyId} onChange={event => setChallengeForm({ ...challengeForm, competencyId: event.target.value })} required><option value="">Select competency</option>{(data.competencies || []).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
            <label>Language<select value={challengeForm.language} onChange={event => setChallengeForm({ ...challengeForm, language: event.target.value })}><option>javascript</option><option>python</option></select></label>
            <label>Difficulty<select value={challengeForm.difficulty} onChange={event => setChallengeForm({ ...challengeForm, difficulty: event.target.value })}><option>beginner</option><option>intermediate</option><option>advanced</option></select></label>
            <button className="primary-button" disabled={busy || !status?.configured}>Generate challenge draft</button>
          </form>
        </Panel>
      </div>
    </>
  )
}

function AdminAccounts({ data, runAction, busy }) {
  const [form, setForm] = useState({ fullName: '', email: '', password: '', department: 'Information Technology', title: 'Instructor' })
  const [resetPasswords, setResetPasswords] = useState({})
  async function create(event) {
    event.preventDefault()
    const result = await runAction(() => api.admin.createInstructor(form), 'Instructor account created.')
    if (result) setForm(current => ({ ...current, fullName: '', email: '', password: '' }))
  }
  async function resetPassword(event, userId) {
    event.preventDefault()
    const result = await runAction(
      () => api.admin.resetUserPassword(userId, resetPasswords[userId]),
      'New password saved and previous sessions revoked.',
    )
    if (result) setResetPasswords(current => ({ ...current, [userId]: '' }))
  }
  return (
    <>
      <PageHeading title="Account Management" subtitle="Only administrators can create instructor accounts or disable accounts." />
      <Panel title="Create an instructor account"><form className="form-grid manager-form" onSubmit={create}><label>Full name<input value={form.fullName} onChange={event => setForm({ ...form, fullName: event.target.value })} minLength={2} maxLength={100} required /></label><label>Email<input type="email" value={form.email} onChange={event => setForm({ ...form, email: event.target.value })} maxLength={254} required /></label><label>Temporary password<input type="password" value={form.password} onChange={event => setForm({ ...form, password: event.target.value })} minLength={12} maxLength={128} required /></label><label>Department<input value={form.department} onChange={event => setForm({ ...form, department: event.target.value })} maxLength={120} required /></label><label>Title<input value={form.title} onChange={event => setForm({ ...form, title: event.target.value })} maxLength={80} required /></label><button className="primary-button" disabled={busy}>Create instructor</button></form></Panel>
      <Panel title="Accounts" subtitle="Existing passwords cannot be recovered. Set a new password only after verifying the account holder.">
        <div className="table-scroll"><table className="data-table"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Account actions</th></tr></thead><tbody>{(data.users || []).map(item => <tr key={item.id}><td>{item.fullName}</td><td>{item.email}</td><td>{item.role}</td><td>{item.active ? 'Active' : 'Disabled'}</td><td>{item.id !== data.currentUserId && <div className="account-actions"><button className="text-button" disabled={busy} onClick={() => runAction(() => api.admin.setUserStatus(item.id, !item.active), `Account ${item.active ? 'disabled' : 'enabled'}.`)}>{item.active ? 'Disable' : 'Enable'}</button><form className="inline-edit" onSubmit={event => resetPassword(event, item.id)}><input aria-label={`New password for ${item.email}`} type="password" autoComplete="new-password" minLength={12} maxLength={128} value={resetPasswords[item.id] || ''} onChange={event => setResetPasswords(current => ({ ...current, [item.id]: event.target.value }))} placeholder="New password (12+ chars)" required /><button className="text-button" disabled={busy}>Set password</button></form></div>}</td></tr>)}</tbody></table></div>
      </Panel>
    </>
  )
}

export function InstructorPage({ page, data, user, runAction, busy }) {
  switch (page) {
    case 'Students': return <InstructorStudents data={data} runAction={runAction} />
    case 'Cohorts': return <InstructorCohorts data={data} runAction={runAction} busy={busy} />
    case 'Courses': return <InstructorCourses data={data} runAction={runAction} busy={busy} />
    case 'Lessons': return <InstructorLessons data={data} runAction={runAction} busy={busy} />
    case 'Learning Activities': return <InstructorActivities data={data} runAction={runAction} busy={busy} />
    case 'Quizzes': return <InstructorQuizzes data={data} runAction={runAction} busy={busy} />
    case 'Coding Challenges': return <InstructorChallenges data={data} runAction={runAction} busy={busy} />
    case 'Assignments': return <InstructorAssignments data={data} runAction={runAction} busy={busy} />
    case 'Reviews': return <InstructorReviews data={data} runAction={runAction} busy={busy} />
    case 'Competency Reports': return <CompetencyReports data={data} />
    case 'AI Studio': return <AiStudio data={data} runAction={runAction} busy={busy} />
    case 'Accounts': return user.role === 'admin' ? <AdminAccounts data={{ ...data, currentUserId: user.id }} runAction={runAction} busy={busy} /> : <InstructorDashboard data={data} />
    default: return <InstructorDashboard data={data} />
  }
}
