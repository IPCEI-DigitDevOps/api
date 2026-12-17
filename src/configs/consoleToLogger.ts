import { format, types } from 'node:util'
import { FastifyBaseLogger } from 'fastify'

const CONSOLE_LEVELS = {
  debug: 'debug',
  log: 'info',
  info: 'info',
  warn: 'warn',
  error: 'error',
} as const

/**
 * Sends console output through the application logger, so it is redacted and
 * reaches Graylog as single-line JSON with a level, like every other log.
 */
export const routeConsoleToLogger = (logger: FastifyBaseLogger): void => {
  for (const [method, level] of Object.entries(CONSOLE_LEVELS)) {
    console[method as keyof typeof CONSOLE_LEVELS] = (...args: unknown[]) => {
      const err = args.find(
        arg => arg instanceof Error || types.isNativeError(arg),
      )
      const isData = (arg: unknown) => typeof arg === 'object' && arg !== null
      const data = args.filter(arg => isData(arg) && arg !== err)
      const text = args.filter(arg => !isData(arg))

      logger[level](
        {
          ...(err ? { err } : {}),
          ...(data.length ? { data: data.length === 1 ? data[0] : data } : {}),
        },
        text.length ? format(...text) : (err as Error)?.message,
      )
    }
  }
}
