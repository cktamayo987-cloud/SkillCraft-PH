import { Router } from 'express'
import { z } from 'zod'
import * as auth from '../controllers/authController.js'
import { verifyRequestOrigin } from '../middleware/auth.js'
import { validateBody } from '../middleware/validation.js'

const router = Router()
const email = z.string().trim().email().max(254)
const password = z.string().min(10).max(128)
const registrationSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  email,
  password,
  program: z.string().trim().min(2).max(120).optional(),
  inviteCode: z.string().trim().min(6).max(20).optional(),
})
const loginSchema = z.object({
  email,
  password: z.string().min(1).max(128),
})

router.get('/bootstrap-status', auth.bootstrapStatus)
router.post('/register', verifyRequestOrigin, validateBody(registrationSchema), auth.register)
router.post('/login', verifyRequestOrigin, validateBody(loginSchema), auth.login)
router.get('/me', auth.currentSession)
router.post('/logout', verifyRequestOrigin, auth.logout)

export default router
