import axios from 'axios'
import Fastify from 'fastify'
import { QueryFailedError } from 'typeorm'
import { routeConsoleToLogger } from '../../configs/consoleToLogger'
import { LoggerConfig } from '../../configs/loggerOptions'
import { redactLogLine, redactText } from '../../configs/logRedaction'
import { createKeycloakAdminService } from '../../services/keycloakAdminService'
import { createKeycloakAuthService } from '../../services/keycloakAuthService'

const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJMRUFLIn0.c2lnbmF0dXJlTEVBSw'

const createApp = () => {
  const lines: string[] = []
  const app = Fastify({
    disableRequestLogging: true,
    logger: {
      ...LoggerConfig,
      level: 'info',
      transport: undefined,
      stream: {
        write(line: string): void {
          lines.push(line)
        },
      },
    } as any,
  })
  return { app, lines, last: () => JSON.parse(lines[lines.length - 1]) }
}

describe('Log redaction', () => {
  test('hides sensitive request data and keeps debugging data', async () => {
    const { app, last } = createApp()
    app.post('/users/:id', async req => {
      req.log.info({ req }, 'request completed')
      return 'ok'
    })
    await app.inject({
      method: 'POST',
      url: '/users/7?token=LEAK&email=bob%40example.com&key=LEAK&page=2',
      headers: {
        authorization: `Bearer ${JWT}`,
        cookie: 'sessionId=LEAK',
        'x-new-credential': 'LEAK',
        'platform-agent': 'digital-twins',
      },
      payload: {
        userName: 'LEAK',
        email: 'bob@example.com',
        firstName: 'LEAK',
        otpCode: 123456,
        hash: 'LEAK',
        nested: [
          { deep: { refresh_token: 'LEAK', repeatPassword: 'LE"AK\\' } },
        ],
        credentials: { any: ['LEAK'] },
        password: '',
        userId: 42,
        resetPassword: true,
        organizationName: 'Acme',
      },
    })

    const log = last()
    expect(JSON.stringify(log)).not.toMatch(/LEAK|LE\\"AK|bob|123456|eyJ/)
    expect(log.msg).toBe('request completed')
    expect(log.req.routeUrl).toBe('/users/:id')
    expect(log.req.url).toContain('page=2')
    expect(log.req.headers['platform-agent']).toBe('digital-twins')
    expect(log.req.body).toMatchObject({
      email: '***@example.com',
      password: '',
      userId: 42,
      resetPassword: true,
      organizationName: 'Acme',
    })
  })

  test('hides login tokens and Keycloak services', async () => {
    const { app, lines } = createApp()
    const config = {
      keycloakUrl: 'http://127.0.0.1:1',
      realm: 'r',
      clientId: 'cid',
      clientSecret: 'LEAK',
      apiScope: 'a',
    } as any
    const keycloakAuthService = await createKeycloakAuthService(config)
    const keycloakAdminService = await createKeycloakAdminService(config)
    ;(keycloakAdminService as any).kcAdminClient.setAccessToken('LEAK')

    app.log.info({ agentCode: 'x', keycloakAuthService, keycloakAdminService })
    app.log.info(keycloakAuthService)
    app.log.info({
      access_token: 'LEAK',
      refresh_token: 'LEAK',
      expires_in: 300,
    })

    expect(lines).toHaveLength(3)
    expect(lines.join()).not.toContain('LEAK')
    expect(lines[0]).toContain('"agentCode":"x"')
    expect(lines[2]).toContain('"expires_in":300')
  })

  test('keeps failed HTTP calls readable without credentials', async () => {
    const { app, last } = createApp()
    const error: any = await axios
      .post(
        'http://127.0.0.1:1/token?key=LEAK',
        { client_secret: 'LEAK' },
        {
          headers: { Authorization: 'Basic TEVBSzpMRUFLTEVBS0xFQUs=' },
        },
      )
      .catch(e => e)
    error.response = { status: 401, data: { error: 'invalid_client' } }

    for (const key of ['err', 'error']) {
      app.log.error({ [key]: error }, 'call failed')
      const log = last()
      expect(JSON.stringify(log)).not.toMatch(/LEAK|TEVB/)
      expect(log[key].code).toBe('ECONNREFUSED')
      expect(log[key].stack).toBeTruthy()
      expect(log[key].http).toEqual({
        method: 'post',
        url: 'http://127.0.0.1:1/token?key=***',
        statusCode: 401,
        responseData: { error: 'invalid_client' },
      })
    }
  })

  test('hides column values in database errors', () => {
    const { app, last } = createApp()
    const driverError = Object.assign(new Error('duplicate key value'), {
      code: '23505',
      detail: 'Key (user_name, email)=(LEAK, bob@example.com) already exists.',
      constraint: 'UQ_user',
    })
    app.log.error(
      new QueryFailedError(
        'INSERT INTO users VALUES ($1)',
        ['LEAK'],
        driverError,
      ),
    )

    const log = last()
    expect(JSON.stringify(log)).not.toMatch(/LEAK|bob/)
    expect(log.err).toMatchObject({
      code: '23505',
      constraint: 'UQ_user',
      query: 'INSERT INTO users VALUES ($1)',
    })
  })

  test.each([
    ['User not found: bob@example.com', 'User not found: ***@example.com'],
    [
      "User with username 'bob' not found",
      "User with username '***' not found",
    ],
    [`token received ${JWT}`, 'token received ***'],
    ['redis://admin:LEAK@host:6379', 'redis://***@host:6379'],
    [
      'grant_type=password&password=LEAK&a=1',
      'grant_type=password&password=***&a=1',
    ],
    [
      "{ clientSecret: 'LEAK', realm: 'r' }",
      "{ clientSecret: ***, realm: 'r' }",
    ],
    ['sent body={"password":"LEAK"} ok', 'sent body={"password":***} ok'],
    ['Failing row contains (1, LEAK, x).', 'Failing row contains (***)'],
    // Must stay readable
    ['invalid token: jwt expired', 'invalid token: jwt expired'],
    ['Key (org_id)=(12) is not present', 'Key (org_id)=(12) is not present'],
    [
      'connect ECONNREFUSED 127.0.0.1:5432',
      'connect ECONNREFUSED 127.0.0.1:5432',
    ],
    [
      'at f (/app/node_modules/@fastify/session/lib/index.js:1:2)',
      'at f (/app/node_modules/@fastify/session/lib/index.js:1:2)',
    ],
  ])('cleans text: %s', (input, expected) => {
    expect(redactText(input)).toBe(expected)
  })

  test('drops a line that cannot be checked', () => {
    const line = redactLogLine('not json LEAK')
    expect(line).not.toContain('LEAK')
    expect(JSON.parse(line).msg).toContain('dropped')
  })

  test('stays fast on large hostile input', () => {
    const inputs = [
      'a',
      'a=',
      'a: "',
      "token='\\",
      'Key (a)=(',
      '://a:',
      '@a.',
      'eyJa.',
      'a b@',
      '%40',
      'Bearer ',
      ' ',
      '\\',
    ]
    for (const part of inputs) {
      const text = part.repeat(Math.ceil(200_000 / part.length))
      const start = Date.now()
      redactText(text)
      expect({ part, slow: Date.now() - start > 1500 }).toEqual({
        part,
        slow: false,
      })
    }
  })

  test('routes console output through the redacted logger', () => {
    const original = { ...console }
    const { app, last } = createApp()
    try {
      routeConsoleToLogger(app.log)
      console.error('Login failed:', new Error('for bob@example.com'), {
        clientSecret: 'LEAK',
      })
    } finally {
      Object.assign(console, original)
    }
    expect(last()).toMatchObject({
      level: 50,
      msg: 'Login failed:',
      err: { message: 'for ***@example.com' },
      data: { clientSecret: '***' },
    })
  })
})
