import { FastifyInstance } from 'fastify'
import { getGlobalApp } from '../setup/globalSetup'
import { loginAdminPayload, loginPayload, testUser } from '../utils/testData'
import { LoginReponseType } from '../../routes/v1/api/auth/schema'
import { CrudReponseType, RequestStatusEnum } from '../../sharedShema/response'
import { Agents } from '../../entities/public/agents.entity'
import { getUniqueEmail } from '../utils/stringTestUtils'
import { createSuiteCleanup, SuiteCleanup } from '../utils/suiteCleanup'

describe('Admin info email tests', () => {
  let app: FastifyInstance
  let cleanup: SuiteCleanup
  let adminToken: string
  let userToken: string
  const agentCode = testUser.agent

  beforeAll(async () => {
    app = await getGlobalApp()
    cleanup = await createSuiteCleanup(app)

    adminToken = ((await app.inject(loginAdminPayload)).json() as LoginReponseType)?.token?.access_token
    userToken = ((await app.inject(loginPayload)).json() as LoginReponseType)?.token?.access_token

    // The update test changes the agent row: put the original email back afterwards
    const agentId = app.agentList.find(p => p.agentCode === agentCode)?.agentId
    const agentRepo = app.orm['typeorm'].getRepository(Agents)
    const agent = await agentRepo.findOne({ where: { agentId } })
    const originalInfoEmail = agent?.infoEmail ?? null
    cleanup.onCleanup(async () => {
      await agentRepo.update({ agentId }, { infoEmail: originalInfoEmail })
    })
  })

  afterAll(async () => {
    await cleanup.run()
    await app.close()
  })

  test('GET /v1/api/admin/info/email returns the info email', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/v1/api/admin/info/email',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${adminToken}` },
    })

    expect(res.statusCode).toBe(200)
    expect(res.json()).toHaveProperty('email')
  })

  test('POST /v1/api/admin/info/email updates the info email', async () => {
    const newEmail = getUniqueEmail('info-')

    const res = await app.inject({
      method: 'POST',
      url: '/v1/api/admin/info/email',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${adminToken}` },
      body: { email: newEmail },
    })

    expect(res.statusCode).toBe(200)
    expect((res.json() as CrudReponseType).message).toBe(RequestStatusEnum.UPDATED)

    const verifyRes = await app.inject({
      method: 'GET',
      url: '/v1/api/admin/info/email',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${adminToken}` },
    })

    expect(verifyRes.statusCode).toBe(200)
    expect(verifyRes.json().email).toBe(newEmail)
  })

  test('POST rejects a missing email', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/api/admin/info/email',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${adminToken}` },
      body: {},
    })

    expect(res.statusCode).toBe(400)
  })

  test('portal user cannot read or update the info email', async () => {
    const getRes = await app.inject({
      method: 'GET',
      url: '/v1/api/admin/info/email',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${userToken}` },
    })
    expect(getRes.statusCode).toBe(403)

    const postRes = await app.inject({
      method: 'POST',
      url: '/v1/api/admin/info/email',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${userToken}` },
      body: { email: getUniqueEmail('info-') },
    })
    expect(postRes.statusCode).toBe(403)
  })

  test('rejects a request without token', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/v1/api/admin/info/email',
      headers: { 'platform-agent': agentCode },
    })

    expect(res.statusCode).toBe(401)
  })
})
