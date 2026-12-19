import 'dotenv/config'
import { z } from 'zod'
import { createAdminAccount } from '../auth/service.js'
import { database } from '../config/database.js'

const fullName = process.env.BOOTSTRAP_ADMIN_NAME?.trim()
const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim()
const password = process.env.BOOTSTRAP_ADMIN_PASSWORD

if (!fullName || !email || !password) {
  console.error('Set BOOTSTRAP_ADMIN_NAME, BOOTSTRAP_ADMIN_EMAIL, and BOOTSTRAP_ADMIN_PASSWORD in the backend environment.')
  process.exitCode = 1
} else if (!z.object({
  fullName: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(254),
  password: z.string().min(12).max(128),
}).safeParse({ fullName, email, password }).success) {
  console.error('Administrator name, email, or password does not meet the required format.')
  process.exitCode = 1
} else if (database.prepare("SELECT 1 FROM users WHERE role = 'admin' LIMIT 1").get()) {
  console.error('An administrator already exists. Use an existing administrator account.')
  process.exitCode = 1
} else {
  try {
    const user = await createAdminAccount({ fullName, email, password })
    console.log(`Administrator account created for ${user.email}.`)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}

database.close()
