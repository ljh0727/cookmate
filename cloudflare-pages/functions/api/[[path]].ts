import worker from '../../../worker/index'

interface PagesContext {
  request: Request
  env: Parameters<typeof worker.fetch>[1]
}

export async function onRequest(context: PagesContext) {
  return worker.fetch(context.request, context.env)
}
