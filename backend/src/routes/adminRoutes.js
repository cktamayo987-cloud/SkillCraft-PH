import { Router } from 'express'
import * as instructor from '../controllers/instructorController.js'
import { requireRole } from '../middleware/auth.js'
import { validateBody, validateId } from '../middleware/validation.js'
import {
  instructorCreateSchema,
  passwordResetSchema,
  userStatusSchema,
} from '../validation/schemas.js'

const router = Router()
router.use(requireRole('admin'))

router.get('/users', instructor.listUsers)
router.post('/instructors', validateBody(instructorCreateSchema), instructor.createInstructor)
router.patch('/users/:id/status', validateId(), validateBody(userStatusSchema), instructor.setUserStatus)
router.patch('/users/:id/password', validateId(), validateBody(passwordResetSchema), instructor.resetUserPassword)

export default router
