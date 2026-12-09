import { FastifyInstance } from 'fastify'
import { getGlobalApp } from '../setup/globalSetup'
import { loginAdminPayload, testAdminUser } from '../utils/testData'
import { LoginReponseType } from '../../routes/v1/api/auth/schema'
import { RequestStatusEnum, CrudReponseType } from '../../sharedShema/response'
import { FndLookups } from '../../entities/fnd/lookups.entity'
import { FndTypeEnum } from '../../types/FndTypeEnum'
import { createSuiteCleanup, getUniqueLookupType, SuiteCleanup } from '../utils/suiteCleanup'

describe('LookupsRoutes Admin user tests', () => {
  let app: FastifyInstance
  let accessToken: string
  let cleanup: SuiteCleanup
  // Each suite uses its own lookup type, so parallel suites never touch each other's data
  const testLookupType = getUniqueLookupType('UT_LKADMIN')

  beforeAll(async () => {
    app = await getGlobalApp()
    cleanup = await createSuiteCleanup(app)
    const res = (await app.inject(loginAdminPayload)).json() as LoginReponseType
    accessToken = res?.token?.access_token
    const repo = app.orm['typeorm'].getRepository(FndLookups)

    const startOfDay = new Date()
    startOfDay.setHours(0, 0, 0, 0)

    const saveObject: FndLookups = {
      lookupType: testLookupType,
      enabled: true,
      startDateActive: startOfDay,
      endDateActive: null,
      createdDate: startOfDay,
      createdBy: -1,
      updatedBy: -1,
      updatedDate: startOfDay,
      editable: true,
      purpose: FndTypeEnum.TEST_TYPE,
    }
    cleanup.lookupTypes.push(testLookupType)
    await repo.save(saveObject)
  })

  afterAll(async () => {
    await cleanup.run()
    await app.close()
  })

  test('POST creates lookup value', async () => {
    const payload = {
      enabled: false,
      lookupCode: `UNIT_TEST_${new Date().getTime()}`,
      startDateActive: new Date().toISOString(),
    }
    const res = await app.inject({
      method: 'POST',
      url: `/v1/api/lookups/${testLookupType}`,
      headers: {
        'platform-agent': testAdminUser.agent,
        Authorization: `Bearer ${accessToken}`,
      },
      body: payload,
    })
    expect(res.statusCode).toBe(200)
    const body = res.json() as CrudReponseType
    expect(body).toHaveProperty('message')
    expect(body).toHaveProperty('id')
    expect(body.message).toBe(RequestStatusEnum.CREATED)

    const patchPayload = { enabled: false }
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/v1/api/lookups/${testLookupType}/${body.id}`,
      headers: {
        'platform-agent': testAdminUser.agent,
        Authorization: `Bearer ${accessToken}`,
      },
      body: patchPayload,
    })
    expect(patchRes.statusCode).toBe(200)
    const patchResult = patchRes.json()
    expect(patchResult).toHaveProperty('message')
  })

  test('POST cant create lookup value duplicates', async () => {
    const payload = {
      enabled: false,
      lookupCode: `UNIT_TEST_${new Date().getTime()}`,
      startDateActive: new Date().toISOString(),
    }
    const res = await app.inject({
      method: 'POST',
      url: `/v1/api/lookups/${testLookupType}`,
      headers: {
        'platform-agent': testAdminUser.agent,
        Authorization: `Bearer ${accessToken}`,
      },
      body: payload,
    })
    expect(res.statusCode).toBe(200)
    const body = res.json() as CrudReponseType
    expect(body).toHaveProperty('message')
    expect(body).toHaveProperty('id')
    expect(body.message).toBe(RequestStatusEnum.CREATED)

    const resSecond = await app.inject({
      method: 'POST',
      url: `/v1/api/lookups/${testLookupType}`,
      headers: {
        'platform-agent': testAdminUser.agent,
        Authorization: `Bearer ${accessToken}`,
      },
      body: payload,
    })

    expect(resSecond.statusCode).toBe(400)
  })

  test('POST error on missing body', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/v1/api/lookups/${testLookupType}`,
      headers: {
        'platform-agent': testAdminUser.agent,
        Authorization: `Bearer ${accessToken}`,
      },
    })
    expect(res.statusCode).toBe(400)
  })

  test('PATCH  error on missing body', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: '/v1/api/lookups/sampleType/1',
      headers: {
        'platform-agent': testAdminUser.agent,
        Authorization: `Bearer ${accessToken}`,
      },
    })
    expect(res.statusCode).toBe(400)
  })
})
