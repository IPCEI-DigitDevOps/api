import { FastifyInstance } from 'fastify'
import { getGlobalApp } from '../setup/globalSetup'
import { loginAdminPayload, loginPayload, testAdminUser, testUser } from '../utils/testData'
import { LoginReponseType } from '../../routes/v1/api/auth/schema'
import { StatusPayloadType } from '../../routes/v1/api/admin/user/userSchema'
import { AdminActionEnum } from '../../types/adminActionEnum'
import { createUsers } from '../utils/createUser'
import { createSuiteCleanup, SuiteCleanup } from '../utils/suiteCleanup'

describe('Admin activity log tests', () => {
  let app: FastifyInstance
  let cleanup: SuiteCleanup
  let adminToken: string
  let userToken: string
  let createdUserId: number
  const agentCode = testUser.agent

  beforeAll(async () => {
    app = await getGlobalApp()
    cleanup = await createSuiteCleanup(app)

    adminToken = ((await app.inject(loginAdminPayload)).json() as LoginReponseType)?.token?.access_token
    userToken = ((await app.inject(loginPayload)).json() as LoginReponseType)?.token?.access_token

    const createdUser = await createUsers(app, agentCode)
    cleanup.usernames.push(createdUser.userName)
    createdUserId = createdUser.userId

    // Produces an activity log row for the created user
    const statusRes = await app.inject({
      method: 'POST',
      url: '/v1/api/admin/user/status',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${adminToken}` },
      body: { userId: createdUserId, status: 'enable' } as StatusPayloadType,
    })
    expect(statusRes.statusCode).toBe(200)
  })

  afterAll(async () => {
    await cleanup.run()
    await app.close()
  })

  test('GET /v1/api/admin/activity/user/:entityId returns the activity of a user', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/v1/api/admin/activity/user/${createdUserId}`,
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${adminToken}` },
    })

    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(Array.isArray(body)).toBe(true)
    expect(body.length).toBe(1)
    expect(body[0].action).toBe(AdminActionEnum.ENABLE)
    expect(body[0].adminActivityLogId).toEqual(expect.any(Number))
    expect(body[0].createdDate).toEqual(expect.any(String))
    expect(body[0].createdByUser?.userName).toBe(testAdminUser.userName)
  })

  test('returns an empty list for a user without activity', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/v1/api/admin/activity/user/2147483000',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${adminToken}` },
    })

    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual([])
  })

  test('rejects a non-numeric entityId', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/v1/api/admin/activity/user/not-a-number',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${adminToken}` },
    })

    expect(res.statusCode).toBe(400)
  })

  test('portal user cannot read the activity log', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/v1/api/admin/activity/user/${createdUserId}`,
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${userToken}` },
    })

    expect(res.statusCode).toBe(403)
  })

  test('rejects a request without token', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/v1/api/admin/activity/user/${createdUserId}`,
      headers: { 'platform-agent': agentCode },
    })

    expect(res.statusCode).toBe(401)
  })
})
