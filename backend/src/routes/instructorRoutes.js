import { Router } from 'express'
import * as instructor from '../controllers/instructorController.js'
import { requireRole } from '../middleware/auth.js'
import { validateBody, validateId } from '../middleware/validation.js'
import {
  activitySchema,
  activityUpdateSchema,
  assignmentSchema,
  assignmentUpdateSchema,
  challengeSchema,
  challengeUpdateSchema,
  cohortSchema,
  cohortStudentSchema,
  codeReviewSchema,
  interviewEvaluationSchema,
  quizManagementSchema,
} from '../validation/schemas.js'

const router = Router()
router.use(requireRole('instructor', 'admin'))

router.get('/dashboard', instructor.getInstructorDashboard)
router.get('/cohorts', instructor.getCohorts)
router.post('/cohorts', validateBody(cohortSchema), instructor.createCohort)
router.post('/cohorts/:id/students', validateId(), validateBody(cohortStudentSchema), instructor.addCohortStudent)
router.get('/students', instructor.getInstructorStudents)
router.get('/students/:id', validateId(), instructor.getInstructorStudent)
router.get('/reports/competency-gaps', instructor.getCompetencyReport)
router.get('/assignments', instructor.getInstructorAssignments)
router.post('/assignments', validateBody(assignmentSchema), instructor.createAssignment)
router.put('/assignments/:id', validateId(), validateBody(assignmentUpdateSchema), instructor.updateInstructorAssignment)
router.get('/competencies', instructor.getManagedCompetencies)

router.get('/activities', instructor.getManagedActivities)
router.post('/activities', validateBody(activitySchema), instructor.createActivity)
router.put('/activities/:id', validateId(), validateBody(activityUpdateSchema), instructor.updateActivity)
router.delete('/activities/:id', validateId(), instructor.archiveActivity)

router.get('/quizzes', instructor.getManagedQuizzes)
router.post('/quizzes', validateBody(quizManagementSchema), instructor.createQuiz)
router.put('/quizzes/:id', validateId(), validateBody(quizManagementSchema), instructor.updateQuiz)
router.delete('/quizzes/:id', validateId(), instructor.archiveQuiz)

router.get('/challenges', instructor.getManagedChallenges)
router.post('/challenges', validateBody(challengeSchema), instructor.createChallenge)
router.put('/challenges/:id', validateId(), validateBody(challengeUpdateSchema), instructor.updateChallenge)
router.delete('/challenges/:id', validateId(), instructor.archiveChallenge)

router.get('/reviews/code', instructor.getPendingReviews)
router.post('/reviews/code/:id', validateId(), validateBody(codeReviewSchema), instructor.reviewCodeSubmission)
router.get('/reviews/interviews', instructor.getPendingInterviews)
router.post('/reviews/interviews/:id', validateId(), validateBody(interviewEvaluationSchema), instructor.evaluateInterview)

export default router
