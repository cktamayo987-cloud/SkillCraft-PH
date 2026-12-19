export class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export function notFoundHandler(request, response) {
  response.status(404).json({
    error: { message: `Route not found: ${request.method} ${request.path}` },
  })
}

export function errorHandler(error, request, response, next) {
  if (response.headersSent) {
    next(error)
    return
  }

  if (error.name === 'ZodError') {
    response.status(400).json({
      error: {
        message: 'Request validation failed.',
        details: error.issues.map(issue => ({
          field: issue.path.join('.'),
          message: issue.message,
        })),
      },
    })
    return
  }

  if (error.code === 'SQLITE_CONSTRAINT_UNIQUE' || error.errcode === 2067) {
    response.status(409).json({ error: { message: 'A record with that value already exists.' } })
    return
  }

  const status = Number.isInteger(error.status) ? error.status : 500
  const expectedHttpError = error instanceof HttpError
  if (status >= 500 && !expectedHttpError) console.error(error)
  response.status(status).json({
    error: {
      message: expectedHttpError || status < 500
        ? error.message
        : 'An unexpected server error occurred.',
    },
  })
}
