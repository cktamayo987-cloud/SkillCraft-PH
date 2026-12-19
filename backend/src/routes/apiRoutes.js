import { Router } from 'express'
import * as api from '../controllers/apiController.js'
import { requireRole } from '../middleware/auth.js'
import { validateBody, validateId, validateLessonCompletion } from '../middleware/validation.js'
import {
  attemptSchema,
  courseSchema,
  courseUpdateSchema,
  lessonSchema,
  lessonUpdateSchema,
  materialSchema,
  materialUpdateSchema,
  profileSchema,
} from '../validation/schemas.js'

const router = Router()

const anyPortalRole = requireRole('student', 'instructor', 'admin')
const studentRole = requireRole('student')
const teachingRole = requireRole('instructor', 'admin')

router.get('/student', studentRole, api.getProfile)
router.put('/student', studentRole, validateBody(profileSchema), api.updateProfile)
router.get('/dashboard', studentRole, api.getDashboard)
router.get('/progress', studentRole, api.getProgress)

router.get('/courses', anyPortalRole, api.getCourses)
router.post('/courses', teachingRole, validateBody(courseSchema), api.createCourse)
router.get('/courses/:courseId/lessons', anyPortalRole, validateId('courseId'), api.getLessons)
router.get('/courses/:id', anyPortalRole, validateId(), api.getCourse)
router.put('/courses/:id', teachingRole, validateId(), validateBody(courseUpdateSchema), api.updateCourse)
router.delete('/courses/:id', teachingRole, validateId(), api.deleteCourse)

router.get('/lessons', anyPortalRole, api.getLessons)
router.post('/lessons', teachingRole, validateBody(lessonSchema), api.createLesson)
router.get('/lessons/:id', anyPortalRole, validateId(), api.getLesson)
router.put('/lessons/:id', teachingRole, validateId(), validateBody(lessonUpdateSchema), api.updateLesson)
router.delete('/lessons/:id', teachingRole, validateId(), api.deleteLesson)
router.put('/lessons/:id/progress', studentRole, validateId(), validateLessonCompletion, api.updateLessonProgress)

router.get('/materials', anyPortalRole, api.getMaterials)
router.post('/materials', teachingRole, validateBody(materialSchema), api.createMaterial)
router.get('/materials/:id', anyPortalRole, validateId(), api.getMaterial)
router.put('/materials/:id', teachingRole, validateId(), validateBody(materialUpdateSchema), api.updateMaterial)
router.delete('/materials/:id', teachingRole, validateId(), api.deleteMaterial)

router.get('/quizzes', anyPortalRole, api.getQuizzes)
router.get('/quizzes/:id/questions', anyPortalRole, validateId(), api.getQuizQuestions)
router.post('/quizzes/:id/attempts', studentRole, validateId(), validateBody(attemptSchema), api.submitQuizAttempt)

export default router
