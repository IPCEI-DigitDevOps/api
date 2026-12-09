import { FastifyInstance } from 'fastify'
import { getGlobalApp } from '../setup/globalSetup'
import { loginAdminPayload, testUser } from '../utils/testData'
import { LoginReponseType } from '../../routes/v1/api/auth/schema'
import { UserSocketEventEnum } from '../../plugins/socket/_socketType'
import { createSuiteCleanup, SuiteCleanup } from '../utils/suiteCleanup'

describe('Status and health check tests', () => {
  let app: FastifyInstance
  let cleanup: SuiteCleanup
  const agentCode = testUser.agent

  beforeAll(async () => {
    app = await getGlobalApp()
    cleanup = await createSuiteCleanup(app)
  })

  afterAll(async () => {
    await cleanup.run()
    await app.close()
  })

  test('GET /health-check answers ok', async () => {
    const res = await app.inject({ method: 'GET', url: '/health-check' })

    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ health: 'ok' })
  })

  test('GET /health-check echoes the name query parameter', async () => {
    const res = await app.inject({ method: 'GET', url: '/health-check?name=unit-test' })

    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ health: 'unit-test' })
  })

  test('GET /v1/api/status returns the app settings without login', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/v1/api/status',
      headers: { 'platform-agent': agentCode },
    })

    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(Array.isArray(body.languages)).toBe(true)
    expect(body.languages.length).toBeGreaterThan(0)
    expect(body.agentName).toEqual(expect.any(String))
    expect(body.agentType).toEqual(expect.any(String))
    expect(body).toHaveProperty('uuid')
  })

  test('GET /v1/api/status/registration-countries returns the countries lookup without login', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/v1/api/status/registration-countries',
      headers: { 'platform-agent': agentCode },
    })

    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(Array.isArray(body.lookupCodes)).toBe(true)
    // Seeded by the migrations
    expect(body.lookupCodes.length).toBeGreaterThan(0)
  })

  describe('GET /v1/api/status/socket-update (test route)', () => {
    test('sends a socket update for a user with edit rights', async () => {
      const adminToken = ((await app.inject(loginAdminPayload)).json() as LoginReponseType)?.token?.access_token
      const updateSpy = jest.spyOn(app.userNsp, 'update').mockResolvedValue(undefined)

      const res = await app.inject({
        method: 'GET',
        url: '/v1/api/status/socket-update',
        headers: { 'platform-agent': agentCode, Authorization: `Bearer ${adminToken}` },
      })

      expect(res.statusCode).toBe(200)
      expect(res.json()).toEqual({ posted: 'ok' })
      expect(updateSpy).toHaveBeenCalledWith(
        expect.objectContaining({ eventType: UserSocketEventEnum.updateResource }),
      )
      updateSpy.mockRestore()
    })

    test('rejects a request without token', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/v1/api/status/socket-update',
        headers: { 'platform-agent': agentCode },
      })

      expect(res.statusCode).toBe(401)
    })
  })
})
