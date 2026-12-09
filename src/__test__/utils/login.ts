import { FastifyInstance } from 'fastify'
import { LoginPayloadType, LoginReponseType } from '../../routes/v1/api/auth/schema'
import { loginPayload } from './testData'

/** Logs in as any user and returns the login response (token, active organization, user). */
export async function loginAs(
  app: FastifyInstance,
  userName: string,
  password: string,
): Promise<LoginReponseType> {
  const res = await app.inject({
    ...loginPayload,
    body: {
      ...(loginPayload.body as LoginPayloadType),
      userName,
      password,
    },
  })

  return res.json() as LoginReponseType
}
