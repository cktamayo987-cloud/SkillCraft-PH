import { useEffect, useState } from 'react'
import { api } from './api.js'
import AuthPage from './AuthPage.jsx'
import { InstructorPage, StudentPage } from './PortalPages.jsx'
import './App.css'

const studentNavigation = [
  ['Dashboard', 'grid'],
  ['Micro-learning', 'spark'],
  ['Courses', 'book'],
  ['Lessons', 'play'],
  ['Daily Quizzes', 'quiz'],
  ['Coding Challenges', 'code'],
  ['Interview Practice', 'chat'],
  ['Competency Progress', 'chart'],
  ['Achievements', 'award'],
  ['Student Progress', 'progress'],
]

const instructorNavigation = [
  ['Dashboard', 'grid'],
  ['Students', 'users'],
  ['Cohorts', 'groups'],
  ['Courses', 'book'],
  ['Lessons', 'play'],
  ['Learning Activities', 'spark'],
  ['Quizzes', 'quiz'],
  ['Coding Challenges', 'code'],
  ['Assignments', 'tasks'],
  ['Reviews', 'chat'],
  ['Competency Reports', 'chart'],
  ['AI Studio', 'spark'],
  ['Accounts', 'users'],
]

const studentLoaders = {
  dashboard: api.capstone.dashboard,
  courses: api.courses,
  lessons: api.lessons,
  quizzes: api.quizzes,
  progress: api.progress,
  activities: api.capstone.activities,
  dailyActivities: api.capstone.dailyActivities,
  dailyQuizzes: api.capstone.dailyQuizzes,
  assignments: api.capstone.assignments,
  competencies: api.capstone.competencies,
  gamification: api.capstone.gamification,
  leaderboard: api.capstone.leaderboard,
  challenges: api.capstone.challenges,
  submissions: api.capstone.submissions,
  interviewScenarios: api.capstone.interviewScenarios,
  interviews: api.capstone.interviews,
  runtimeStatus: api.capstone.runtimeStatus,
}

const instructorLoaders = {
  dashboard: api.instructor.dashboard,
  cohorts: api.instructor.cohorts,
  students: api.instructor.students,
  competencies: api.instructor.competencies,
  assignments: api.instructor.assignments,
  activities: api.instructor.activities,
  quizzes: api.instructor.quizzes,
  challenges: api.instructor.challenges,
  codeReviews: api.instructor.codeReviews,
  interviewReviews: api.instructor.interviewReviews,
  competencyReport: api.instructor.competencyReport,
  courses: api.courses,
  lessons: api.lessons,
  aiStatus: api.instructor.aiStatus,
}

async function loadPortalData(role) {
  const loaders = role === 'student' ? studentLoaders : { ...instructorLoaders }
  if (role === 'admin') loaders.users = api.admin.users
  const entries = Object.entries(loaders)
  const results = await Promise.allSettled(entries.map(([, load]) => load()))
  const data = {}
  const errors = []
  results.forEach((result, index) => {
    const [key] = entries[index]
    if (result.status === 'fulfilled') data[key] = result.value
    else errors.push(`${key}: ${result.reason.message}`)
  })
  return { data, errors }
}

