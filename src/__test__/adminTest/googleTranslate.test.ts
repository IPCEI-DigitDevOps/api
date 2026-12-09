import { FastifyInstance } from 'fastify'
import { getGlobalApp } from '../setup/globalSetup'
import { loginAdminPayload, loginPayload, testUser } from '../utils/testData'
import { LoginReponseType } from '../../routes/v1/api/auth/schema'
import { GoogleTranslateSchema } from '../../routes/v1/api/translations/schema'
import { createSuiteCleanup, SuiteCleanup } from '../utils/suiteCleanup'

const GOOGLE_TRANSLATE_URL = 'https://translation.googleapis.com/'

describe('Google translate tests', () => {
  let app: FastifyInstance
  let cleanup: SuiteCleanup
  let adminToken: string
  let userToken: string
  let fetchSpy: jest.SpyInstance
  const agentCode = testUser.agent
  const realFetch = global.fetch

  const payload: GoogleTranslateSchema = {
    q: 'Hello',
    source: 'en',
    target: 'lv',
    format: 'text',
  }

  // Replaces only calls to Google: other fetch calls (e.g. Keycloak) keep working
  const mockGoogle = (googleResponse: () => Promise<Response>) => {
    fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).startsWith(GOOGLE_TRANSLATE_URL)) return googleResponse()
      return realFetch(input, init)
    })
  }

  beforeAll(async () => {
    app = await getGlobalApp()
    cleanup = await createSuiteCleanup(app)

    adminToken = ((await app.inject(loginAdminPayload)).json() as LoginReponseType)?.token?.access_token
    userToken = ((await app.inject(loginPayload)).json() as LoginReponseType)?.token?.access_token
  })

  afterEach(() => {
    fetchSpy?.mockRestore()
  })

  afterAll(async () => {
    await cleanup.run()
    await app.close()
  })

  test('POST /v1/api/translations/google-translate returns the Google response', async () => {
    const googleBody = { data: { translations: [{ translatedText: 'Sveiki' }] } }
    mockGoogle(async () => new Response(JSON.stringify(googleBody), { status: 200 }))

    const res = await app.inject({
      method: 'POST',
      url: '/v1/api/translations/google-translate',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${adminToken}` },
      body: payload,
    })

    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual(googleBody)

    const googleCall = fetchSpy.mock.calls.find(([input]) => String(input).startsWith(GOOGLE_TRANSLATE_URL))
    expect(googleCall).toBeDefined()
    expect(JSON.parse(String(googleCall[1]?.body))).toEqual(payload)
  })

  test('returns 400 when Google answers with an error', async () => {
    mockGoogle(async () => new Response('{"error":"quota"}', { status: 403 }))

    const res = await app.inject({
      method: 'POST',
      url: '/v1/api/translations/google-translate',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${adminToken}` },
      body: payload,
    })

    expect(res.statusCode).toBe(400)
  })

  test('returns 400 when Google cannot be reached', async () => {
    mockGoogle(async () => {
      throw new Error('network down')
    })

    const res = await app.inject({
      method: 'POST',
      url: '/v1/api/translations/google-translate',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${adminToken}` },
      body: payload,
    })

    expect(res.statusCode).toBe(400)
  })

  test('rejects an invalid body', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/api/translations/google-translate',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${adminToken}` },
      body: { ...payload, format: 'xml' },
    })

    expect(res.statusCode).toBe(400)
  })

  test('portal user cannot use google translate', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/api/translations/google-translate',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${userToken}` },
      body: payload,
    })

    expect(res.statusCode).toBe(403)
  })
})
