export function validateBody(schema) {
  return (request, response, next) => {
    const result = schema.safeParse(request.body)
    if (!result.success) {
      next(result.error)
      return
    }
    request.validated = result.data
    next()
  }
}

export function validateId(parameter = 'id') {
  return (request, response, next) => {
    const value = Number(request.params[parameter])
    if (!Number.isSafeInteger(value) || value <= 0) {
      response.status(400).json({ error: { message: `Invalid ${parameter}.` } })
      return
    }
    if (parameter === 'courseId') request.courseId = value
    else request.id = value
    next()
  }
}

export function validateLessonCompletion(request, response, next) {
  if (!request.body || typeof request.body.completed !== 'boolean') {
    response.status(400).json({ error: { message: 'completed must be a boolean.' } })
    return
  }
  request.validated = { completed: request.body.completed }
  next()
}
