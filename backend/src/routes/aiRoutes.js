import { Router } from 'express'
import * as ai from '../controllers/aiController.js'
import { requireRole } from '../middleware/auth.js'
import { validateBody, validateId } from '../middleware/validation.js'
import { challengeGenerationSchema, quizGenerationSchema } from '../validation/schemas.js'

const router = Router()
router.get('/status', ai.getAiStatus)
router.post('/quizzes', requireRole('instructor', 'admin'), validateBody(quizGenerationSchema), ai.generateQuiz)
router.post('/challenges', requireRole('instructor', 'admin'), validateBody(challengeGenerationSchema), ai.generateChallenge)
router.post('/recommendations', requireRole('student'), ai.generateRecommendations)
router.post('/interviews/:id/feedback', requireRole('student'), validateId(), ai.generateInterviewFeedback)

export default router
