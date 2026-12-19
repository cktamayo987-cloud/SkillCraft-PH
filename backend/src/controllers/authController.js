import { database } from '../config/database.js'
import {
  createSession,
  createStudentAccount,
  findSession,
  getPublicUser,
  normalizeEmail,
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  sessionHash,
  verifyPassword,
} from '../auth/service.js'

function setSessionCookie(response, token, maxAge = SESSION_TTL_SECONDS) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : ''
  response.append(
    'Set-Cookie',
    `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}`,
  )
}

function readCookie(request) {
  const cookies = request.headers.cookie?.split(';') || []
  for (const cookie of cookies) {
    const separator = cookie.indexOf('=')
    if (separator >= 0 && cookie.slice(0, separator).trim() === SESSION_COOKIE) {
      return cookie.slice(separator + 1).trim()
    }
  }
  return null
}

export async function register(request, response) {
  const input = request.validated
  const user = await createStudentAccount(input)
  const session = await createSession(user.id)
  setSessionCookie(response, session.token)
  response.status(201).json({ data: { user } })
}

export async function login(request, response) {
  const email = normalizeEmail(request.validated.email)
  const user = database.prepare(`
    SELECT id, password_hash AS passwordHash
    FROM users
    WHERE email = ? AND is_active = 1
  `).get(email)
  const valid = await verifyPassword(request.validated.password, user?.passwordHash)
  if (!valid) {
    response.status(401).json({ error: { message: 'Email or password is incorrect.' } })
    return
  }
  const session = await createSession(user.id)
  setSessionCookie(response, session.token)
  response.json({ data: { user: getPublicUser(user.id) } })
}

export function currentSession(request, response) {
  const session = findSession(readCookie(request))
  response.json({ data: { user: session ? getPublicUser(session.id) : null } })
}

export function logout(request, response) {
  const token = readCookie(request)
  if (token) database.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sessionHash(token))
  setSessionCookie(response, '', 0)
  response.json({ data: { loggedOut: true } })
}

export function bootstrapStatus(request, response) {
  const adminCount = database.prepare(
    "SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND is_active = 1",
  ).get().count
  response.json({ data: { administratorConfigured: adminCount > 0 } })
}
