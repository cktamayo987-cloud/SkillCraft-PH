# SkillCraft PH

**SkillCraft PH: An AI-assisted Micro-learning and Gamified Internship Readiness Platform for IT Students** is a full-stack learning platform built in the existing StudentLearningSystem workspace. Students use short IT learning activities, quizzes, coding challenges, interview practice, competency tracking, and points. Instructors manage content, cohorts, assignments, and student reviews.

The project uses React and Vite, an Express REST API, and SQLite. Data is persisted in SQLite; the frontend does not use browser-local storage as its source of truth.

## Features

### Student portal

- Student registration, login, logout, and protected student routes.
- Student dashboard with daily activity assignments, learning statistics, points, badges, streaks, and an evidence-based internship-readiness indicator.
- Existing courses, lessons, lesson completion, quizzes, and student progress.
- Micro-learning activities with explicit learning objectives, content, competency mapping, completion tracking, and recommendations.
- Daily quiz assignments, backend-calculated scores, saved attempts, and per-question correct/incorrect feedback with explanations.
- Coding challenge submissions saved for an instructor or a configured isolated runner. Student code is never executed in the Express process.
- Technical and behavioral interview practice with saved responses and instructor/optional AI feedback.
- Competency progress, achievement history, and a leaderboard using pseudonyms without exposing database IDs.

### Instructor and administrator portals

- Cohort-scoped student monitoring, competencies, quiz history, and gap reports.
- Cohort creation, invite codes, content and assignment management.
- Learning activity, quiz, and coding challenge authoring, editing, and archiving. Quizzes with saved attempts and coding challenges with saved submissions are protected from edits so assessment history remains meaningful.
- Cohort assignments can be created and their titles/instructions edited. Assignment deletion is intentionally not exposed because daily activity/quiz records are stored independently from the assignment record.
- Coding and interview review workflows.
- Administrator bootstrap, instructor account creation, status management, and verified account-password resets.

### External integrations

- AI quiz/challenge generation, recommendations, and interview feedback use a server-side OpenAI-compatible adapter. They are **disabled until configured**; the UI and API report that status. AI output is validated before saving. An AI provider may receive the content submitted for generation or interview feedback.
- Automated code evaluation is **disabled until a separately hosted isolated code runner is configured**. Without it, submissions are stored for instructor review. Express does not execute submitted code.

## Technology

- React 19, Vite 8, CSS
- Node.js, Express 5, REST API
- SQLite using Node's built-in `node:sqlite`
- Zod request validation, Helmet security headers, dotenv
- Node.js **22.13 or newer** and npm

## Project structure

```text
StudentLearningSystem/
├── backend/
│   ├── data/                       # Local SQLite database and migration backup
│   ├── src/
│   │   ├── auth/                   # Password hashing and session services
│   │   ├── config/                 # SQLite connection and additive migrations
│   │   ├── controllers/            # Auth, student, instructor, and AI endpoints
│   │   ├── middleware/             # Authentication, roles, validation, errors
│   │   ├── routes/                 # REST route definitions
│   │   ├── scripts/createAdmin.js  # One-time administrator bootstrap
│   │   ├── services/               # Gamification, AI adapter, isolated-runner adapter
│   │   └── server.js
│   ├── tests/                      # Temporary-SQLite API integration tests
│   ├── .env.example
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── api.js                  # Cookie-based API client
│   │   ├── AuthPage.jsx            # Login and student registration
│   │   ├── PortalPages.jsx         # Student and instructor modules
│   │   ├── App.jsx
│   │   └── *.css
│   ├── vite.config.js              # Local API proxy
│   └── package.json
├── package.json                    # npm workspaces and root commands
└── README.md
```

## Install and configure

Run these commands in PowerShell from the project directory:

```powershell
Set-Location 'C:\Users\ck\OneDrive - National University\Documents\StudentLearningSystem'
npm.cmd install
Copy-Item backend\.env.example backend\.env
```

`backend/.env` is ignored by git. Keep real credentials there; do not put secrets in frontend files or `.env.example`.

### Create the first administrator

Set these values in `backend/.env` before bootstrapping an admin:

```dotenv
BOOTSTRAP_ADMIN_NAME=System Administrator
BOOTSTRAP_ADMIN_EMAIL=admin@example.com
BOOTSTRAP_ADMIN_PASSWORD=replace-with-a-unique-password-of-at-least-12-characters
```

Then run this once:

```powershell
npm.cmd --workspace backend run create-admin
```

The script refuses to create another administrator if one already exists. It uses only the values you set locally; there are no default demo credentials. Public registration creates student accounts only.

After signing in with the new administrator account, open **Accounts** to create an instructor. Choose a unique email and a strong password of at least 12 characters. Do not put real passwords in source files or share them in screenshots.

