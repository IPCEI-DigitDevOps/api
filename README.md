# Digital Twins API

Backend API of the DigiTDevOps platform for creating and operating digital twins. It handles:

- user registration with admin approval, login and password reset
- organizations and user invitations
- user administration and an admin activity log
- email notifications and templates
- lookups and translations
- real-time updates over Socket.IO

Built with [Fastify](https://fastify.dev), TypeScript, PostgreSQL (TypeORM), Redis and [Keycloak](https://www.keycloak.org).

## Run locally

You need [Node.js](https://nodejs.org) 22, [Yarn](https://classic.yarnpkg.com) 1.22 and [Docker](https://www.docker.com). Ports 3000, 5432, 6379 and 8080 must be free.

### 1. Set the local values

Set these in `.env.development.locally`:

```ini
KEYCLOAK_CLIENT_SECRET=**********
KEYCLOAK_NOTIFICATION_CLIENT_SECRET=**********
KEYCLOAK_SESSION_SECRET=any-random-text-of-at-least-32-characters
KEYCLOAK_CREATED_ENABLED_USERS=true
```

The ten asterisks are not a placeholder: they are the actual client secret in the imported development realm (`realm-export.json`). Use them for local development only.

`KEYCLOAK_CREATED_ENABLED_USERS=true` lets new users log in right away. With `false`, an admin has to enable them first.

**Do not commit real secrets.** The `.env.*` files are tracked by git.

### 2. Start PostgreSQL, Redis and Keycloak

```sh
yarn run docker
```

This runs Docker Compose with `dt-local.yml` and keeps running in this terminal. The first start takes about a minute, while Keycloak imports the realm.

### 3. Start the API

In a second terminal:

```sh
yarn install
yarn run dev
```

Database migrations run automatically, and the API restarts when the code changes.

### 4. Check that it works

- API status: <http://localhost:3000/v1/api/status>
- API documentation (Swagger): <http://localhost:3000/docs>
- Keycloak admin console: <http://localhost:8080> (login is in `Keycloak.env`)

## Run everything in Docker

To run the API in Docker too, set the same four values in `.env.development.docker`, then use this instead of steps 2 and 3:

```sh
docker compose up --build
```

## Configuration

`NODE_ENV` selects the settings file. The `yarn` scripts set it for you.

| `NODE_ENV`            | File                       | Used by           |
| --------------------- | -------------------------- | ----------------- |
| `development_locally` | `.env.development.locally` | `yarn run dev`    |
| `development_docker`  | `.env.development.docker`  | `docker compose`  |
| `test`                | `.env.test`                | `yarn test`       |
| `production`          | `.env.production`          | deployed servers  |

These are optional for local development:

| Variable                   | Without it                                     |
| -------------------------- | ---------------------------------------------- |
| `EMAIL_API_KEY` (Brevo)    | Emails are not sent and an error is logged     |
| `HCAPTCHA_SECRET`          | The captcha check is skipped                   |
| `GOOGLE_TRANSLATE_API_KEY` | The Google Translate endpoint returns an error |

## Tests

The tests need PostgreSQL, Redis and Keycloak running (step 2), and the same four values in `.env.test`. They create test users in your local Keycloak and database.

Stop `yarn run dev` before running the tests. Both use the same build folder, and running them together can cause timeouts.

```sh
yarn test
```

Shared test data is in `src/__test__/utils/testData.ts`.

## Logging

Logs are written as single-line JSON. Passwords, tokens, secrets and personal data are hidden before a line is written. The list of hidden fields is in `src/configs/logRedaction.ts`.

With `yarn run dev` and Docker, logs are formatted for reading, and `console.*` output is not filtered.

## Project structure

```text
src/
├── configs/       # Logger settings and log redaction
├── entities/      # TypeORM entities
├── locales/       # Translations
├── manual/        # Plugins that are loaded manually (Swagger)
├── migrations/    # Database migrations
├── plugins/       # Fastify plugins, loaded automatically
├── routes/        # API routes (folder names become URL paths)
├── services/      # Business logic
├── sharedShema/   # Shared validation schemas
├── templates/     # Email templates
└── __test__/      # Tests
```

## More documentation

- [Authentication](docs/authentication.md)
- [Error handling](docs/errorHandling.md)
- [User onboarding](docs/userOnboarding.md)

## License

[Apache License 2.0](LICENSE). See [NOTICE](NOTICE) for copyright and funding information.
