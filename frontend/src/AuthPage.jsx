import { useState } from 'react'
import { api } from './api.js'
import './AuthPage.css'

export default function AuthPage({ onAuthenticated, connectionError }) {
  const [mode, setMode] = useState('login')
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [program, setProgram] = useState('Information Technology')
  const [inviteCode, setInviteCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      const result = mode === 'login'
        ? await api.auth.login({ email, password })
        : await api.auth.register({
          fullName,
          email,
          password,
          program,
          ...(inviteCode.trim() ? { inviteCode: inviteCode.trim().toUpperCase() } : {}),
        })
      onAuthenticated(result.user)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  function changeMode(nextMode) {
    setError('')
    setMode(nextMode)
  }

  return (
    <main className="auth-page">
      <section className="auth-brand-panel">
        <div className="auth-brand">
          <div className="auth-brand-mark">S</div>
          <div>
            <strong>SkillCraft PH</strong>
            <span>Learn. Practice. Get internship-ready.</span>
          </div>
        </div>
        <div className="auth-message">
          <span className="auth-eyebrow">IT SKILLS, BUILT DAILY</span>
          <h1>Small steps.<br />Real career momentum.</h1>
          <p>Practice technical skills, track your growth, and prepare for your next opportunity.</p>
        </div>
        <div className="auth-brand-footer">Micro-learning · Technical practice · Internship readiness</div>
      </section>

      <section className="auth-form-panel">
        <div className="auth-form-wrap">
          <p className="auth-eyebrow">{mode === 'login' ? 'WELCOME BACK' : 'GET STARTED'}</p>
          <h2>{mode === 'login' ? 'Sign in to SkillCraft' : 'Create your student account'}</h2>
          <p className="auth-subtitle">
            {mode === 'login'
              ? 'Continue your learning and internship preparation.'
              : 'Student registration is open. Instructor accounts are created by an administrator.'}
          </p>
          {connectionError && <div className="auth-error" role="alert">Cannot connect to SkillCraft PH: {connectionError}</div>}

          <div className="auth-tabs" role="tablist" aria-label="Account action">
            <button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => changeMode('login')}>
              Sign in
            </button>
            <button type="button" className={mode === 'register' ? 'active' : ''} onClick={() => changeMode('register')}>
              Register
            </button>
          </div>

          <form className="auth-form" onSubmit={submit}>
            {mode === 'register' && (
              <>
                <label>
                  Full name
                  <input value={fullName} onChange={event => setFullName(event.target.value)} autoComplete="name" minLength={2} maxLength={100} required />
                </label>
                <label>
                  Program
                  <input value={program} onChange={event => setProgram(event.target.value)} maxLength={120} required />
                </label>
              </>
            )}
            <label>
              Email address
              <input type="email" value={email} onChange={event => setEmail(event.target.value)} autoComplete="email" maxLength={254} required />
            </label>
            <label>
              Password
              <input
                type="password"
                value={password}
                onChange={event => setPassword(event.target.value)}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                minLength={mode === 'register' ? 10 : 1}
                maxLength={128}
                required
              />
              {mode === 'register' && <small>Use at least 10 characters.</small>}
            </label>
            {mode === 'register' && (
              <label>
                Cohort invite code <span className="optional-label">Optional</span>
                <input value={inviteCode} onChange={event => setInviteCode(event.target.value)} autoComplete="off" maxLength={20} />
              </label>
            )}

            {error && <div className="auth-error" role="alert">{error}</div>}
            <button className="auth-submit" type="submit" disabled={busy}>
              {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create student account'}
            </button>
          </form>

          <p className="auth-security-note">Your account is protected with server-side password hashing and a secure session cookie.</p>
        </div>
      </section>
    </main>
  )
}
