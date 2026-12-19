import { database, DEMO_STUDENT_ID } from '../config/database.js'
import { HttpError } from '../middleware/errors.js'
import { awardPoints, checkStudentBadges, recordStudentDay } from '../services/gamification.js'

function courseRows(studentId = DEMO_STUDENT_ID) {
  return database.prepare(`
    SELECT c.id, c.title, c.description, c.category, c.color,
      COUNT(DISTINCT l.id) AS lesson_count,
      COUNT(DISTINCT p.lesson_id) AS completed_lessons,
      CASE WHEN COUNT(DISTINCT l.id) = 0 THEN 0
        ELSE ROUND(COUNT(DISTINCT p.lesson_id) * 100.0 / COUNT(DISTINCT l.id))
      END AS progress
    FROM courses c
    LEFT JOIN lessons l ON l.course_id = c.id
    LEFT JOIN lesson_progress p ON p.lesson_id = l.id AND p.student_id = ?
    GROUP BY c.id
    ORDER BY c.id
  `).all(studentId).map(row => ({
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    color: row.color,
    progress: row.progress,
    lessonCount: row.lesson_count,
    completedLessons: row.completed_lessons,
  }))
}

function lessonRows(courseId, studentId = DEMO_STUDENT_ID) {
  const filter = courseId ? 'WHERE l.course_id = ?' : ''
  const params = courseId ? [studentId, courseId] : [studentId]
  return database.prepare(`
    SELECT l.id, l.course_id AS courseId, l.title, l.description, l.duration,
      c.title AS courseTitle,
      CASE WHEN p.lesson_id IS NULL THEN 0 ELSE 1 END AS completed
    FROM lessons l
    JOIN courses c ON c.id = l.course_id
    LEFT JOIN lesson_progress p ON p.lesson_id = l.id AND p.student_id = ?
    ${filter}
    ORDER BY l.course_id, l.id
  `).all(...params).map(row => ({
    ...row,
    completed: Boolean(row.completed),
    materials: database.prepare(`
      SELECT id, title, material_type AS type, url, description
      FROM learning_materials
      WHERE lesson_id = ? OR (lesson_id IS NULL AND course_id = ?)
      ORDER BY id
    `).all(row.id, row.courseId),
  }))
}

function quizRows(studentId = DEMO_STUDENT_ID) {
  return database.prepare(`
    SELECT q.id, q.course_id AS courseId, c.title AS courseTitle, q.title, q.difficulty,
      q.due_date AS due,
      (SELECT COUNT(*) FROM quiz_questions WHERE quiz_id = q.id) AS questions,
      (SELECT score FROM quiz_attempts a
       WHERE a.quiz_id = q.id AND a.student_id = ?
       ORDER BY a.submitted_at DESC, a.id DESC LIMIT 1) AS score,
      (SELECT submitted_at FROM quiz_attempts a
       WHERE a.quiz_id = q.id AND a.student_id = ?
       ORDER BY a.submitted_at DESC, a.id DESC LIMIT 1) AS lastAttempt
    FROM quizzes q
    JOIN courses c ON c.id = q.course_id
    WHERE q.status = 'published'
    ORDER BY q.id
  `).all(studentId, studentId)
}

function studentProfile(studentId = DEMO_STUDENT_ID) {
  const row = database.prepare(
    'SELECT id, full_name AS fullName, email FROM students WHERE id = ?',
  ).get(studentId)
  if (!row) throw new HttpError(404, 'Student not found.')
  return row
}

function materialRow(id) {
  return database.prepare(`
    SELECT m.id, m.course_id AS courseId, m.lesson_id AS lessonId, m.title,
      m.material_type AS type, m.url, m.description,
      c.title AS courseTitle, l.title AS lessonTitle
    FROM learning_materials m
    LEFT JOIN courses c ON c.id = m.course_id
    LEFT JOIN lessons l ON l.id = m.lesson_id
    WHERE m.id = ?
  `).get(id)
}

function requiredRecord(table, id, label) {
  const row = database.prepare(`SELECT id FROM ${table} WHERE id = ?`).get(id)
  if (!row) throw new HttpError(404, `${label} not found.`)
  return row
}

