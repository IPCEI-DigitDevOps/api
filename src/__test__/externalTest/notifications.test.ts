import { FastifyInstance } from 'fastify'
import { getGlobalApp } from '../setup/globalSetup'
import { loginPayload, testUser } from '../utils/testData'
import { LoginReponseType } from '../../routes/v1/api/auth/schema'
import { RoleGroupEnum } from '../../types/role'
import { TemplateType } from '../../entities/public/templates.entity'
import { RequestStatusEnum } from '../../sharedShema/response'
import { createUsers } from '../utils/createUser'
import { loginAs } from '../utils/login'
import { getUniqueEmail } from '../utils/stringTestUtils'
import { createSuiteCleanup, SuiteCleanup } from '../utils/suiteCleanup'

describe('External notification tests', () => {
  let app: FastifyInstance
  let cleanup: SuiteCleanup
  let notificationAdminToken: string
  let userToken: string
  const agentCode = testUser.agent

  const previewPayload = {
    subjectPayload: 'Test subject',
    cssPayload: 'p { color: red; }',
    htmlPayload: '<p>Hello</p>',
  }

  beforeAll(async () => {
    app = await getGlobalApp()
    cleanup = await createSuiteCleanup(app)

    // Emails are never sent from tests
    app.templates.processTemplate = jest
      .fn()
      .mockResolvedValue({ subject: 'Test subject', body: '<html><p>Hello</p></html>' })
    app.templates.sendCustomNotification = jest.fn().mockResolvedValue(undefined)

    // Temporary user with the external notification role, so the shared test users stay unchanged
    const notificationAdmin = await createUsers(app, agentCode)
    cleanup.usernames.push(notificationAdmin.userName)

    const keycloakAdmin = app.agentList.find(p => p.agentCode === agentCode)?.keycloakAdminService
    const keycloakUser = await keycloakAdmin.findUser(notificationAdmin.userName)
    await keycloakAdmin.addUserToGroup(keycloakUser.id, RoleGroupEnum.externalNotificationAdminGroup)

    // Log in after the group change, so the token carries the role
    notificationAdminToken = (await loginAs(app, notificationAdmin.userName, notificationAdmin.password))?.token?.access_token
    userToken = ((await app.inject(loginPayload)).json() as LoginReponseType)?.token?.access_token
  })

  beforeEach(() => {
    (app.templates.processTemplate as jest.Mock).mockClear();
    (app.templates.sendCustomNotification as jest.Mock).mockReset().mockResolvedValue(undefined)
  })

  afterAll(async () => {
    await cleanup.run()
    await app.close()
  })

  test('POST /v1/api/external/notifications/preview returns the rendered template as HTML', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/api/external/notifications/preview',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${notificationAdminToken}` },
      body: previewPayload,
    })

    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toContain('text/html')
    expect(res.payload).toBe('<html><p>Hello</p></html>')
    expect(app.templates.processTemplate).toHaveBeenCalledWith(
      expect.objectContaining({
        templateIdentifier: 'custom_template',
        subject: previewPayload.subjectPayload,
        type: TemplateType.EMAIL,
        payload: expect.objectContaining({
          cssPayload: previewPayload.cssPayload,
          htmlPayload: previewPayload.htmlPayload,
        }),
      }),
    )
  })

  test('POST /v1/api/external/notifications sends the notification', async () => {
    const toEmail = getUniqueEmail('Notify-').toUpperCase()

    const res = await app.inject({
      method: 'POST',
      url: '/v1/api/external/notifications',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${notificationAdminToken}` },
      body: { ...previewPayload, toEmail, notificationType: TemplateType.EMAIL },
    })

    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ status: RequestStatusEnum.SUCCESS })
    expect(app.templates.sendCustomNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        notificationType: TemplateType.EMAIL,
        // The address is lower-cased before sending
        toEmail: toEmail.toLowerCase(),
        payload: previewPayload,
      }),
    )
  })

  test('returns 409 when sending fails with an error meant for the user', async () => {
    const error = new Error('Template not found') as Error & { showToUser: boolean }
    error.showToUser = true;
    (app.templates.sendCustomNotification as jest.Mock).mockRejectedValue(error)

    const res = await app.inject({
      method: 'POST',
      url: '/v1/api/external/notifications',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${notificationAdminToken}` },
      body: { ...previewPayload, toEmail: getUniqueEmail(), notificationType: TemplateType.EMAIL },
    })

    expect(res.statusCode).toBe(409)
  })

  test('returns 500 when sending fails unexpectedly', async () => {
    (app.templates.sendCustomNotification as jest.Mock).mockRejectedValue(new Error('SMTP down'))

    const res = await app.inject({
      method: 'POST',
      url: '/v1/api/external/notifications',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${notificationAdminToken}` },
      body: { ...previewPayload, toEmail: getUniqueEmail(), notificationType: TemplateType.EMAIL },
    })

    expect(res.statusCode).toBe(500)
  })

  test('rejects an invalid email or notification type', async () => {
    const invalidEmailRes = await app.inject({
      method: 'POST',
      url: '/v1/api/external/notifications',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${notificationAdminToken}` },
      body: { ...previewPayload, toEmail: 'not-an-email', notificationType: TemplateType.EMAIL },
    })
    expect(invalidEmailRes.statusCode).toBe(400)

    const invalidTypeRes = await app.inject({
      method: 'POST',
      url: '/v1/api/external/notifications',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${notificationAdminToken}` },
      body: { ...previewPayload, toEmail: getUniqueEmail(), notificationType: 'FAX' },
    })
    expect(invalidTypeRes.statusCode).toBe(400)

    expect(app.templates.sendCustomNotification).not.toHaveBeenCalled()
  })

  test('portal user cannot use external notifications', async () => {
    const previewRes = await app.inject({
      method: 'POST',
      url: '/v1/api/external/notifications/preview',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${userToken}` },
      body: previewPayload,
    })
    expect(previewRes.statusCode).toBe(403)

    const sendRes = await app.inject({
      method: 'POST',
      url: '/v1/api/external/notifications',
      headers: { 'platform-agent': agentCode, Authorization: `Bearer ${userToken}` },
      body: { ...previewPayload, toEmail: getUniqueEmail(), notificationType: TemplateType.EMAIL },
    })
    expect(sendRes.statusCode).toBe(403)
  })

  test('rejects a request without token', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/api/external/notifications/preview',
      headers: { 'platform-agent': agentCode },
      body: previewPayload,
    })

    expect(res.statusCode).toBe(401)
  })
})
