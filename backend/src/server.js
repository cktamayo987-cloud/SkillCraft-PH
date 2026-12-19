import 'dotenv/config'
import { app } from './app.js'
import { database, databaseFile } from './config/database.js'

const port = Number(process.env.PORT || 4000)
const host = process.env.HOST || '127.0.0.1'

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be a valid TCP port.')
}

if (host !== '127.0.0.1') {
  throw new Error('HOST must be 127.0.0.1; network access requires authentication and authorization.')
}

const server = app.listen(port, host, () => {
  console.log(`Student Learning API listening at http://${host}:${port}`)
  console.log(`SQLite database: ${databaseFile}`)
})

function shutdown() {
  server.close(() => {
    database.close()
    process.exit(0)
  })
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