function App() {
  const [user, setUser] = useState(null)
  const [checkingSession, setCheckingSession] = useState(true)
  const [connectionError, setConnectionError] = useState('')
  const [page, setPage] = useState('Dashboard')
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [data, setData] = useState({})
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [loadErrors, setLoadErrors] = useState([])
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let active = true
    api.auth.me()
      .then(result => {
        if (active) setUser(result.user)
      })
      .catch(error => {
        if (active && error.status !== 401) setConnectionError(error.message)
      })
      .finally(() => {
        if (active) setCheckingSession(false)
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!user) return undefined
    let active = true
    loadPortalData(user.role)
      .then(result => {
        if (active) {
          setData(result.data)
          setLoadErrors(result.errors)
        }
      })
      .catch(error => {
        if (active) setLoadErrors([error.message])
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [user])

  async function refresh() {
    if (!user) return
    const result = await loadPortalData(user.role)
    setData(result.data)
    setLoadErrors(result.errors)
  }

  async function runAction(action, successMessage) {
    setBusy(true)
    setActionError('')
    setNotice('')
    try {
      const result = await action()
      await refresh()
      setNotice(successMessage || 'Saved.')
      return result
    } catch (error) {
      setActionError(error.message)
      return null
    } finally {
      setBusy(false)
    }
  }

  async function logout() {
    setBusy(true)
    setActionError('')
    try {
      await api.auth.logout()
      setUser(null)
      setData({})
      setLoadErrors([])
      setLoading(false)
      setPage('Dashboard')
      setNotice('')
    } catch (error) {
      setActionError(error.message)
    } finally {
      setBusy(false)
    }
  }

  function navigate(nextPage) {
    setPage(nextPage)
    setMobileNavOpen(false)
    setActionError('')
    setNotice('')
  }

  if (checkingSession) {
    return <main className="app-loading"><span className="loading-spinner" />Checking your session…</main>
  }

  if (!user) {
    return <AuthPage onAuthenticated={account => {
      setConnectionError('')
      setLoading(true)
      setUser(account)
    }} connectionError={connectionError} />
  }

  const instructorView = user.role !== 'student'
  const navigation = instructorView ? instructorNavigation : studentNavigation
  const availableNavigation = instructorView && user.role !== 'admin'
    ? navigation.filter(([name]) => name !== 'Accounts')
    : navigation
  const pageExists = availableNavigation.some(([name]) => name === page)
  const currentPage = pageExists ? page : 'Dashboard'
  const initial = user.fullName?.trim()?.charAt(0)?.toUpperCase() || 'S'

  return (
    <div className="app-shell skillcraft-shell">
      <aside className={`sidebar ${mobileNavOpen ? 'open' : ''}`}>
        <button className="sidebar-close" onClick={() => setMobileNavOpen(false)} aria-label="Close navigation">×</button>
        <div className="brand">
          <div className="brand-mark">S</div>
          <div>
            <strong>SkillCraft PH</strong>
            <span>Internship Readiness</span>
          </div>
        </div>
        <nav className="nav-list" aria-label="Main navigation">
          <p className="nav-label">{instructorView ? 'INSTRUCTOR PORTAL' : 'STUDENT PORTAL'}</p>
          {availableNavigation.map(([name, icon]) => (
            <button
              key={name}
              className={`nav-item ${currentPage === name ? 'active' : ''}`}
              onClick={() => navigate(name)}
            >
              <Icon name={icon} />
              <span>{name}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-profile">
          <div className="avatar">{initial}</div>
          <div className="sidebar-user-copy">
            <strong>{user.fullName}</strong>
            <span>{user.role}</span>
          </div>
          <button className="logout-button" onClick={logout} disabled={busy} title="Sign out" aria-label="Sign out">
            <Icon name="logout" />
          </button>
        </div>
      </aside>

      {mobileNavOpen && <button className="nav-backdrop" onClick={() => setMobileNavOpen(false)} aria-label="Close navigation" />}

      <main className="main-content">
        <header className="topbar">
          <button className="menu-button" onClick={() => setMobileNavOpen(true)} aria-label="Open navigation">
            <Icon name="menu" />
          </button>
          <div className="topbar-title">
            <span>{instructorView ? 'INSTRUCTOR PORTAL' : 'STUDENT PORTAL'}</span>
            <strong>{currentPage}</strong>
          </div>
          <div className="topbar-actions">
            <span className="connection-indicator"><i /> Database-backed</span>
            <div className="topbar-avatar">{initial}</div>
            <button className="topbar-logout" onClick={logout} disabled={busy}>Sign out</button>
          </div>
        </header>

        <div className="page-content">
          {loadErrors.length > 0 && (
            <div className="system-alert warning-alert" role="status">
              <div><strong>Some sections could not load.</strong><span>{loadErrors.join(' · ')}</span></div>
              <button className="secondary-button" onClick={refresh}>Retry</button>
            </div>
          )}
          {actionError && <div className="system-alert error-alert" role="alert">{actionError}</div>}
          {notice && <div className="system-alert success-alert" role="status">{notice}</div>}
          {loading && <div className="inline-loading"><span className="loading-spinner" />Loading saved records…</div>}
          {instructorView
            ? <InstructorPage page={currentPage} data={data} user={user} runAction={runAction} busy={busy} />
            : <StudentPage page={currentPage} data={data} runAction={runAction} busy={busy} navigate={navigate} />}
          <footer className="app-footer">SkillCraft PH · Micro-learning and internship readiness for IT students</footer>
        </div>
      </main>
    </div>
  )
}

function Icon({ name }) {
  const icons = {
    grid: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
    book: <><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H11v16H6.5A2.5 2.5 0 0 0 4 21.5z" /><path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H13v16h4.5a2.5 2.5 0 0 1 2.5 2.5z" /></>,
    play: <><circle cx="12" cy="12" r="9" /><path d="m10 8 6 4-6 4z" /></>,
    quiz: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="m8 9 2 2 4-5M8 15h8M8 18h5" /></>,
    chart: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
    progress: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    spark: <><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" /><path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z" /></>,
    code: <><path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 5l-4 14" /></>,
    chat: <><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-3 2v-6a7.5 7.5 0 1 1 17-3.5Z" /><path d="M8 11h.01M12 11h.01M16 11h.01" /></>,
    award: <><circle cx="12" cy="8" r="5" /><path d="m8.5 12-1 9 4.5-2.5 4.5 2.5-1-9" /></>,
    users: <><circle cx="9" cy="8" r="3" /><path d="M3 20v-1a6 6 0 0 1 12 0v1M16 5.5a3 3 0 0 1 0 5.8M18 14a5 5 0 0 1 3 5v1" /></>,
    groups: <><circle cx="9" cy="8" r="3" /><circle cx="17" cy="9" r="2.5" /><path d="M3 20v-1a6 6 0 0 1 12 0v1M16 16a5 5 0 0 1 5 3v1" /></>,
    tasks: <><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" /></>,
    logout: <><path d="M10 17l5-5-5-5M15 12H3M12 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7" /></>,
    menu: <><path d="M4 6h16M4 12h16M4 18h16" /></>,
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {icons[name] || icons.grid}
    </svg>
  )
}

export default App
