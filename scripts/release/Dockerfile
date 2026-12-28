ARG NODE_VERSION=26-alpine
ARG NODE_DIGEST=sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33
FROM node:${NODE_VERSION}@${NODE_DIGEST}

RUN npm install --global pnpm@12.18.0 yarn@1.22.22

WORKDIR /app

ARG ES_CHECK_VERSION
RUN npm install --global "es-check@${ES_CHECK_VERSION}"

COPY scripts/release /app/release
COPY scripts/release/fixtures /app/fixtures

ENTRYPOINT ["node", "/app/release/release-test-container.mjs"]
CMD ["cli"]
