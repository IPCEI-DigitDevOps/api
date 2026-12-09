import { FastifyInstance } from 'fastify'
import { getGlobalApp } from '../setup/globalSetup'
import { loginAdminPayload, testUser } from '../utils/testData'
import { LoginReponseType } from '../../routes/v1/api/auth/schema'
import { CrudReponseType, RequestStatusEnum } from '../../sharedShema/response'
import { getUniqueEmail, getUniqueUsername } from '../utils/stringTestUtils'
import { createSuiteCleanup, SuiteCleanup } from '../utils/suiteCleanup'

describe('Organization tests', () => {
  let app: FastifyInstance
  let cleanup: SuiteCleanup
  let accessToken: string
  let activeOrgId: number
  let invitedUserName: string
  const agentCode = testUser.agent

  beforeAll(async () => {
    app = await getGlobalApp()
    cleanup = await createSuiteCleanup(app)

    const login = (await app.inject(loginAdminPayload)).json() as LoginReponseType
    accessToken = login?.token?.access_token
    activeOrgId = login?.activeOrgId

    // Invitation emails are never sent from tests
    app.templates.sendInvite = jest.fn().mockResolvedValue(undefined)

    // An invited user becomes a member of the organization
    invitedUserName = getUniqueUsername()
    cleanup.usernames.push(invitedUserName)
    const inviteRes = await app.inject({
      method: 'POST',
      url: '/v1/api/invite',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${accessToken}` },
      body: {
        userName: invitedUserName,
        email: getUniqueEmail(),
        firstName: 'OrgMember',
        lastName: 'Test',
      },
    })
    expect(inviteRes.statusCode).toBe(200)
  })

  afterAll(async () => {
    await cleanup.run()
    await app.close()
  })

  test('GET /v1/api/organization/active returns the active organization', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/v1/api/organization/active',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${accessToken}` },
    })

    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body.userOrganizationId).toBe(activeOrgId)
    expect(body.name).toEqual(expect.any(String))
  })

  test('GET /v1/api/organization/users returns the invited members', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/v1/api/organization/users',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${accessToken}` },
    })

    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(Array.isArray(body)).toBe(true)

    const invitedUser = body.find((user: { userName: string }) => user.userName === invitedUserName)
    expect(invitedUser).toBeDefined()
    expect(invitedUser.lastInvitation).toEqual(expect.objectContaining({ used: false }))
  })

  test('POST /v1/api/organization/switch-org switches to an organization the user belongs to', async () => {
    // Switching to the current organization keeps the shared admin user's state unchanged
    const res = await app.inject({
      method: 'POST',
      url: '/v1/api/organization/switch-org',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${accessToken}` },
      body: { orgId: activeOrgId },
    })

    expect(res.statusCode).toBe(200)
    expect((res.json() as CrudReponseType).message).toBe(RequestStatusEnum.UPDATED)
  })

  test('POST /v1/api/organization/switch-org rejects an organization the user does not belong to', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/api/organization/switch-org',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${accessToken}` },
      body: { orgId: 2147483000 },
    })

    expect(res.statusCode).toBe(400)
  })

  test('POST /v1/api/organization/switch-org rejects a missing orgId', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/api/organization/switch-org',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${accessToken}` },
      body: {},
    })

    expect(res.statusCode).toBe(400)
  })

  test('rejects a request without token', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/v1/api/organization/active',
      headers: { 'platform-agent': agentCode },
    })

    expect(res.statusCode).toBe(401)
  })
})
