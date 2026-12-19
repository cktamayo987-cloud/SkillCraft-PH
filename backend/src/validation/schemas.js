import { z } from 'zod'

const id = z.coerce.number().int().positive()
const optionalText = max => z.string().trim().max(max).optional()
const httpUrl = z.string().trim().url().max(2048).optional().or(z.literal('')).refine(
  value => !value || /^https?:\/\//i.test(value),
  'URL must use HTTP or HTTPS.',
)

export const courseSchema = z.object({
  title: z.string().trim().min(2).max(120),
  description: optionalText(1000).default(''),
  category: z.string().trim().min(1).max(60).default('General'),
})

export const courseUpdateSchema = courseSchema.partial().refine(
  value => Object.keys(value).length > 0,
  'Provide at least one field to update.',
)

export const lessonSchema = z.object({
  courseId: id,
  title: z.string().trim().min(2).max(160),
  description: optionalText(1000).default(''),
  duration: z.string().trim().min(1).max(30).default('20 min'),
})

export const lessonUpdateSchema = lessonSchema.partial().refine(
  value => Object.keys(value).length > 0,
  'Provide at least one field to update.',
)

const materialFields = {
  courseId: id.optional(),
  lessonId: id.optional(),
  title: z.string().trim().min(2).max(160),
  type: z.enum(['document', 'video', 'link', 'file']).default('document'),
  url: httpUrl,
  description: optionalText(1000).default(''),
}

export const materialSchema = z.object(materialFields).refine(value => value.courseId || value.lessonId, {
  message: 'A course or lesson is required.',
  path: ['courseId'],
})

export const materialUpdateSchema = z.object(materialFields).partial().refine(
  value => Object.keys(value).length > 0,
  'Provide at least one field to update.',
)

export const profileSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(254),
})

export const attemptSchema = z.object({
  answers: z.array(z.object({
    questionId: id,
    choiceId: id,
  })).min(1).max(100),
})

export const routeIdSchema = id

export const activityCompletionSchema = z.object({
  reflection: optionalText(2000).default(''),
}).default({ reflection: '' })

export const codeSubmissionSchema = z.object({
  language: z.enum(['javascript', 'python']),
  sourceCode: z.string().trim().min(1).max(20000),
})

export const interviewStartSchema = z.object({
  scenarioId: id,
})

export const interviewResponseSchema = z.object({
  response: z.string().trim().min(10).max(8000),
})

export const instructorCreateSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(254),
  password: z.string().min(12).max(128),
  department: z.string().trim().min(2).max(120).default('Information Technology'),
  title: z.string().trim().min(2).max(80).default('Instructor'),
})

export const userStatusSchema = z.object({
  active: z.boolean(),
})

export const passwordResetSchema = z.object({
  password: z.string().min(12).max(128),
})

export const cohortSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: optionalText(1000).default(''),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
})

export const cohortStudentSchema = z.object({
  studentId: id,
})

const activityFields = {
  title: z.string().trim().min(3).max(160),
  summary: z.string().trim().min(10).max(500),
  content: z.string().trim().min(20).max(12000),
  category: z.string().trim().min(2).max(80),
  difficulty: z.enum(['beginner', 'intermediate', 'advanced']),
  durationMinutes: z.number().int().min(1).max(60),
  status: z.enum(['draft', 'published', 'archived']).default('published'),
  competencyIds: z.array(id).min(1).max(10),
}

export const activitySchema = z.object(activityFields)
export const activityUpdateSchema = activitySchema.partial().refine(
  value => Object.keys(value).length > 0,
  'Provide at least one field to update.',
)

const quizQuestionSchema = z.object({
  text: z.string().trim().min(8).max(1000),
  choices: z.array(z.string().trim().min(1).max(300)).min(2).max(6),
  correctIndex: z.number().int().min(0).max(5),
  explanation: optionalText(1000).default(''),
}).superRefine((question, context) => {
  if (question.correctIndex >= question.choices.length) {
    context.addIssue({ code: 'custom', path: ['correctIndex'], message: 'Select an existing answer choice.' })
  }
})

const quizFields = {
  courseId: id,
  title: z.string().trim().min(3).max(160),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  difficulty: z.enum(['beginner', 'intermediate', 'advanced']),
  status: z.enum(['draft', 'published', 'archived']).default('published'),
  competencyIds: z.array(id).min(1).max(10),
  questions: z.array(quizQuestionSchema).min(1).max(50),
}

export const quizManagementSchema = z.object(quizFields)

const testCaseSchema = z.object({
  input: z.string().max(2000).refine(value => {
    try {
      JSON.parse(value)
      return true
    } catch {
      return false
    }
  }, 'Input must be valid JSON.'),
  expectedOutput: z.string().max(2000),
  hidden: z.boolean().default(true),
})

const challengeFields = {
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().min(10).max(2000),
  instructions: z.string().trim().min(10).max(10000),
  difficulty: z.enum(['beginner', 'intermediate', 'advanced']),
  language: z.enum(['javascript', 'python']),
  points: z.number().int().min(0).max(1000),
  status: z.enum(['draft', 'published', 'archived']).default('published'),
  competencyIds: z.array(id).min(1).max(10),
  testCases: z.array(testCaseSchema).min(1).max(30),
}

export const challengeSchema = z.object(challengeFields)
export const challengeUpdateSchema = z.object(challengeFields)

export const assignmentSchema = z.object({
  cohortId: id,
  type: z.enum(['activity', 'quiz', 'challenge']),
  resourceId: id,
  title: z.string().trim().min(3).max(160),
  instructions: optionalText(2000).default(''),
  dueAt: z.string().datetime().optional(),
})

export const assignmentUpdateSchema = z.object({
  title: z.string().trim().min(3).max(160).optional(),
  instructions: optionalText(2000),
}).refine(value => Object.keys(value).length > 0, 'Provide at least one field to update.')

export const codeReviewSchema = z.object({
  score: z.number().int().min(0).max(100),
  feedback: z.string().trim().min(10).max(3000),
})

export const interviewEvaluationSchema = z.object({
  score: z.number().int().min(0).max(100),
  feedback: z.string().trim().min(10).max(3000),
  rubric: z.object({
    relevance: z.number().int().min(1).max(5),
    clarity: z.number().int().min(1).max(5),
    evidence: z.number().int().min(1).max(5),
    communication: z.number().int().min(1).max(5),
  }),
})

export const quizGenerationSchema = z.object({
  courseId: id,
  topic: z.string().trim().min(5).max(300),
  questionCount: z.number().int().min(3).max(20),
  difficulty: z.enum(['beginner', 'intermediate', 'advanced']),
  competencyIds: z.array(id).min(1).max(5),
})

export const challengeGenerationSchema = z.object({
  topic: z.string().trim().min(5).max(300),
  difficulty: z.enum(['beginner', 'intermediate', 'advanced']),
  language: z.enum(['javascript', 'python']),
  competencyId: id,
  points: z.number().int().min(0).max(1000).default(25),
})
