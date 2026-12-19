import { SESSION_COOKIE, findSession } from '../auth/service.js'

function readCookie(request, name) {
  const cookies = request.headers.cookie?.split(';') || []
  for (const cookie of cookies) {
    const separator = cookie.indexOf('=')
    if (separator < 0 || cookie.slice(0, separator).trim() !== name) continue
    return cookie.slice(separator + 1).trim()
  }
  return null
}

export function requireAuth(request, response, next) {
  const user = findSession(readCookie(request, SESSION_COOKIE))
  if (!user) {
    response.status(401).json({ error: { message: 'Please sign in to continue.' } })
    return
  }
  request.user = user
  request.studentId = user.role === 'student' ? user.id : null
  next()
}

export function requireRole(...roles) {
  return (request, response, next) => {
    if (!request.user || !roles.includes(request.user.role)) {
      response.status(403).json({ error: { message: 'You do not have permission to access this resource.' } })
      return
    }
    next()
  }
}

export function verifyRequestOrigin(request, response, next) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) {
    next()
    return
  }
  const origin = request.get('origin')
  if (!origin) {
    next()
    return
  }
  const configuredOrigin = process.env.FRONTEND_ORIGIN || 'http://127.0.0.1:5173'
  const allowedOrigins = new Set([
    configuredOrigin,
    'http://localhost:5173',
    `http://127.0.0.1:${process.env.PORT || 4000}`,
    `http://localhost:${process.env.PORT || 4000}`,
  ])
  if (!allowedOrigins.has(origin)) {
    response.status(403).json({ error: { message: 'Request origin is not allowed.' } })
    return
  }
  next()
}
