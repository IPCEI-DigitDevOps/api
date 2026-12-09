// Example: Defining and testing a dummy route in Jest

import { FastifyInstance } from 'fastify';
import buildFastifyApp from '../../app';
import { testUser } from '../utils/testData';
import { RequestHeaderEnum } from '../../types/requestHeaderEnum';
import { createUsers } from '../utils/createUser';
import { loginAs } from '../utils/login';
import { createSuiteCleanup, SuiteCleanup } from '../utils/suiteCleanup';

describe('Text translation laguage is taken from request header', () => {
    let app: FastifyInstance;
    let accessToken: string;
    let cleanup: SuiteCleanup;

    beforeAll(async () => {
        app = await buildFastifyApp();

        app.services.hcaptchaService.verifyHcaptcha = jest.fn().mockResolvedValue(true);

        // Add only the dummy route
        app.get('/dummy', {
            handler: async (request) => {
                return { lng: request.defaultLanguage || 'en' };
            }
        });

        await app.ready();
        cleanup = await createSuiteCleanup(app);

        // Own user: changing the language of the shared test user would race with me.test.ts
        const user = await createUsers(app, testUser.agent);
        cleanup.usernames.push(user.userName);

        const res = await loginAs(app, user.userName, user.password);
        accessToken = res?.token?.access_token;
    });

    afterAll(async () => {
        await cleanup.run();
        await app.close();
    })

    it('should respond with header language', async () => {

        const userLang = 'lv';
        const headerLang = 'en';
        const updateResponse = await app.inject({
            method: "PATCH",
            url: "/v1/api/me/language",
            headers: { authorization: `Bearer ${accessToken}` },
            body: { languageCode: userLang }
        });
        expect(updateResponse.statusCode).toBe(200);

        const response = await app.inject({
            method: 'GET',
            url: '/dummy',
            headers: { authorization: `Bearer ${accessToken}`, [RequestHeaderEnum.USER_LANGUAGE]: headerLang },

        });
        expect(response.json()).toEqual({ lng: headerLang });
    });
});
