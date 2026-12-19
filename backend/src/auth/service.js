import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { database } from '../config/database.js'
import { HttpError } from '../middleware/errors.js'

const scryptAsync = promisify(scrypt)
export const SESSION_COOKIE = 'skillcraft_session'
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex')
  const derivedKey = await scryptAsync(password, salt, 64)
  return `scrypt$${salt}$${derivedKey.toString('hex')}`
}

export async function verifyPassword(password, storedHash) {
  if (typeof storedHash !== 'string') return false
  const [algorithm, salt, keyHex] = storedHash.split('$')
  if (algorithm !== 'scrypt' || !salt || !/^[a-f0-9]{128}$/i.test(keyHex || '')) return false
  const actual = await scryptAsync(password, salt, 64)
  const expected = Buffer.from(keyHex, 'hex')
  return timingSafeEqual(actual, expected)
}

export function normalizeEmail(email) {
  return email.trim().toLowerCase()
}

export async function createStudentAccount({ fullName, email, password, program, inviteCode }) {
  const cohort = inviteCode
    ? database.prepare(`
      SELECT id FROM cohorts WHERE invite_code = ? AND status = 'active'
    `).get(inviteCode.trim().toUpperCase())
    : null
  if (inviteCode && !cohort) throw new HttpError(400, 'The cohort invitation code is invalid or inactive.')
  const passwordHash = await hashPassword(password)
  database.exec('BEGIN IMMEDIATE')
  try {
    const result = database.prepare(`
      INSERT INTO users (full_name, email, password_hash, role)
      VALUES (?, ?, ?, 'student')
    `).run(fullName.trim(), normalizeEmail(email), passwordHash)
    const userId = Number(result.lastInsertRowid)
    database.prepare(`
      INSERT INTO students (id, full_name, email)
      VALUES (?, ?, ?)
    `).run(userId, fullName.trim(), normalizeEmail(email))
    database.prepare(`
      INSERT INTO student_profiles (user_id, program)
      VALUES (?, ?)
    `).run(userId, program || 'Information Technology')
    if (cohort) {
      database.prepare(`
        INSERT INTO cohort_members (cohort_id, student_id) VALUES (?, ?)
      `).run(cohort.id, userId)
    }
    database.exec('COMMIT')
    return getPublicUser(userId)
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
}

export async function createInstructorAccount({ fullName, email, password, department, title }) {
  const passwordHash = await hashPassword(password)
  database.exec('BEGIN IMMEDIATE')
  try {
    const result = database.prepare(`
      INSERT INTO users (full_name, email, password_hash, role)
      VALUES (?, ?, ?, 'instructor')
    `).run(fullName.trim(), normalizeEmail(email), passwordHash)
    const userId = Number(result.lastInsertRowid)
    database.prepare(`
      INSERT INTO instructor_profiles (user_id, department, title)
      VALUES (?, ?, ?)
    `).run(userId, department || 'Information Technology', title || 'Instructor')
    database.exec('COMMIT')
    return getPublicUser(userId)
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
}

export async function createAdminAccount({ fullName, email, password }) {
  const passwordHash = await hashPassword(password)
  const result = database.prepare(`
    INSERT INTO users (full_name, email, password_hash, role)
    VALUES (?, ?, ?, 'admin')
  `).run(fullName.trim(), normalizeEmail(email), passwordHash)
  return getPublicUser(Number(result.lastInsertRowid))
}

export function getPublicUser(userId) {
  const row = database.prepare(`
    SELECT id, full_name AS fullName, email, role, created_at AS createdAt
    FROM users WHERE id = ? AND is_active = 1
  `).get(userId)
  if (!row) return null
  if (row.role === 'student') {
    row.program = database.prepare(
      'SELECT program FROM student_profiles WHERE user_id = ?',
    ).get(userId)?.program || 'Information Technology'
  }
  if (row.role === 'instructor') {
    const profile = database.prepare(
      'SELECT department, title FROM instructor_profiles WHERE user_id = ?',
    ).get(userId)
    row.department = profile?.department || 'Information Technology'
    row.title = profile?.title || 'Instructor'
  }
  return row
}

export async function createSession(userId) {
  const token = randomBytes(32).toString('base64url')
  const tokenHash = createHash('sha256').update(token).digest('hex')
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS
  database.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Math.floor(Date.now() / 1000))
  database.prepare(`
    INSERT INTO sessions (token_hash, user_id, expires_at)
    VALUES (?, ?, ?)
  `).run(tokenHash, userId, expiresAt)
  return { token, expiresAt }
}

export function sessionHash(token) {
  return createHash('sha256').update(token).digest('hex')
}

export function findSession(token) {
  if (!token) return null
  return database.prepare(`
    SELECT u.id, u.full_name AS fullName, u.email, u.role
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ? AND u.is_active = 1
  `).get(sessionHash(token), Math.floor(Date.now() / 1000)) || null
}

export function revokeSession(token) {
  if (!token) return
  database.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sessionHash(token))
}
