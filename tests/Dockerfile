# API tests: run against an already deployed app, from a throwaway container.
# Node 20 only (built-in test runner and fetch), so there is nothing to install.
#
#   docker build -t api-tests tests
#   docker run --rm -e BASE_URL=http://192.168.1.82 api-tests
#
# The pipeline does exactly this after every deploy (decision D-29).
FROM node:20-alpine
WORKDIR /tests
COPY . .
CMD ["sh", "-c", "node --test api/*.test.js"]
