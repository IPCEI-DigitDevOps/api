import { FastifyInstance } from 'fastify'
import { getGlobalApp } from '../setup/globalSetup'
import { loginAdminPayload, loginPayload, testUser } from '../utils/testData'
import { LoginReponseType } from '../../routes/v1/api/auth/schema'
import { FndTypeEnum } from '../../types/FndTypeEnum'
import { createSuiteCleanup, getUniqueLookupType, SuiteCleanup } from '../utils/suiteCleanup'

describe('FND lookup tests', () => {
  let app: FastifyInstance
  let cleanup: SuiteCleanup
  let userToken: string
  const agentCode = testUser.agent
  const testLookupType = getUniqueLookupType('UT_FND')
  const testLookupCode = 'UT_FND_CODE'

  beforeAll(async () => {
    app = await getGlobalApp()
    cleanup = await createSuiteCleanup(app)

    const adminToken = ((await app.inject(loginAdminPayload)).json() as LoginReponseType)?.token?.access_token
    userToken = ((await app.inject(loginPayload)).json() as LoginReponseType)?.token?.access_token

    // Seed an active lookup with one value through the lookups API
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000)
    cleanup.lookupTypes.push(testLookupType)

    const lookupRes = await app.inject({
      method: 'POST',
      url: '/v1/api/lookups/codes',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${adminToken}` },
      body: {
        lookupType: testLookupType,
        enabled: true,
        editable: true,
        startDateActive: yesterday,
        purpose: FndTypeEnum.TEST_TYPE,
        tl: [{ languageCode: 'en', translation: { meaning: 'FND test', description: 'FND test lookup' } }],
      },
    })
    expect(lookupRes.statusCode).toBe(200)

    const valueRes = await app.inject({
      method: 'POST',
      url: `/v1/api/lookups/${testLookupType}`,
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${adminToken}` },
      body: {
        lookupCode: testLookupCode,
        enabled: true,
        startDateActive: yesterday,
        tl: [{ languageCode: 'en', translation: { meaning: 'FND value', description: 'FND test value' } }],
      },
    })
    expect(valueRes.statusCode).toBe(200)
  })

  afterAll(async () => {
    await cleanup.run()
    await app.close()
  })

  test('GET /v1/api/fnd/:lookupType returns the lookup with its values and translations', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/v1/api/fnd/${testLookupType}`,
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${userToken}` },
    })

    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body.tl).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ languageCode: 'en', translation: expect.objectContaining({ meaning: 'FND test' }) }),
      ]),
    )
    expect(body.lookupCodes).toHaveLength(1)
    expect(body.lookupCodes[0].lookupCode).toBe(testLookupCode)
    expect(body.lookupCodes[0].tl).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ languageCode: 'en', translation: expect.objectContaining({ meaning: 'FND value' }) }),
      ]),
    )
  })

  test('rejects a request without token', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/v1/api/fnd/${testLookupType}`,
      headers: { 'platform-agent': agentCode },
    })

    expect(res.statusCode).toBe(401)
  })

  test('returns 404 for an unknown lookup type', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/v1/api/fnd/${getUniqueLookupType('UT_MISSING')}`,
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${userToken}` },
    })

    expect(res.statusCode).toBe(404)
  })
})
