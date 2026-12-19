import express from 'express'
import helmet from 'helmet'
import authRoutes from './routes/authRoutes.js'
import apiRoutes from './routes/apiRoutes.js'
import capstoneRoutes from './routes/capstoneRoutes.js'
import instructorRoutes from './routes/instructorRoutes.js'
import adminRoutes from './routes/adminRoutes.js'
import aiRoutes from './routes/aiRoutes.js'
import { requireAuth, verifyRequestOrigin } from './middleware/auth.js'
import { errorHandler, notFoundHandler } from './middleware/errors.js'

export const app = express()

app.disable('x-powered-by')
app.use(helmet())
app.use(express.json({ limit: '100kb' }))
app.use('/api', verifyRequestOrigin)
app.get('/api/health', (request, response) => {
  response.json({ data: { status: 'ok', database: 'connected' } })
})
app.use('/api/auth', authRoutes)
app.use('/api/capstone', requireAuth, capstoneRoutes)
app.use('/api/instructor', requireAuth, instructorRoutes)
app.use('/api/admin', requireAuth, adminRoutes)
app.use('/api/ai', requireAuth, aiRoutes)
app.use('/api', requireAuth, apiRoutes)
app.use(notFoundHandler)
app.use(errorHandler)
