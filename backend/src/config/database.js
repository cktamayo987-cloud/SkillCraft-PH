import { mkdirSync } from 'node:fs'
import { dirname, isAbsolute, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { runMigrations } from './migrations.js'

const backendDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const databasePath = process.env.DATABASE_FILE
  ? (isAbsolute(process.env.DATABASE_FILE)
      ? process.env.DATABASE_FILE
      : resolve(backendDirectory, process.env.DATABASE_FILE))
  : resolve(backendDirectory, 'data/student-learning.sqlite')

mkdirSync(dirname(databasePath), { recursive: true })

export const database = new DatabaseSync(databasePath)
database.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;')

database.exec(`
  CREATE TABLE IF NOT EXISTS students (
    id INTEGER PRIMARY KEY,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS courses (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'General',
    color TEXT NOT NULL DEFAULT 'blue',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS lessons (
    id INTEGER PRIMARY KEY,
    course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    duration TEXT NOT NULL DEFAULT '20 min',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS learning_materials (
    id INTEGER PRIMARY KEY,
    course_id INTEGER REFERENCES courses(id) ON DELETE CASCADE,
    lesson_id INTEGER REFERENCES lessons(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    material_type TEXT NOT NULL DEFAULT 'document',
    url TEXT,
    description TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS lesson_progress (
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
    completed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (student_id, lesson_id)
  );
  CREATE TABLE IF NOT EXISTS quizzes (
    id INTEGER PRIMARY KEY,
    course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    due_date TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS quiz_questions (
    id INTEGER PRIMARY KEY,
    quiz_id INTEGER NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
    question_text TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS quiz_choices (
    id INTEGER PRIMARY KEY,
    question_id INTEGER NOT NULL REFERENCES quiz_questions(id) ON DELETE CASCADE,
    choice_text TEXT NOT NULL,
    is_correct INTEGER NOT NULL DEFAULT 0 CHECK (is_correct IN (0, 1)),
    position INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS quiz_attempts (
    id INTEGER PRIMARY KEY,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    quiz_id INTEGER NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
    score INTEGER NOT NULL CHECK (score BETWEEN 0 AND 100),
    correct_count INTEGER NOT NULL,
    question_count INTEGER NOT NULL,
    submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS quiz_answers (
    attempt_id INTEGER NOT NULL REFERENCES quiz_attempts(id) ON DELETE CASCADE,
    question_id INTEGER NOT NULL REFERENCES quiz_questions(id) ON DELETE CASCADE,
    choice_id INTEGER NOT NULL REFERENCES quiz_choices(id) ON DELETE CASCADE,
    is_correct INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
    PRIMARY KEY (attempt_id, question_id)
  );
`)

export const DEMO_STUDENT_ID = 1

const seed = database.prepare('SELECT COUNT(*) AS count FROM students').get()

if (seed.count === 0) {
  const addStudent = database.prepare(
    'INSERT OR IGNORE INTO students (id, full_name, email) VALUES (?, ?, ?)',
  )
  addStudent.run(DEMO_STUDENT_ID, 'Missy Tamayo', 'missy@example.com')

  const addCourse = database.prepare(
    'INSERT INTO courses (id, title, description, category, color) VALUES (?, ?, ?, ?, ?)',
  )
  const addLesson = database.prepare(
    'INSERT INTO lessons (id, course_id, title, description, duration) VALUES (?, ?, ?, ?, ?)',
  )
  const addQuiz = database.prepare(
    'INSERT INTO quizzes (id, course_id, title, due_date) VALUES (?, ?, ?, ?)',
  )
  const addQuestion = database.prepare(
    'INSERT INTO quiz_questions (id, quiz_id, question_text, position) VALUES (?, ?, ?, ?)',
  )
  const addChoice = database.prepare(
    'INSERT INTO quiz_choices (id, question_id, choice_text, is_correct, position) VALUES (?, ?, ?, ?, ?)',
  )
  const addProgress = database.prepare(
    'INSERT INTO lesson_progress (student_id, lesson_id) VALUES (?, ?)',
  )
  const addMaterial = database.prepare(
    'INSERT INTO learning_materials (course_id, lesson_id, title, material_type, description) VALUES (?, ?, ?, ?, ?)',
  )

  const transaction = () => {
    database.exec('BEGIN')
    try {
    ;[
      [1, 'Web Development', 'Build responsive, accessible websites with modern HTML, CSS, and JavaScript.', 'Programming', 'blue'],
      [2, 'Database Management', 'Learn relational design, SQL queries, normalization, and data integrity.', 'Data', 'green'],
      [3, 'Mobile Programming', 'Create polished cross-platform mobile experiences with Flutter and Dart.', 'Development', 'purple'],
    ].forEach(course => addCourse.run(...course))

    ;[
      [1, 1, 'HTML Semantics and Structure', 'Understand accessible document structure and semantic HTML.', '28 min'],
      [2, 1, 'Responsive CSS Layouts', 'Build flexible layouts for mobile and desktop screens.', '35 min'],
      [3, 1, 'JavaScript DOM Events', 'Respond to user actions and update the browser document.', '42 min'],
      [4, 2, 'Relational Database Basics', 'Explore tables, keys, and relational data design.', '30 min'],
      [5, 2, 'Advanced SQL Joins', 'Combine related records with practical join patterns.', '38 min'],
      [6, 3, 'Flutter Widgets Overview', 'Compose mobile interfaces using reusable Flutter widgets.', '34 min'],
    ].forEach(lesson => addLesson.run(...lesson))

    ;[1, 2, 4].forEach(lessonId => addProgress.run(DEMO_STUDENT_ID, lessonId))

    ;[
      [1, 1, 'HTML and CSS Fundamentals', '2026-12-22'],
      [2, 2, 'SQL Query Basics', '2026-12-24'],
      [3, 3, 'Flutter Introduction', '2026-12-27'],
    ].forEach(quiz => addQuiz.run(...quiz))

    const quizContent = [
      [
        ['Which element represents a page’s primary content?', ['<main>', '<aside>', '<footer>', '<small>'], 0],
        ['Which CSS layout is designed for one-dimensional alignment?', ['Grid', 'Flexbox', 'Float', 'Table'], 1],
        ['Which attribute provides text for an image when it cannot be seen?', ['title', 'src', 'alt', 'role'], 2],
      ],
      [
        ['Which SQL clause filters rows before grouping?', ['ORDER BY', 'WHERE', 'HAVING', 'LIMIT'], 1],
        ['Which key uniquely identifies each row in a table?', ['Foreign key', 'Index only', 'Primary key', 'View'], 2],
        ['Which join returns matching rows from both tables?', ['INNER JOIN', 'CROSS JOIN', 'LEFT JOIN', 'FULL JOIN'], 0],
      ],
      [
        ['What is the basic building block of a Flutter UI?', ['Activity', 'Widget', 'Fragment', 'ViewModel'], 1],
        ['Which Dart keyword declares a value that cannot be reassigned?', ['var', 'dynamic', 'final', 'late'], 2],
        ['Which widget lays out children vertically?', ['Row', 'Stack', 'Wrap', 'Column'], 3],
      ],
    ]

    let questionId = 1
    let choiceId = 1
    quizContent.forEach((questions, quizIndex) => {
      questions.forEach(([text, choices, correctIndex], questionIndex) => {
        addQuestion.run(questionId, quizIndex + 1, text, questionIndex)
        choices.forEach((choice, position) => {
          addChoice.run(choiceId++, questionId, choice, position === correctIndex ? 1 : 0, position)
        })
        questionId += 1
      })
    })

    addMaterial.run(1, 1, 'HTML and CSS Fundamentals', 'document', 'Reference notes for semantic HTML and responsive styles.')
    addMaterial.run(2, 4, 'Relational Database Basics', 'document', 'A quick reference for tables, relationships, and keys.')
    addMaterial.run(3, 6, 'Flutter Introduction', 'video', 'A recorded walkthrough of the Flutter widget model.')

    const savedAttempt = database.prepare(
      'INSERT INTO quiz_attempts (student_id, quiz_id, score, correct_count, question_count) VALUES (?, ?, ?, ?, ?)',
    ).run(DEMO_STUDENT_ID, 3, 100, 3, 3)
    const answers = database.prepare(
      `INSERT INTO quiz_answers (attempt_id, question_id, choice_id, is_correct)
       SELECT ?, q.id, c.id, c.is_correct
       FROM quiz_questions q JOIN quiz_choices c ON c.question_id = q.id
       WHERE q.quiz_id = 3 AND c.is_correct = 1`,
    )
    answers.run(Number(savedAttempt.lastInsertRowid))
      database.exec('COMMIT')
    } catch (error) {
      database.exec('ROLLBACK')
      throw error
    }
  }

  transaction()
}

runMigrations(database)

export const databaseFile = databasePath
