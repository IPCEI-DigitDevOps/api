import { FastifyInstance } from 'fastify'
import { getGlobalApp } from '../setup/globalSetup'
import { loginAdminPayload, loginPayload, testUser } from '../utils/testData'
import { LoginReponseType } from '../../routes/v1/api/auth/schema'
import { createUsers } from '../utils/createUser'
import { createSuiteCleanup, SuiteCleanup } from '../utils/suiteCleanup'

describe('Admin user list and details tests', () => {
  let app: FastifyInstance
  let cleanup: SuiteCleanup
  let adminToken: string
  let userToken: string
  let createdUserName: string
  let createdUserId: number
  const agentCode = testUser.agent

  beforeAll(async () => {
    app = await getGlobalApp()
    cleanup = await createSuiteCleanup(app)

    adminToken = ((await app.inject(loginAdminPayload)).json() as LoginReponseType)?.token?.access_token
    userToken = ((await app.inject(loginPayload)).json() as LoginReponseType)?.token?.access_token

    const createdUser = await createUsers(app, agentCode)
    cleanup.usernames.push(createdUser.userName)
    createdUserName = createdUser.userName
    createdUserId = createdUser.userId
  })

  afterAll(async () => {
    await cleanup.run()
    await app.close()
  })

  test('GET /v1/api/admin/user returns the users of the agent', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/v1/api/admin/user',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${adminToken}` },
    })

    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(Array.isArray(body)).toBe(true)

    const userNames = body.map((user: { userName: string }) => user.userName)
    expect(userNames).toContain(testUser.userName)
    expect(userNames).toContain(createdUserName)

    const createdUser = body.find((user: { userId: number }) => user.userId === createdUserId)
    expect(createdUser.profile).toEqual(
      expect.objectContaining({ firstName: expect.any(String), lastName: expect.any(String) }),
    )
    expect(createdUser.approvalStatus).toEqual(expect.any(String))
  })

  test('GET /v1/api/admin/user/:userId returns user details', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/v1/api/admin/user/${createdUserId}`,
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${adminToken}` },
    })

    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body.user.userId).toBe(createdUserId)
    expect(body.user.userName).toBe(createdUserName)
    expect(Array.isArray(body.user.approvalRequests)).toBe(true)
    // Registration creates an organization for the user
    expect(body.organizations.length).toBeGreaterThan(0)
    expect(body.iam).toEqual(
      expect.objectContaining({ enabled: expect.any(Boolean), groups: expect.any(Array) }),
    )
  })

  test('GET /v1/api/admin/user/:userId returns 400 for an unknown user', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/v1/api/admin/user/2147483000',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${adminToken}` },
    })

    expect(res.statusCode).toBe(400)
  })

  test('portal user cannot list users or read user details', async () => {
    const listRes = await app.inject({
      method: 'GET',
      url: '/v1/api/admin/user',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${userToken}` },
    })
    expect(listRes.statusCode).toBe(403)

    const detailsRes = await app.inject({
      method: 'GET',
      url: `/v1/api/admin/user/${createdUserId}`,
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${userToken}` },
    })
    expect(detailsRes.statusCode).toBe(403)
  })

  test('rejects a request without token', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/v1/api/admin/user',
      headers: { 'platform-agent': agentCode },
    })

    expect(res.statusCode).toBe(401)
  })
})
