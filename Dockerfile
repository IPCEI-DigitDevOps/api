FROM node:22.19-alpine

WORKDIR /app/projects/DigitalTwinsBackend

RUN npm install --global --force yarn

RUN corepack enable

RUN yarn set version 1.22.22

RUN yarn global add nodemon

# Install packages first, so they are cached until the lockfile changes
COPY package.json yarn.lock ./
RUN yarn install --frozen-lockfile

COPY . .

EXPOSE 3000