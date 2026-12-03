# Three stages (decision: tests run inside Docker, on the same Node version as production):
#   deps    - install exact dependency versions from package-lock.json
#   test    - an image that runs the unit tests when started:
#               docker build --target test -t inventory-tests .  &&  docker run --rm inventory-tests
#             (the pipeline does exactly this, so the full test output appears in Jenkins)
#   runtime - the final image: app code + dependencies only, no tests
# A normal "docker build ." builds only what "runtime" needs, so it skips the test stage.

FROM node:20-alpine AS deps
WORKDIR /app
# Copied first, so this layer is reused from cache when only code changes
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM deps AS test
COPY . .
CMD ["npm", "test"]

FROM node:20-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package.json *.js ./
USER node
EXPOSE 3000
CMD ["node", "server.js"]