export function getHealth(request, response) {
  response.json({ data: { status: 'ok', database: 'connected' } })
}

export function getProfile(request, response) {
  response.json({ data: studentProfile(request.user.id) })
}

export function updateProfile(request, response) {
  const { fullName, email } = request.validated
  database.prepare('UPDATE users SET full_name = ?, email = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
    .run(fullName, email, request.user.id)
  database.prepare('UPDATE students SET full_name = ?, email = ? WHERE id = ?')
    .run(fullName, email, request.user.id)
  response.json({ data: studentProfile(request.user.id) })
}

export function getCourses(request, response) {
  response.json({ data: courseRows(request.user.id) })
}

export function getCourse(request, response) {
  const course = courseRows(request.user.id).find(item => item.id === request.id)
  if (!course) throw new HttpError(404, 'Course not found.')
  response.json({ data: course })
}

export function createCourse(request, response) {
  const { title, description, category } = request.validated
  const color = ['blue', 'green', 'purple', 'orange'][courseRows(request.user.id).length % 4]
  const result = database.prepare(
    'INSERT INTO courses (title, description, category, color) VALUES (?, ?, ?, ?)',
  ).run(title, description, category, color)
  const course = courseRows(request.user.id).find(item => item.id === Number(result.lastInsertRowid))
  response.status(201).json({ data: course })
}

export function updateCourse(request, response) {
  const id = request.id
  requiredRecord('courses', id, 'Course')
  const updates = request.validated
  const fields = { title: 'title', description: 'description', category: 'category' }
  const assignments = Object.keys(updates).map(key => `${fields[key]} = ?`)
  database.prepare(`UPDATE courses SET ${assignments.join(', ')} WHERE id = ?`)
    .run(...Object.values(updates), id)
  response.json({ data: courseRows(request.user.id).find(item => item.id === id) })
}

export function deleteCourse(request, response) {
  requiredRecord('courses', request.id, 'Course')
  const hasSavedProgress = database.prepare(`
    SELECT 1
    WHERE EXISTS (
      SELECT 1 FROM lessons l
      JOIN lesson_progress lp ON lp.lesson_id = l.id
      WHERE l.course_id = ?
    ) OR EXISTS (
      SELECT 1 FROM quizzes q
      JOIN quiz_attempts qa ON qa.quiz_id = q.id
      WHERE q.course_id = ?
    )
  `).get(request.id, request.id)
  if (hasSavedProgress) {
    throw new HttpError(409, 'This course has saved student progress and cannot be deleted.')
  }
  database.prepare('DELETE FROM courses WHERE id = ?').run(request.id)
  response.status(204).end()
}

export function getLessons(request, response) {
  response.json({ data: lessonRows(request.courseId, request.user.id) })
}

export function getLesson(request, response) {
  const lesson = lessonRows(undefined, request.user.id).find(item => item.id === request.id)
  if (!lesson) throw new HttpError(404, 'Lesson not found.')
  response.json({ data: lesson })
}

export function createLesson(request, response) {
  const { courseId, title, description, duration } = request.validated
  requiredRecord('courses', courseId, 'Course')
  const result = database.prepare(
    'INSERT INTO lessons (course_id, title, description, duration) VALUES (?, ?, ?, ?)',
  ).run(courseId, title, description, duration)
  response.status(201).json({
    data: lessonRows(courseId, request.user.id).find(item => item.id === Number(result.lastInsertRowid)),
  })
}

export function updateLesson(request, response) {
  requiredRecord('lessons', request.id, 'Lesson')
  const updates = request.validated
  if (updates.courseId) requiredRecord('courses', updates.courseId, 'Course')
  const fields = { courseId: 'course_id', title: 'title', description: 'description', duration: 'duration' }
  const assignments = Object.keys(updates).map(key => `${fields[key]} = ?`)
  database.prepare(`UPDATE lessons SET ${assignments.join(', ')} WHERE id = ?`)
    .run(...Object.values(updates), request.id)
  response.json({ data: lessonRows(undefined, request.user.id).find(item => item.id === request.id) })
}

export function deleteLesson(request, response) {
  requiredRecord('lessons', request.id, 'Lesson')
  const hasProgress = database.prepare(
    'SELECT 1 FROM lesson_progress WHERE lesson_id = ? LIMIT 1',
  ).get(request.id)
  if (hasProgress) throw new HttpError(409, 'This lesson has saved student progress and cannot be deleted.')
  database.prepare('DELETE FROM lessons WHERE id = ?').run(request.id)
  response.status(204).end()
}

export function updateLessonProgress(request, response) {
  requiredRecord('lessons', request.id, 'Lesson')
  if (request.validated.completed) {
    const result = database.prepare(`
      INSERT INTO lesson_progress (student_id, lesson_id)
      VALUES (?, ?)
      ON CONFLICT(student_id, lesson_id) DO NOTHING
    `).run(request.user.id, request.id)
    if (result.changes > 0) {
      awardPoints(request.user.id, 'lesson', request.id, 5, 'Completed a course lesson')
      recordStudentDay(request.user.id, 'lesson', request.id)
      checkStudentBadges(request.user.id)
    }
  } else {
    database.prepare('DELETE FROM lesson_progress WHERE student_id = ? AND lesson_id = ?')
      .run(request.user.id, request.id)
  }
  response.json({ data: lessonRows(undefined, request.user.id).find(item => item.id === request.id) })
}

export function getMaterials(request, response) {
  response.json({
    data: database.prepare(`
      SELECT m.id, m.course_id AS courseId, m.lesson_id AS lessonId, m.title,
        m.material_type AS type, m.url, m.description,
        c.title AS courseTitle, l.title AS lessonTitle
      FROM learning_materials m
      LEFT JOIN courses c ON c.id = m.course_id
      LEFT JOIN lessons l ON l.id = m.lesson_id
      ORDER BY m.id
    `).all(),
  })
}

export function getMaterial(request, response) {
  const material = materialRow(request.id)
  if (!material) throw new HttpError(404, 'Learning material not found.')
  response.json({ data: material })
}

export function createMaterial(request, response) {
  const input = request.validated
  if (input.courseId) requiredRecord('courses', input.courseId, 'Course')
  const lesson = input.lessonId
    ? database.prepare('SELECT course_id FROM lessons WHERE id = ?').get(input.lessonId)
    : null
  if (input.lessonId && !lesson) throw new HttpError(404, 'Lesson not found.')
  if (input.courseId && lesson && input.courseId !== lesson.course_id) {
    throw new HttpError(400, 'The lesson must belong to the selected course.')
  }
  const courseId = input.courseId || lesson.course_id
  const result = database.prepare(`
    INSERT INTO learning_materials (course_id, lesson_id, title, material_type, url, description)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(courseId, input.lessonId || null, input.title, input.type, input.url || null, input.description)
  response.status(201).json({
    data: materialRow(Number(result.lastInsertRowid)),
  })
}

export function updateMaterial(request, response) {
  requiredRecord('learning_materials', request.id, 'Learning material')
  const updates = { ...request.validated }
  const current = materialRow(request.id)
  if (updates.courseId) requiredRecord('courses', updates.courseId, 'Course')
  const nextLessonId = updates.lessonId || current.lessonId
  const lesson = nextLessonId
    ? database.prepare('SELECT course_id FROM lessons WHERE id = ?').get(nextLessonId)
    : null
  if (nextLessonId && !lesson) throw new HttpError(404, 'Lesson not found.')
  if (updates.courseId && lesson && updates.courseId !== lesson.course_id) {
    throw new HttpError(400, 'The lesson must belong to the selected course.')
  }
  if (updates.lessonId && !updates.courseId && lesson) updates.courseId = lesson.course_id
  if (lesson && updates.courseId === undefined && current.courseId !== lesson.course_id) {
    updates.courseId = lesson.course_id
  }
  const fields = { courseId: 'course_id', lessonId: 'lesson_id', title: 'title', type: 'material_type', url: 'url', description: 'description' }
  const assignments = Object.keys(updates).map(key => `${fields[key]} = ?`)
  const values = Object.entries(updates).map(([key, value]) => key === 'url' && value === '' ? null : value)
  database.prepare(`UPDATE learning_materials SET ${assignments.join(', ')} WHERE id = ?`)
    .run(...values, request.id)
  response.json({ data: materialRow(request.id) })
}

export function deleteMaterial(request, response) {
  requiredRecord('learning_materials', request.id, 'Learning material')
  database.prepare('DELETE FROM learning_materials WHERE id = ?').run(request.id)
  response.status(204).end()
}

export function getQuizzes(request, response) {
  response.json({ data: quizRows(request.user.id) })
}

export function getQuizQuestions(request, response) {
  const quiz = database.prepare('SELECT status FROM quizzes WHERE id = ?').get(request.id)
  if (!quiz || (request.user.role === 'student' && quiz.status !== 'published')) {
    throw new HttpError(404, 'Quiz not found.')
  }
  const questions = database.prepare(`
    SELECT id, question_text AS text, position
    FROM quiz_questions WHERE quiz_id = ? ORDER BY position, id
  `).all(request.id)
  response.json({
    data: questions.map(question => ({
      ...question,
      choices: database.prepare(`
        SELECT id, choice_text AS text, position
        FROM quiz_choices WHERE question_id = ? ORDER BY position, id
      `).all(question.id),
    })),
  })
}

export function submitQuizAttempt(request, response) {
  const quiz = database.prepare(
    "SELECT id FROM quizzes WHERE id = ? AND status = 'published'",
  ).get(request.id)
  if (!quiz) throw new HttpError(404, 'Quiz not found.')
  const questions = database.prepare(
    'SELECT id FROM quiz_questions WHERE quiz_id = ? ORDER BY position, id',
  ).all(request.id)
  if (questions.length === 0) throw new HttpError(409, 'This quiz has no questions.')

  const questionIds = new Set(questions.map(question => question.id))
  const submittedIds = new Set(request.validated.answers.map(answer => answer.questionId))
  if (submittedIds.size !== questions.length || [...submittedIds].some(id => !questionIds.has(id))) {
    throw new HttpError(400, 'Submit exactly one answer for every quiz question.')
  }

  const getChoice = database.prepare(`
    SELECT c.id, c.question_id AS questionId, c.is_correct AS isCorrect,
      c.choice_text AS selectedAnswer, q.question_text AS questionText,
      q.explanation,
      (
        SELECT correct.choice_text FROM quiz_choices correct
        WHERE correct.question_id = q.id AND correct.is_correct = 1
        ORDER BY correct.position, correct.id LIMIT 1
      ) AS correctAnswer
    FROM quiz_choices c
    JOIN quiz_questions q ON q.id = c.question_id
    WHERE c.id = ? AND q.quiz_id = ?
  `)
  const evaluatedAnswers = request.validated.answers.map(answer => {
    const choice = getChoice.get(answer.choiceId, request.id)
    if (!choice || choice.questionId !== answer.questionId) {
      throw new HttpError(400, 'An answer choice does not belong to its question.')
    }
    return {
      ...answer,
      isCorrect: Boolean(choice.isCorrect),
      questionText: choice.questionText,
      selectedAnswer: choice.selectedAnswer,
      correctAnswer: choice.correctAnswer,
      explanation: choice.explanation || '',
    }
  })
  const correctCount = evaluatedAnswers.filter(answer => answer.isCorrect).length
  const score = Math.round(correctCount * 100 / questions.length)
  let attemptId
  database.exec('BEGIN')
  try {
    const attempt = database.prepare(`
      INSERT INTO quiz_attempts (student_id, quiz_id, score, correct_count, question_count)
      VALUES (?, ?, ?, ?, ?)
    `).run(request.user.id, request.id, score, correctCount, questions.length)
    attemptId = Number(attempt.lastInsertRowid)
    const saveAnswer = database.prepare(`
      INSERT INTO quiz_answers (attempt_id, question_id, choice_id, is_correct)
      VALUES (?, ?, ?, ?)
    `)
    evaluatedAnswers.forEach(answer => saveAnswer.run(
      attemptId,
      answer.questionId,
      answer.choiceId,
      answer.isCorrect ? 1 : 0,
    ))
    database.exec('COMMIT')
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }

  const competencies = database.prepare(`
    SELECT competency_id FROM quiz_competencies WHERE quiz_id = ?
  `).all(request.id)
  const addAssessment = database.prepare(`
    INSERT OR IGNORE INTO competency_assessments
      (student_id, competency_id, source_type, source_id, score)
    VALUES (?, ?, 'quiz_attempt', ?, ?)
  `)
  competencies.forEach(item => addAssessment.run(request.user.id, item.competency_id, attemptId, score))
  awardPoints(request.user.id, 'quiz_attempt', attemptId, 10 + Math.floor(score / 10), 'Submitted a technical quiz')
  recordStudentDay(request.user.id, 'quiz_attempt', attemptId)
  checkStudentBadges(request.user.id)

  response.status(201).json({
    data: {
      quizId: request.id,
      score,
      correctCount,
      questionCount: questions.length,
      answers: evaluatedAnswers.map(({
        questionId,
        questionText,
        selectedAnswer,
        correctAnswer,
        isCorrect,
        explanation,
      }) => ({
        questionId,
        questionText,
        selectedAnswer,
        correctAnswer,
        isCorrect,
        explanation,
      })),
      submittedAt: database.prepare(
        'SELECT submitted_at AS submittedAt FROM quiz_attempts WHERE student_id = ? AND quiz_id = ? ORDER BY id DESC LIMIT 1',
      ).get(request.user.id, request.id).submittedAt,
    },
  })
}

export function getProgress(request, response) {
  const courses = courseRows(request.user.id)
  const totalLessons = database.prepare('SELECT COUNT(*) AS count FROM lessons').get().count
  const completedLessons = database.prepare(
    'SELECT COUNT(*) AS count FROM lesson_progress WHERE student_id = ?',
  ).get(request.user.id).count
  const scores = quizRows(request.user.id).map(quiz => quiz.score).filter(score => score !== null)
  const averageScore = scores.length
    ? Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length)
    : 0
  const courseProgress = courses.length
    ? Math.round(courses.reduce((sum, course) => sum + course.progress, 0) / courses.length)
    : 0
  const attempts = database.prepare(`
    SELECT a.id, a.quiz_id AS quizId, q.title AS quizTitle, c.title AS courseTitle,
      a.score, a.correct_count AS correctCount, a.question_count AS questionCount,
      a.submitted_at AS submittedAt
    FROM quiz_attempts a
    JOIN quizzes q ON q.id = a.quiz_id
    JOIN courses c ON c.id = q.course_id
    WHERE a.student_id = ?
    ORDER BY a.submitted_at DESC, a.id DESC
  `).all(request.user.id)
  response.json({
    data: {
      courses,
      courseProgress,
      totalLessons,
      completedLessons,
      totalQuizzes: database.prepare('SELECT COUNT(*) AS count FROM quizzes').get().count,
      completedQuizzes: database.prepare(`
        SELECT COUNT(DISTINCT quiz_id) AS count FROM quiz_attempts WHERE student_id = ?
      `).get(request.user.id).count,
      averageScore,
      attempts,
    },
  })
}

export function getDashboard(request, response) {
  const profile = studentProfile(request.user.id)
  const courses = courseRows(request.user.id)
  const lessons = lessonRows(undefined, request.user.id)
  const quizzes = quizRows(request.user.id)
  const completedLessons = lessons.filter(lesson => lesson.completed).length
  const completedScores = quizzes.map(quiz => quiz.score).filter(score => score !== null)
  response.json({
    data: {
      student: profile,
      statistics: {
        courses: courses.length,
        lessonsCompleted: completedLessons,
        lessonsTotal: lessons.length,
        courseProgress: courses.length
          ? Math.round(courses.reduce((sum, course) => sum + course.progress, 0) / courses.length)
          : 0,
        averageQuizScore: completedScores.length
          ? Math.round(completedScores.reduce((sum, score) => sum + score, 0) / completedScores.length)
          : 0,
        materials: database.prepare('SELECT COUNT(*) AS count FROM learning_materials').get().count,
      },
      courses,
      lessons: lessons.filter(lesson => !lesson.completed).slice(0, 3),
      quizzes: quizzes.filter(quiz => quiz.score === null).slice(0, 3),
    },
  })
}
