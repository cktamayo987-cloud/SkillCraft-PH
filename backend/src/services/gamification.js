import { database } from '../config/database.js'

export function todayUtc() {
  return new Date().toISOString().slice(0, 10)
}

export function recordStudentDay(studentId, eventType, sourceId, activityDate = todayUtc()) {
  database.prepare(`
    INSERT OR IGNORE INTO student_activity_days (student_id, activity_date, event_type, source_id)
    VALUES (?, ?, ?, ?)
  `).run(studentId, activityDate, eventType, sourceId)
}

export function awardPoints(studentId, sourceType, sourceId, points, description) {
  return database.prepare(`
    INSERT OR IGNORE INTO point_transactions (student_id, source_type, source_id, points, description)
    VALUES (?, ?, ?, ?, ?)
  `).run(studentId, sourceType, sourceId, points, description).changes > 0
}

export function awardBadge(studentId, code) {
  return database.prepare(`
    INSERT OR IGNORE INTO student_badges (student_id, badge_id)
    SELECT ?, id FROM badge_definitions WHERE code = ?
  `).run(studentId, code).changes > 0
}

export function currentStreak(studentId, date = todayUtc()) {
  const rows = database.prepare(`
    SELECT DISTINCT activity_date AS day
    FROM student_activity_days
    WHERE student_id = ? AND activity_date <= ?
    ORDER BY activity_date DESC
  `).all(studentId, date)
  if (!rows.length) return 0
  const expectedStart = new Date(`${date}T00:00:00.000Z`)
  const latest = new Date(`${rows[0].day}T00:00:00.000Z`)
  if ((expectedStart - latest) / 86400000 > 1) return 0
  let streak = 0
  let expected = latest
  for (const row of rows) {
    const day = new Date(`${row.day}T00:00:00.000Z`)
    if (day.getTime() !== expected.getTime()) break
    streak += 1
    expected = new Date(expected.getTime() - 86400000)
  }
  return streak
}

export function checkStudentBadges(studentId) {
  const completedActivities = database.prepare(
    "SELECT COUNT(*) AS count FROM learning_progress WHERE student_id = ? AND status = 'completed'",
  ).get(studentId).count
  const perfectQuizzes = database.prepare(
    'SELECT COUNT(*) AS count FROM quiz_attempts WHERE student_id = ? AND score = 100',
  ).get(studentId).count
  const codingSubmissions = database.prepare(
    'SELECT COUNT(*) AS count FROM coding_submissions WHERE student_id = ?',
  ).get(studentId).count
  const interviews = database.prepare(
    "SELECT COUNT(*) AS count FROM interview_sessions WHERE student_id = ? AND status IN ('submitted', 'reviewed')",
  ).get(studentId).count

  if (completedActivities > 0) awardBadge(studentId, 'first-steps')
  if (perfectQuizzes > 0) awardBadge(studentId, 'quiz-ace')
  if (currentStreak(studentId) >= 7) awardBadge(studentId, 'week-of-learning')
  if (codingSubmissions > 0) awardBadge(studentId, 'code-submitter')
  if (interviews > 0) awardBadge(studentId, 'interview-practice')
}

export function gamificationSummary(studentId) {
  const points = database.prepare(
    'SELECT COALESCE(SUM(points), 0) AS total FROM point_transactions WHERE student_id = ?',
  ).get(studentId).total
  const badges = database.prepare(`
    SELECT b.code, b.title, b.description, b.icon, sb.awarded_at AS awardedAt
    FROM student_badges sb
    JOIN badge_definitions b ON b.id = sb.badge_id
    WHERE sb.student_id = ?
    ORDER BY sb.awarded_at DESC, b.id
  `).all(studentId)
  const history = database.prepare(`
    SELECT source_type AS sourceType, points, description, created_at AS createdAt
    FROM point_transactions
    WHERE student_id = ?
    ORDER BY created_at DESC, id DESC
    LIMIT 15
  `).all(studentId)
  return {
    points,
    level: Math.floor(points / 100) + 1,
    pointsToNextLevel: 100 - (points % 100),
    streak: currentStreak(studentId),
    badges,
    history,
  }
}
