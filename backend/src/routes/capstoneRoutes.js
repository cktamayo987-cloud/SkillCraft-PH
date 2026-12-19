import { Router } from 'express'
import * as capstone from '../controllers/capstoneController.js'
import { requireRole } from '../middleware/auth.js'
import { validateBody, validateId } from '../middleware/validation.js'
import {
  activityCompletionSchema,
  codeSubmissionSchema,
  interviewResponseSchema,
  interviewStartSchema,
} from '../validation/schemas.js'

const router = Router()
router.use(requireRole('student'))

router.get('/dashboard', capstone.getStudentDashboard)
router.get('/activities', capstone.getActivities)
router.get('/activities/daily', capstone.getDailyActivities)
router.post('/activities/:id/complete', validateId(), validateBody(activityCompletionSchema), capstone.completeActivity)
router.get('/daily-quizzes', capstone.getDailyQuizzes)
router.get('/assignments', capstone.getStudentAssignments)
router.get('/competencies', capstone.getCompetencies)
router.get('/gamification', capstone.getGamification)
router.get('/leaderboard', capstone.getLeaderboard)
router.get('/challenges', capstone.getChallenges)
router.get('/challenges/:id', validateId(), capstone.getChallenge)
router.get('/submissions', capstone.getMySubmissions)
router.post('/challenges/:id/submissions', validateId(), validateBody(codeSubmissionSchema), capstone.createCodeSubmission)
router.get('/interviews/scenarios', capstone.getInterviewScenarios)
router.get('/interviews', capstone.getInterviewHistory)
router.get('/interviews/:id', validateId(), capstone.getInterviewSession)
router.post('/interviews', validateBody(interviewStartSchema), capstone.startInterview)
router.put('/interviews/:id/response', validateId(), validateBody(interviewResponseSchema), capstone.saveInterviewResponse)
router.post('/interviews/:id/submit', validateId(), capstone.submitInterview)
router.get('/runtime-status', capstone.getRuntimeStatus)

export default router
