import { FastifyInstance } from 'fastify'
import { getGlobalApp } from '../setup/globalSetup'
import { loginAdminPayload, testUser } from '../utils/testData'
import { LoginReponseType } from '../../routes/v1/api/auth/schema'
import { getUniqueEmail, getUniqueUsername } from '../utils/stringTestUtils'
import { createSuiteCleanup, SuiteCleanup } from '../utils/suiteCleanup'

describe('User invite list', () => {
  let app: FastifyInstance
  let cleanup: SuiteCleanup
  let accessToken: string
  const agentCode = testUser.agent

  beforeAll(async () => {
    app = await getGlobalApp()
    cleanup = await createSuiteCleanup(app)
    accessToken = ((await app.inject(loginAdminPayload)).json() as LoginReponseType)?.token?.access_token

    // Invitation emails are never sent from tests
    app.templates.sendInvite = jest.fn().mockResolvedValue(undefined)
  })

  afterAll(async () => {
    await cleanup.run()
    await app.close()
  })

  it('should list the invitations of the active organization', async () => {
    const email = getUniqueEmail()
    const userName = getUniqueUsername()
    cleanup.usernames.push(userName)

    const inviteRes = await app.inject({
      method: 'POST',
      url: '/v1/api/invite',
      headers: { 'platform-agent': agentCode, authorization: `Bearer ${accessToken}` },
      body: { userName, email, firstName: 'ListFirst', lastName: 'ListLast' },
    })
    expect(inviteRes.statusCode).toBe(200)

    const res = await app.inject({
      method: 'GET',
      url: '/v1/api/invite',
      headers: { 'platform-agent': agentCode, authorization: `Bearer ${accessToken}` },
    })

    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(Array.isArray(body)).toBe(true)

    const invited = body.find((user: { userName: string }) => user.userName === userName)
    expect(invited).toBeDefined()
    expect(invited.email).toBe(email)
    expect(invited.profile).toEqual(expect.objectContaining({ firstName: 'ListFirst', lastName: 'ListLast' }))
    expect(invited.userInvitations.length).toBeGreaterThan(0)
    expect(invited.lastInvitation).toEqual(expect.objectContaining({ used: false, email }))
  })

  it('should not list revoked invitations as unused', async () => {
    const email = getUniqueEmail()
    const userName = getUniqueUsername()
    cleanup.usernames.push(userName)

    await app.inject({
      method: 'POST',
      url: '/v1/api/invite',
      headers: { 'platform-agent': agentCode, authorization: `Bearer ${accessToken}` },
      body: { userName, email, firstName: 'RevokedFirst', lastName: 'RevokedLast' },
    })

    const listRes = await app.inject({
      method: 'GET',
      url: '/v1/api/invite',
      headers: { 'platform-agent': agentCode, authorization: `Bearer ${accessToken}` },
    })
    const invitationId = listRes.json().find((user: { userName: string }) => user.userName === userName)
      ?.lastInvitation?.invitationId
    expect(invitationId).toEqual(expect.any(Number))

    const revokeRes = await app.inject({
      method: 'POST',
      url: `/v1/api/invite/revoke/${invitationId}`,
      headers: { 'platform-agent': agentCode, authorization: `Bearer ${accessToken}` },
    })
    expect(revokeRes.statusCode).toBe(200)

    const res = await app.inject({
      method: 'GET',
      url: '/v1/api/invite',
      headers: { 'platform-agent': agentCode, authorization: `Bearer ${accessToken}` },
    })
    const revoked = res.json().find((user: { userName: string }) => user.userName === userName)
    expect(revoked).toBeDefined()
    expect(new Date(revoked.lastInvitation.expiredDate).getTime()).toBeLessThanOrEqual(Date.now())
  })

  it('should reject a request without token', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/v1/api/invite',
      headers: { 'platform-agent': agentCode },
    })

    expect(res.statusCode).toBe(401)
  })
})
