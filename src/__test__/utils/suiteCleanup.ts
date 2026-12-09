import { FastifyInstance } from 'fastify'
import { DataSource, In } from 'typeorm'
import { Users } from '../../entities/public/users.entity'
import { FndLookups } from '../../entities/fnd/lookups.entity'
import { FndLookupTl } from '../../entities/fnd/lookup.tl.entity'
import { FndLookupValues } from '../../entities/fnd/lookup.values.entity'
import { FndLookupValuesTl } from '../../entities/fnd/lookup.values.tl.entity'
import { EntityEnum } from '../../types/EntityEnum'
import { cleanupUsers } from './cleanupUsers'
import { testAdminUser, testUser } from './testData'

type CleanupTask = () => Promise<void>

interface SuiteCleanupOptions {
  agentCode?: string
  /**
   * Array the suite already uses to collect usernames. Pass it to share it with the cleanup.
   */
  usernames?: string[]
  /**
   * Also remove activity log rows and OTP codes that the suite produced for the shared
   * test users (auto-test, auto-test-admin). Only turn this on in suites that act on
   * those users directly, such as the password reset flow.
   */
  sharedUserActivity?: boolean
}

export interface SuiteCleanup {
  /** Users created by the suite. They are removed from Keycloak and the database. */
  usernames: string[]
  /** Lookup types created by the suite. They are removed with their values and translations. */
  lookupTypes: string[]
  /** Registers a task to run during cleanup, e.g. to restore a value the suite changed. Tasks run last-in, first-out. */
  onCleanup(task: CleanupTask): void
  /** Removes everything the suite inserted. Call it in afterAll, before app.close(). */
  run(): Promise<void>
}

/**
 * Tracks the data a test suite inserts and removes it after the suite.
 * Create it in beforeAll, before the suite logs in or inserts anything.
 *
 * Shared test users (created by the pretest script) are kept, but the sessions every
 * login creates for them are removed.
 */
export async function createSuiteCleanup(
  app: FastifyInstance,
  options: SuiteCleanupOptions = {},
): Promise<SuiteCleanup> {
  const agentCode = options.agentCode ?? testUser.agent
  const ds: DataSource = app.orm['typeorm']
  const tasks: CleanupTask[] = []
  const usernames = options.usernames ?? []
  const lookupTypes: string[] = []

  // Database time, as text with a time zone, so the comparison does not depend on the
  // time zone of the Node process or of the column type
  const [{ startedAt }] = await ds.query(`SELECT now()::text AS "startedAt"`)

  const agent = app.agentList.find(p => p.agentCode === agentCode)
  const sharedUsers = await ds.getRepository(Users).find({
    where: {
      userName: In([testUser.userName, testAdminUser.userName]),
      agentId: agent?.agentId,
    },
  })
  const sharedUserIds = sharedUsers.map(user => user.userId)

  const runStep = async (name: string, step: () => Promise<void>) => {
    try {
      await step()
    } catch (error) {
      console.warn(`Suite cleanup step "${name}" failed:`, error)
    }
  }

  return {
    usernames,
    lookupTypes,
    onCleanup(task: CleanupTask) {
      tasks.push(task)
    },
    async run() {
      for (const task of [...tasks].reverse()) {
        await runStep('custom task', task)
      }
      tasks.length = 0

      await runStep('users', () => cleanupUsers(app, agentCode, usernames))

      await runStep('lookups', () => deleteLookups(ds, lookupTypes))

      if (sharedUserIds.length === 0) return

      // Every login creates a session row. Sessions are only written and deleted by the
      // app, so removing the ones created since the suite started is safe.
      await runStep('shared user sessions', () =>
        ds.query(
          `DELETE FROM public.sessions WHERE user_id = ANY($1) AND created_date >= $2::timestamptz`,
          [sharedUserIds, startedAt],
        ),
      )

      if (options.sharedUserActivity) {
        await runStep('shared user activity log', () =>
          ds.query(
            `DELETE FROM public.admin_activity_log
             WHERE entity_type = $3 AND entity_id = ANY($1) AND created_by = ANY($1)
               AND created_date >= $2::timestamptz`,
            [sharedUserIds, startedAt, EntityEnum.USERS],
          ),
        )
        await runStep('shared user OTP codes', () =>
          ds.query(
            `DELETE FROM public.user_otp_codes WHERE user_id = ANY($1) AND created_date >= $2::timestamptz`,
            [sharedUserIds, startedAt],
          ),
        )
      }
    },
  }
}

/** Unique, upper-case lookup type that fits the 30-character column. */
export function getUniqueLookupType(prefix = 'UT') {
  const random = Math.random().toString(36).slice(2, 12).toUpperCase()
  return `${prefix}_${Date.now().toString(36).toUpperCase()}_${random}`.slice(0, 30)
}

async function deleteLookups(ds: DataSource, lookupTypes: string[]) {
  const types = [...new Set(lookupTypes.map(type => type.toUpperCase()))]
  lookupTypes.length = 0
  if (types.length === 0) return

  await ds.transaction(async manager => {
    const values = await manager.getRepository(FndLookupValues).find({
      where: { lookupType: In(types) },
    })
    const valueIds = values.map(value => value.lookupValueId)
    if (valueIds.length > 0) {
      await manager.getRepository(FndLookupValuesTl).delete({ lookupValueId: In(valueIds) })
      await manager.getRepository(FndLookupValues).delete({ lookupValueId: In(valueIds) })
    }

    const lookups = await manager.getRepository(FndLookups).find({
      where: { lookupType: In(types) },
    })
    const lookupIds = lookups.map(lookup => lookup.lookupId)
    if (lookupIds.length > 0) {
      await manager.getRepository(FndLookupTl).delete({ lookupId: In(lookupIds) })
      await manager.getRepository(FndLookups).delete({ lookupId: In(lookupIds) })
    }
  })
}
