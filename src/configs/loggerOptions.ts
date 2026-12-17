import { FastifyRequest } from 'fastify'
import { LoggerOptions, stdSerializers } from 'pino'
import { RequestHeaderEnum } from '../types/requestHeaderEnum'
import { NodeEnvEnum } from '../types/SystemEnum'
import { redactLogLine } from './logRedaction'

export const isLocalDevelopment =
  process.env.NODE_ENV === NodeEnvEnum.development_locally ||
  process.env.NODE_ENV === NodeEnvEnum.development_docker

// Only these headers are logged, so a new credential header can never leak.
const LOGGED_HEADERS = [
  'host',
  'origin',
  'referer',
  'user-agent',
  'content-type',
  'content-length',
  'x-request-id',
  'x-forwarded-for',
  'x-real-ip',
  'traceparent',
  RequestHeaderEnum.AGENT,
  RequestHeaderEnum.USER_LANGUAGE,
]

/**
 * HTTP client errors carry the whole request, response and socket. Keep only
 * what is needed to see which call failed and why.
 */
const serializeError = (err: any) => {
  const serialized: any = stdSerializers.err(err)
  // Pino returns anything that is not an error unchanged
  if (serialized === err) return serialized

  const { config, request, response, ...rest } = serialized
  // Copied from axios errors, it would bring the full request back
  delete rest.toJSON
  if (!config && !request && !response) return rest

  return {
    ...rest,
    http: {
      method: config?.method,
      url: config?.url ?? response?.url,
      statusCode: response?.status ?? response?.statusCode,
      responseData: response?.data,
    },
  }
}

export const LoggerConfig: LoggerOptions = {
  level: process.env.LOG_LEVEL || 'info',
  name: 'platform-api',
  // Keep raw pino output for Kubernetes/Fluent Bit pipelines (single-line JSON).
  transport: isLocalDevelopment
    ? {
        targets: [
          {
            target: 'pino-pretty', //'pino/file',
            options: { destination: 1 },
          },
        ],
      }
    : undefined,
  timestamp: () => {
    const dateString = new Date(Date.now()).toISOString()
    return `,"@timestamp":"${dateString}"`
  },
  // What is hidden is defined in logRedaction.ts
  hooks: {
    streamWrite: redactLogLine,
  },
  serializers: {
    req: function (request: FastifyRequest) {
      return {
        method: request.method,
        url: request.raw.url,
        routeUrl: request.routeOptions.url,
        headers: Object.fromEntries(
          LOGGED_HEADERS.filter(
            name => request.headers[name] !== undefined,
          ).map(name => [name, request.headers[name]]),
        ),
        body: request?.body,
        hostname: request.hostname,
        remoteAddress: request.ip,
        remotePort: request.socket?.remotePort,
      }
    },
    res: function (reply: any) {
      return {
        statusCode: reply.statusCode,
        responseTime: reply.elapsedTime,
      }
    },
    err: serializeError,
    error: serializeError,
  },
}
