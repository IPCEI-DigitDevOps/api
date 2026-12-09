import { FastifyInstance } from 'fastify'
import { getGlobalApp } from '../setup/globalSetup'
import { testUser } from '../utils/testData'
import { RequestHeaderEnum } from '../../types/requestHeaderEnum'
import { termsEnumType } from '../../routes/v1/api/terms/schema'

describe('Terms tests', () => {
  let app: FastifyInstance
  const agentCode = testUser.agent

  // Read-only suite: it does not log in or insert anything, so it has nothing to clean up
  beforeAll(async () => {
    app = await getGlobalApp()
  })

  afterAll(async () => {
    await app.close()
  })

  const expectValidTerms = (body: any[]) => {
    expect(Array.isArray(body)).toBe(true)
    for (const term of body) {
      expect(term.termId).toEqual(expect.any(Number))
      expect(termsEnumType.options).toContain(term.type)
      expect(term.contentHtml).toEqual(expect.any(String))
      expect(term.startDateActive).toEqual(expect.any(String))
    }
    // Only the most recent active version of each type is returned
    const types = body.map(term => term.type)
    expect(new Set(types).size).toBe(types.length)
  }

  test('GET /v1/api/terms returns the active terms without login', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/v1/api/terms',
      headers: { 'platform-agent': agentCode },
    })

    expect(res.statusCode).toBe(200)
    expectValidTerms(res.json())
  })

  test('GET /v1/api/terms uses the language from the request header', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/v1/api/terms',
      headers: { 'platform-agent': agentCode, [RequestHeaderEnum.USER_LANGUAGE]: 'lv' },
    })

    expect(res.statusCode).toBe(200)
    expectValidTerms(res.json())
  })
})