### Run the application

From the project root:

```powershell
npm.cmd run dev
```

- Frontend: `http://127.0.0.1:5173`
- Backend health: `http://127.0.0.1:4000/api/health`

Or run the services in separate terminals:

```powershell
npm.cmd run dev:api
```

```powershell
npm.cmd run dev:web
```

The Vite development server proxies `/api` requests to Express. The backend binds to loopback (`127.0.0.1`) and does not serve the React site at `/`; `GET /` returning a route-not-found response is expected.

## Database and migrations

- Default database: `backend/data/student-learning.sqlite`.
- Override with `DATABASE_FILE`; relative paths resolve from `backend/`.
- SQLite uses foreign keys and WAL mode. The backend applies additive schema migrations during startup and seeds the IT learning catalog when needed.
- The migration retains the existing student, course, lesson, quiz, attempt, and progress records. A verified pre-migration backup is stored as `backend/data/student-learning.pre-capstone-20261220.sqlite`.
- Newly registered student passwords are salted `scrypt` hashes. Session tokens are random, held in `HttpOnly`/`SameSite=Lax` cookies, and stored as hashes in SQLite.
- Legacy accounts without a usable password hash remain preserved but cannot sign in until their identity is verified. An administrator can set a new password for another account from **Accounts**; the system stores only its salted hash and revokes that account's sessions. Existing passwords cannot be recovered, and the reset does not alter progress or profile data. The admin console does not reset the signed-in administrator's own password.
- Runtime database files and backups are ignored by git. Handle real student records as private data.

## API overview

Successful responses use `{ "data": ... }`; validation and request failures use an `{ "error": { "message": ... } }` envelope. Deletes return HTTP `204`. Authenticated endpoints require the session cookie.

| Prefix or path | Purpose |
|---|---|
| `GET /api/health` | Backend/database health |
| `/api/auth/*` | Student registration, login/logout, current session, admin bootstrap status |
| `/api/courses`, `/api/lessons`, `/api/quizzes`, `/api/materials`, `/api/progress` | Existing learning catalog and student records |
| `/api/capstone/*` | Student dashboard, micro-learning, daily quizzes, challenges, interviews, competencies, gamification |
| `/api/instructor/*` | Cohorts, content, assignments, student monitoring, reports, and reviews |
| `/api/admin/*` | Administrator-only instructor creation, account status, and password reset |
| `/api/ai/*` | Provider status and optional generation/feedback endpoints |

Database tables include the original catalog and attempt tables plus users, profiles, sessions, competencies, micro-learning progress, daily assignments, competency assessments, coding challenges/submissions, gamification transactions/badges, interview sessions/evaluations, cohorts, assignments, and AI-generation audit records.

## Optional integrations

### AI provider

Set the following **only in `backend/.env`** when a provider key is available:

```dotenv
AI_PROVIDER=openai
AI_API_KEY=your-server-side-provider-key
AI_MODEL=gpt-4o-mini
AI_BASE_URL=https://api.openai.com/v1
```

The server validates generated content and stores generation records. When unconfigured, AI status is `configured: false` and generation returns HTTP `503`; no sample or fabricated AI output is returned.

### Isolated code runner

Set `CODE_RUNNER_URL` and `CODE_RUNNER_TOKEN` in `backend/.env` only after deploying an isolated runner. It must accept an authenticated JSON request containing `language`, `sourceCode`, and test cases, then return `{ "results": [{ "passed": true }] }` with one result per case. The adapter only accepts HTTPS or localhost endpoints. No runner is bundled or configured by default; instructor review remains available.

## Validation and tests

```powershell
npm.cmd run lint
npm.cmd run build
npm.cmd --workspace backend test
```

Backend integration tests use temporary SQLite databases and cover registration/login, protected-route and logout behavior, admin password resets, role boundaries, course/lesson CRUD, quiz scoring and saved answers, activity points, assignment visibility, coding/interview submissions and reviews (including runner-error manual review), AI-unconfigured status, and database persistence. The test command includes both API integration files. The production frontend build is written to `frontend/dist/`.

## Known configuration requirements

- A first administrator must be provisioned locally using the bootstrap script; create instructor accounts from the administrator's Accounts page.
- If an existing account has no usable password hash, verify the person's identity and set a new password from Accounts. Never attempt to retrieve or guess the old password.
- AI features require a valid server-side provider configuration and were not live-tested without credentials.
- Automated code evaluation requires a separately deployed isolated runner; without one, submissions use instructor review.
- This project is intended for local development/demo use. Before public deployment, configure HTTPS, secure cookie/proxy settings, backups, rate limiting, operational monitoring, and a privacy-compliant AI/data-retention policy.
