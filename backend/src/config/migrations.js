function tableExists(database, tableName) {
  return Boolean(database.prepare(
    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
  ).get(tableName))
}

function columnsFor(database, tableName) {
  return database.prepare(`PRAGMA table_info("${tableName}")`).all().map(column => column.name)
}

function ensureColumn(database, tableName, columnName, definition) {
  if (!columnsFor(database, tableName).includes(columnName)) {
    database.exec(`ALTER TABLE "${tableName}" ADD COLUMN "${columnName}" ${definition}`)
  }
}

function migrateSkillCraftCore(database) {
  if (!tableExists(database, 'schema_migrations')) {
    database.exec(`
      CREATE TABLE schema_migrations (
        id TEXT PRIMARY KEY,
        applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `)
  }
  if (database.prepare('SELECT 1 FROM schema_migrations WHERE id = ?').get('001-skillcraft-core')) {
    return
  }

  database.exec('BEGIN IMMEDIATE')
  try {
    ensureColumn(database, 'students', 'password_hash', 'TEXT')

    database.exec(`
      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        full_name TEXT NOT NULL,
        email TEXT NOT NULL COLLATE NOCASE UNIQUE,
        password_hash TEXT,
        role TEXT NOT NULL CHECK (role IN ('student', 'instructor', 'admin')),
        is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      INSERT INTO users (id, full_name, email, password_hash, role, created_at)
      SELECT id, full_name, email, password_hash, 'student', created_at
      FROM students;

      CREATE TABLE student_profiles (
        user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        program TEXT NOT NULL DEFAULT 'Information Technology',
        year_level TEXT NOT NULL DEFAULT '',
        bio TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      INSERT INTO student_profiles (user_id)
      SELECT id FROM students;

      CREATE TABLE instructor_profiles (
        user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        department TEXT NOT NULL DEFAULT 'Information Technology',
        title TEXT NOT NULL DEFAULT 'Instructor',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `)

    if (tableExists(database, 'sessions')) {
      const sessionColumns = columnsFor(database, 'sessions')
      if (sessionColumns.includes('student_id')) {
        database.exec(`
          ALTER TABLE sessions RENAME TO sessions_legacy;
          CREATE TABLE sessions (
            token_hash TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            expires_at INTEGER NOT NULL,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
          );
          INSERT INTO sessions (token_hash, user_id, expires_at, created_at)
          SELECT token_hash, student_id, expires_at, created_at FROM sessions_legacy;
          DROP TABLE sessions_legacy;
        `)
      }
    } else {
      database.exec(`
        CREATE TABLE sessions (
          token_hash TEXT PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          expires_at INTEGER NOT NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
      `)
    }

    database.exec(`
      CREATE INDEX sessions_expiry_idx ON sessions(expires_at);

      CREATE TABLE competencies (
        id INTEGER PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        domain TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE learning_activities (
        id INTEGER PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        content TEXT NOT NULL,
        category TEXT NOT NULL,
        difficulty TEXT NOT NULL CHECK (difficulty IN ('beginner', 'intermediate', 'advanced')),
        duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 1 AND 60),
        status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'archived')),
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE activity_competencies (
        activity_id INTEGER NOT NULL REFERENCES learning_activities(id) ON DELETE CASCADE,
        competency_id INTEGER NOT NULL REFERENCES competencies(id) ON DELETE CASCADE,
        weight REAL NOT NULL DEFAULT 1 CHECK (weight > 0),
        PRIMARY KEY (activity_id, competency_id)
      );

      CREATE TABLE daily_activity_assignments (
        id INTEGER PRIMARY KEY,
        student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        activity_id INTEGER NOT NULL REFERENCES learning_activities(id) ON DELETE CASCADE,
        assigned_on TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'assigned' CHECK (status IN ('assigned', 'started', 'completed', 'skipped')),
        completed_at TEXT,
        UNIQUE (student_id, activity_id, assigned_on)
      );

      CREATE TABLE learning_progress (
        id INTEGER PRIMARY KEY,
        student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        activity_id INTEGER NOT NULL REFERENCES learning_activities(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed')),
        reflection TEXT NOT NULL DEFAULT '',
        started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        completed_at TEXT,
        UNIQUE (student_id, activity_id)
      );

      CREATE INDEX learning_progress_student_idx ON learning_progress(student_id, status);
      CREATE INDEX daily_activity_student_date_idx ON daily_activity_assignments(student_id, assigned_on);

      CREATE TABLE quiz_competencies (
        quiz_id INTEGER NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
        competency_id INTEGER NOT NULL REFERENCES competencies(id) ON DELETE CASCADE,
        weight REAL NOT NULL DEFAULT 1 CHECK (weight > 0),
        PRIMARY KEY (quiz_id, competency_id)
      );

      CREATE TABLE daily_quiz_assignments (
        id INTEGER PRIMARY KEY,
        student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        quiz_id INTEGER NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
        assigned_on TEXT NOT NULL,
        due_at TEXT,
        UNIQUE (student_id, quiz_id, assigned_on)
      );

      CREATE TABLE coding_challenges (
        id INTEGER PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        instructions TEXT NOT NULL DEFAULT '',
        difficulty TEXT NOT NULL CHECK (difficulty IN ('beginner', 'intermediate', 'advanced')),
        language TEXT NOT NULL DEFAULT 'javascript',
        points INTEGER NOT NULL DEFAULT 20 CHECK (points BETWEEN 0 AND 1000),
        status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'archived')),
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE challenge_competencies (
        challenge_id INTEGER NOT NULL REFERENCES coding_challenges(id) ON DELETE CASCADE,
        competency_id INTEGER NOT NULL REFERENCES competencies(id) ON DELETE CASCADE,
        weight REAL NOT NULL DEFAULT 1 CHECK (weight > 0),
        PRIMARY KEY (challenge_id, competency_id)
      );

      CREATE TABLE coding_test_cases (
        id INTEGER PRIMARY KEY,
        challenge_id INTEGER NOT NULL REFERENCES coding_challenges(id) ON DELETE CASCADE,
        input_json TEXT NOT NULL,
        expected_output TEXT NOT NULL,
        is_hidden INTEGER NOT NULL DEFAULT 1 CHECK (is_hidden IN (0, 1)),
        position INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE coding_submissions (
        id INTEGER PRIMARY KEY,
        student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        challenge_id INTEGER NOT NULL REFERENCES coding_challenges(id) ON DELETE CASCADE,
        language TEXT NOT NULL,
        source_code TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending_review'
          CHECK (status IN ('pending_review', 'evaluated', 'runner_error')),
        score INTEGER CHECK (score BETWEEN 0 AND 100),
        feedback TEXT NOT NULL DEFAULT '',
        runner_result_json TEXT,
        reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        reviewed_at TEXT
      );

      CREATE INDEX coding_submissions_student_idx ON coding_submissions(student_id, submitted_at DESC);

      CREATE TABLE point_transactions (
        id INTEGER PRIMARY KEY,
        student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        source_type TEXT NOT NULL,
        source_id INTEGER NOT NULL,
        points INTEGER NOT NULL,
        description TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (student_id, source_type, source_id)
      );

      CREATE TABLE badge_definitions (
        id INTEGER PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        icon TEXT NOT NULL DEFAULT 'star',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE student_badges (
        id INTEGER PRIMARY KEY,
        student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        badge_id INTEGER NOT NULL REFERENCES badge_definitions(id) ON DELETE CASCADE,
        awarded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (student_id, badge_id)
      );

      CREATE TABLE student_activity_days (
        id INTEGER PRIMARY KEY,
        student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        activity_date TEXT NOT NULL,
        event_type TEXT NOT NULL,
        source_id INTEGER NOT NULL,
        UNIQUE (student_id, activity_date, event_type, source_id)
      );

      CREATE INDEX student_activity_days_date_idx ON student_activity_days(student_id, activity_date DESC);

      CREATE TABLE interview_scenarios (
        id INTEGER PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        interview_type TEXT NOT NULL CHECK (interview_type IN ('technical', 'behavioral')),
        prompt TEXT NOT NULL,
        guidance TEXT NOT NULL DEFAULT '',
        competency_id INTEGER REFERENCES competencies(id) ON DELETE SET NULL,
        duration_minutes INTEGER NOT NULL DEFAULT 10 CHECK (duration_minutes BETWEEN 1 AND 60),
        status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'archived')),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE interview_sessions (
        id INTEGER PRIMARY KEY,
        student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        scenario_id INTEGER NOT NULL REFERENCES interview_scenarios(id) ON DELETE RESTRICT,
        status TEXT NOT NULL DEFAULT 'in_progress'
          CHECK (status IN ('in_progress', 'submitted', 'reviewed')),
        started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        submitted_at TEXT
      );

      CREATE TABLE interview_responses (
        id INTEGER PRIMARY KEY,
        session_id INTEGER NOT NULL UNIQUE REFERENCES interview_sessions(id) ON DELETE CASCADE,
        response_text TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE interview_evaluations (
        id INTEGER PRIMARY KEY,
        session_id INTEGER NOT NULL UNIQUE REFERENCES interview_sessions(id) ON DELETE CASCADE,
        evaluator_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        evaluation_type TEXT NOT NULL DEFAULT 'instructor'
          CHECK (evaluation_type IN ('instructor', 'ai')),
        rubric_json TEXT NOT NULL DEFAULT '{}',
        overall_score INTEGER CHECK (overall_score BETWEEN 0 AND 100),
        feedback TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE cohorts (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        invite_code TEXT NOT NULL UNIQUE,
        start_date TEXT,
        end_date TEXT,
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE cohort_members (
        cohort_id INTEGER NOT NULL REFERENCES cohorts(id) ON DELETE CASCADE,
        student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        joined_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (cohort_id, student_id)
      );

      CREATE TABLE cohort_instructors (
        cohort_id INTEGER NOT NULL REFERENCES cohorts(id) ON DELETE CASCADE,
        instructor_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        assigned_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (cohort_id, instructor_user_id)
      );

      CREATE TABLE instructor_assignments (
        id INTEGER PRIMARY KEY,
        instructor_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        cohort_id INTEGER NOT NULL REFERENCES cohorts(id) ON DELETE CASCADE,
        activity_id INTEGER REFERENCES learning_activities(id) ON DELETE CASCADE,
        quiz_id INTEGER REFERENCES quizzes(id) ON DELETE CASCADE,
        challenge_id INTEGER REFERENCES coding_challenges(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        instructions TEXT NOT NULL DEFAULT '',
        due_at TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CHECK (activity_id IS NOT NULL OR quiz_id IS NOT NULL OR challenge_id IS NOT NULL)
      );

      CREATE TABLE competency_assessments (
        id INTEGER PRIMARY KEY,
        student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        competency_id INTEGER NOT NULL REFERENCES competencies(id) ON DELETE CASCADE,
        source_type TEXT NOT NULL,
        source_id INTEGER NOT NULL,
        score REAL NOT NULL CHECK (score BETWEEN 0 AND 100),
        feedback TEXT NOT NULL DEFAULT '',
        assessed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (student_id, competency_id, source_type, source_id)
      );

      CREATE INDEX competency_assessments_student_idx ON competency_assessments(student_id, competency_id, assessed_at DESC);

      CREATE TABLE ai_generation_records (
        id INTEGER PRIMARY KEY,
        requested_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        generation_type TEXT NOT NULL CHECK (
          generation_type IN ('quiz', 'coding_challenge', 'recommendation', 'interview_feedback')
        ),
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('completed', 'failed')),
        input_summary TEXT NOT NULL DEFAULT '',
        output_json TEXT,
        error_message TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE student_recommendations (
        id INTEGER PRIMARY KEY,
        student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        competency_id INTEGER REFERENCES competencies(id) ON DELETE SET NULL,
        activity_id INTEGER REFERENCES learning_activities(id) ON DELETE SET NULL,
        recommendation TEXT NOT NULL,
        source TEXT NOT NULL CHECK (source IN ('rules', 'ai')),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `)

    ensureColumn(database, 'quizzes', 'difficulty', "TEXT NOT NULL DEFAULT 'beginner'")
    ensureColumn(database, 'quizzes', 'status', "TEXT NOT NULL DEFAULT 'published'")
    ensureColumn(database, 'quizzes', 'created_by', 'INTEGER REFERENCES users(id) ON DELETE SET NULL')
    ensureColumn(database, 'quiz_questions', 'explanation', "TEXT NOT NULL DEFAULT ''")

    database.exec(`
      INSERT INTO competencies (slug, name, domain, description) VALUES
        ('programming-fundamentals', 'Programming Fundamentals', 'Programming', 'Variables, control flow, functions, and readable code.'),
        ('web-development', 'Web Development', 'Web', 'Semantic HTML, responsive CSS, JavaScript, and web accessibility.'),
        ('database-management', 'Database Management', 'Data', 'Relational design, SQL, normalization, and data integrity.'),
        ('mobile-development', 'Mobile Development', 'Mobile', 'Mobile UI fundamentals, responsive layouts, and application concepts.'),
        ('cybersecurity-fundamentals', 'Cybersecurity Fundamentals', 'Security', 'Secure coding, privacy, common risks, and responsible practice.'),
        ('technical-communication', 'Technical Communication', 'Professional', 'Explaining technical decisions and communicating clearly.'),
        ('problem-solving', 'Problem Solving', 'Programming', 'Breaking down problems, selecting algorithms, and testing solutions.'),
        ('interview-readiness', 'Interview Readiness', 'Professional', 'Structured technical and behavioral interview responses.')
      ON CONFLICT(slug) DO NOTHING;

      INSERT INTO learning_activities (slug, title, summary, content, category, difficulty, duration_minutes) VALUES
        ('semantic-html-quickstart', 'Semantic HTML in 8 Minutes', 'Build a clear page outline with meaningful HTML elements.', 'Use one main landmark for primary content. Group navigation in nav, standalone articles in article, and supporting content in aside. Prefer headings in a logical hierarchy. Practice: sketch a page with header, nav, main, and footer, then explain why each landmark helps people and assistive technology.', 'Web Development', 'beginner', 8),
        ('responsive-layout-basics', 'Responsive Layout Basics', 'Choose flexible CSS layout tools for common interface patterns.', 'Use Flexbox for one-dimensional alignment and Grid for two-dimensional layouts. Prefer relative widths and minmax() so content can adapt. Practice: describe a two-column desktop card layout that becomes one column on a narrow screen. Check keyboard focus and avoid fixed widths that cause horizontal scrolling.', 'Web Development', 'beginner', 10),
        ('javascript-functions', 'JavaScript Functions and Inputs', 'Turn repeated steps into small, testable functions.', 'A function should have a clear purpose, explicit inputs, and a useful return value. Use descriptive names and validate assumptions at boundaries. Practice: write pseudocode for a function that accepts an array of quiz scores and returns the rounded average, including the empty-array case.', 'Programming', 'beginner', 9),
        ('sql-keys-and-relationships', 'SQL Keys and Relationships', 'Model related data with primary and foreign keys.', 'A primary key uniquely identifies a row. A foreign key references a parent row and protects referential integrity. Practice: model students, courses, and enrollments. Explain why enrollment is a separate table for a many-to-many relationship.', 'Database Management', 'beginner', 9),
        ('sql-joins-practice', 'SQL Joins: Read Related Records', 'Use joins to answer questions across related tables.', 'INNER JOIN returns matching pairs. LEFT JOIN preserves every row from its left table. Practice: describe a query that lists every student and their optional course enrollment. Keep join conditions explicit and use parameterized values for user input.', 'Database Management', 'intermediate', 10),
        ('mobile-interface-principles', 'Mobile Interface Principles', 'Design a small screen flow with accessible touch targets.', 'Prioritize the main task, keep labels readable, provide visible focus, and make touch targets comfortable. Avoid conveying state by color alone. Practice: outline a mobile lesson screen with title, estimated time, content, progress, and a completion action.', 'Mobile Development', 'beginner', 8),
        ('secure-password-basics', 'Secure Password Handling', 'Understand why passwords must be salted and hashed.', 'Never store or log plaintext passwords. Use a password-hashing function with a unique salt and appropriate work factor; compare hashes safely. Transmit credentials only over a protected connection and limit account feedback that could reveal sensitive details. Practice: identify which of these belong in a public frontend bundle: password, hash, API key, or public label.', 'Cybersecurity', 'beginner', 8),
        ('input-validation-boundaries', 'Validate Input at Trust Boundaries', 'Apply server-side validation before data reaches storage.', 'Client validation improves usability but is not a security boundary. Parse request bodies with explicit schemas, constrain length and format, and use parameterized SQL. Practice: list validation for a lesson title, duration, and optional resource URL.', 'Cybersecurity', 'intermediate', 10),
        ('debugging-with-small-tests', 'Debugging with Small Tests', 'Break a technical problem into observable checks.', 'Reproduce one behavior, inspect the smallest relevant state, and create a test that would fail before the fix. Change one cause at a time and rerun the focused test. Practice: outline checks for a quiz score that differs from the expected answer count.', 'Problem Solving', 'beginner', 7),
        ('technical-explanations', 'Explain a Technical Decision', 'Structure a concise explanation for a project review.', 'State the problem, describe the option chosen, explain the trade-off, and mention how you verified the result. Avoid jargon when a plain-language explanation is clearer. Practice: explain why a backend should calculate quiz scores rather than trusting a browser-provided score.', 'Technical Communication', 'beginner', 7),
        ('behavioral-star-method', 'Behavioral Interview: STAR Method', 'Organize a response around situation, task, action, and result.', 'Situation gives context; Task states your responsibility; Action explains what you did; Result describes an outcome or lesson. Use a real example and be specific about your own contribution. Practice: prepare a short response about resolving a team or project challenge.', 'Technical Communication', 'intermediate', 10),
        ('api-error-handling', 'Design Clear API Errors', 'Return useful status codes without exposing internal details.', 'Validate input and return clear client errors for invalid requests. Log unexpected server errors internally, but do not return stack traces or secrets. Practice: distinguish a missing resource (404), invalid body (400), and unauthenticated request (401).', 'Web Development', 'intermediate', 8)
      ON CONFLICT(slug) DO NOTHING;

      WITH mapping(activity_slug, competency_slug) AS (
        VALUES
          ('semantic-html-quickstart', 'web-development'),
          ('responsive-layout-basics', 'web-development'),
          ('javascript-functions', 'programming-fundamentals'),
          ('sql-keys-and-relationships', 'database-management'),
          ('sql-joins-practice', 'database-management'),
          ('mobile-interface-principles', 'mobile-development'),
          ('secure-password-basics', 'cybersecurity-fundamentals'),
          ('input-validation-boundaries', 'cybersecurity-fundamentals'),
          ('debugging-with-small-tests', 'problem-solving'),
          ('technical-explanations', 'technical-communication'),
          ('behavioral-star-method', 'interview-readiness'),
          ('api-error-handling', 'web-development')
      )
      INSERT OR IGNORE INTO activity_competencies (activity_id, competency_id)
      SELECT a.id, c.id FROM mapping
      JOIN learning_activities a ON a.slug = mapping.activity_slug
      JOIN competencies c ON c.slug = mapping.competency_slug
      ;

      WITH mapping(quiz_id, competency_slug) AS (
        VALUES (1, 'web-development'), (2, 'database-management'), (3, 'mobile-development')
      )
      INSERT OR IGNORE INTO quiz_competencies (quiz_id, competency_id)
      SELECT mapping.quiz_id, c.id FROM mapping
      JOIN competencies c ON c.slug = mapping.competency_slug
      ;

      INSERT INTO coding_challenges (slug, title, description, instructions, difficulty, language, points) VALUES
        ('normalize-quiz-scores', 'Normalize Quiz Scores', 'Write a function that returns the rounded percentage of correct answers.', 'Implement score(correct, total). Return 0 when total is zero. Do not mutate inputs. Submissions are stored for review; execution is disabled unless an isolated runner is configured.', 'beginner', 'javascript', 25),
        ('count-skill-frequency', 'Count Skill Frequency', 'Count how many times each skill appears in a list.', 'Implement countSkills(skills) and return a map/object from skill name to count. Preserve case exactly and return an empty result for an empty list. Submissions are stored for review; execution is disabled unless an isolated runner is configured.', 'intermediate', 'javascript', 35),
        ('validate-http-url', 'Validate a Resource URL', 'Accept only well-formed HTTP or HTTPS resource URLs.', 'Implement isSafeHttpUrl(value). Reject non-strings and schemes other than http or https. Do not fetch or execute the URL. Submissions are stored for review; execution is disabled unless an isolated runner is configured.', 'intermediate', 'javascript', 35)
      ON CONFLICT(slug) DO NOTHING;

      WITH mapping(challenge_slug, competency_slug) AS (
        VALUES ('normalize-quiz-scores', 'programming-fundamentals'),
               ('count-skill-frequency', 'problem-solving'),
               ('validate-http-url', 'cybersecurity-fundamentals')
      )
      INSERT OR IGNORE INTO challenge_competencies (challenge_id, competency_id)
      SELECT challenge.id, competency.id FROM mapping
      JOIN coding_challenges challenge ON challenge.slug = mapping.challenge_slug
      JOIN competencies competency ON competency.slug = mapping.competency_slug
      ;

      WITH cases(challenge_slug, input_json, expected_output, is_hidden, position) AS (
        VALUES
          ('normalize-quiz-scores', '[3,4]', '75', 0, 1),
          ('normalize-quiz-scores', '[0,0]', '0', 1, 2),
          ('count-skill-frequency', '[["sql","web","sql"]]', '{"sql":2,"web":1}', 0, 1),
          ('count-skill-frequency', '[[]]', '{}', 1, 2),
          ('validate-http-url', '["https://example.com/lesson"]', 'true', 0, 1),
          ('validate-http-url', '["javascript:alert(1)"]', 'false', 1, 2)
      )
      INSERT INTO coding_test_cases (challenge_id, input_json, expected_output, is_hidden, position)
      SELECT challenge.id, cases.input_json, cases.expected_output, cases.is_hidden, cases.position
      FROM cases
      JOIN coding_challenges challenge ON challenge.slug = cases.challenge_slug
      WHERE NOT EXISTS (
        SELECT 1 FROM coding_test_cases existing
        WHERE existing.challenge_id = challenge.id AND existing.position = cases.position
      );

      INSERT INTO badge_definitions (code, title, description, icon) VALUES
        ('first-steps', 'First Steps', 'Complete your first micro-learning activity.', 'sparkles'),
        ('quiz-ace', 'Quiz Ace', 'Earn a perfect score on a technical quiz.', 'award'),
        ('week-of-learning', 'Week of Learning', 'Build a seven-day learning streak.', 'flame'),
        ('code-submitter', 'Code Contributor', 'Submit your first coding challenge.', 'code'),
        ('interview-practice', 'Interview Practice', 'Complete your first mock interview response.', 'message')
      ON CONFLICT(code) DO NOTHING;

      INSERT INTO interview_scenarios (slug, title, interview_type, prompt, guidance, competency_id) VALUES
        ('debugging-approach', 'Explain Your Debugging Approach', 'technical', 'Tell me about a time you found and fixed a technical bug. How did you isolate the cause and verify the fix?', 'Describe the issue, your investigation, the change, and how you tested it.', (SELECT id FROM competencies WHERE slug = 'problem-solving')),
        ('secure-api-design', 'Design a Secure Student API', 'technical', 'How would you protect a student progress API from unauthorized access and invalid input?', 'Discuss authentication, authorization, server-side validation, parameterized queries, and safe error responses.', (SELECT id FROM competencies WHERE slug = 'cybersecurity-fundamentals')),
        ('team-project-challenge', 'Describe a Team Project Challenge', 'behavioral', 'Describe a challenge you faced while working with others on a technical project and how you contributed to resolving it.', 'Use a real example and make your individual actions and outcome clear.', (SELECT id FROM competencies WHERE slug = 'interview-readiness'))
      ON CONFLICT(slug) DO NOTHING;

      INSERT INTO schema_migrations (id) VALUES ('001-skillcraft-core');
    `)

    database.exec('COMMIT')
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
}

export function runMigrations(database) {
  migrateSkillCraftCore(database)
}
