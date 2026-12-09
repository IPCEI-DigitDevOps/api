import { FastifyInstance } from 'fastify'
import buildFastifyApp from '../../app'
import { testAdminUser, testUser, TestUserType } from '../utils/testData'
import { isEmpty } from 'lodash'
import { RegisterPayloadType } from '../../routes/v1/api/register/registerSchema'
import { RoleGroupEnum } from '../../types/role'
import { Users } from '../../entities/public/users.entity'
import { ApprovalRequestStatusEnum } from '../../types/ApprovalRequestStatusEnum'

let globalApp: FastifyInstance | null = null

// Put here global mocks for all tests
async function builtTestApp({
  enableRateLimit,
}: { enableRateLimit?: boolean } = {}): Promise<FastifyInstance> {
  // Enable rate limit in tests if requested
  if (enableRateLimit) {
    process.env.ENABLE_RATE_LIMIT_IN_TESTS = 'true'
  }
  const app = await buildFastifyApp()

  // Mock hcaptchaService to always return true
  app.services.hcaptchaService.verifyHcaptcha = jest
    .fn()
    .mockResolvedValue(true)

  await app.ready()

  globalApp = app

  return app
}

// THIS IS USER by npm run pretest - creates test users before running any test
// is itun in pure node neviroment - no jest parts
export async function initializePretest() {
  const app = await buildFastifyApp()

  app.services.hcaptchaService.verifyHcaptcha = async () => true
  await app.ready()

  globalApp = app
  try {
    await setupTestUser(app, testUser, [RoleGroupEnum.user])
    await setupTestUser(app, testAdminUser, [
      RoleGroupEnum.admin,
      RoleGroupEnum.integrationGroup,
    ])
  } finally {
    await app.close()
    globalApp = null
  }
}

//helper function to create test user
async function setupTestUser(
  app: FastifyInstance,
  newTestUser: TestUserType,
  groups?: RoleGroupEnum[],
) {
  try {
    console.log(
      '🔑 Ensuring test user exists in Keycloak...',
      newTestUser.userName,
    )
    const keycloakAdminService = app.agentList.find(
      a => a.agentCode === newTestUser.agent,
    )?.keycloakAdminService

    if (!keycloakAdminService) {
      throw new Error(
        `Keycloak admin service not found for agent ${newTestUser.agent}`,
      )
    }
    // console.log('🔑 Ensuring test user exists in Keycloak...', newTestUser.userName);
    const user = await keycloakAdminService.findUser(newTestUser.userName)

    console.log(
      `👤 Test user ${newTestUser.userName} exists: ${!isEmpty(user)}`,
    )

    if (isEmpty(user)) {
      console.log(
        `👤 Creating test user in Keycloak: ${newTestUser.userName}...`,
      )

      await app.inject({
        method: 'POST',
        url: '/v1/api/register',
        headers: {
          'platform-agent': newTestUser.agent,
        },
        body: {
          userName: newTestUser.userName,
          password: newTestUser.password,
          repeatPassword: newTestUser.password,
          email: newTestUser.email,
          firstName: newTestUser.firstName,
          lastName: newTestUser.lastName,
          preferredLang: newTestUser.preferredLang,
          recaptchaToken: 'test-token',
          organizationName: `${newTestUser.firstName}ORG`,
          registrationNumber: newTestUser.firstName,
          country: 'lv',
          contactName: 'Test',
          contactLastName: 'Last',
          contactEmail: `${newTestUser.firstName}@dummy.test`,
        } as RegisterPayloadType,
      })

      if (!isEmpty(groups)) {
        console.log(`👤 Adding test user to groups in Keycloak...`, groups)
        const createdUser = await keycloakAdminService.findUser(
          newTestUser.userName,
        )

        if (!isEmpty(createdUser)) {
          console.log(`👤 Adding test user to groups ${groups} in Keycloak...`)
          for (const group of groups) {
            await keycloakAdminService.addUserToGroup(createdUser.id, group)
            console.log(`👤 Added test user to group ${group} in Keycloak...`)
          }
        } else {
          console.log(
            `⚠️  Could not find test user ${newTestUser.userName} to add to groups`,
          )
        }
      }

      const userRepo = app.orm['typeorm'].getRepository(Users)
      const dbUser = await userRepo.findOne({
        where: { userName: newTestUser.userName },
      })

      if (dbUser.approvalStatus !== ApprovalRequestStatusEnum.APPROVED) {
        dbUser.approvalStatus = ApprovalRequestStatusEnum.APPROVED
        await userRepo.save(dbUser)
      }
    }

    const keycloakUser =
      user ?? (await keycloakAdminService.findUser(newTestUser.userName))

    if (!keycloakUser?.id) {
      throw new Error(`Test user ${newTestUser.userName} not found in Keycloak`)
    }

    await keycloakAdminService.changeStatusUserById(keycloakUser.id, 'enable')
  } catch (e) {
    console.error(`⚠️  Could not set up test user: ${newTestUser.userName}`, e)
    throw e
  }
}

export async function teardownGlobalApp(): Promise<void> {
  if (globalApp) {
    // console.log('🧹 Closing global Fastify app...')
    await globalApp.close()
    globalApp = null
    // console.log('✅ Global Fastify app closed')
  }
}

// Add process exit handler to ensure cleanup
process.on('exit', () => {
  if (globalApp) {
    // console.log('🧹 Process exit - cleaning up Fastify app...')
  }
})

process.on('SIGINT', async () => {
  await teardownGlobalApp()
  process.exit(0)
})

process.on('SIGTERM', async () => {
  await teardownGlobalApp()
  process.exit(0)
})

export async function getGlobalApp({
  enableRateLimit,
}: { enableRateLimit?: boolean } = {}): Promise<FastifyInstance> {
  if (!globalApp) {
    return await builtTestApp({ enableRateLimit })
  }

  return globalApp
}
