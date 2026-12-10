# syntax=docker/dockerfile:1

# Pinned by digest so every build starts from the same image; Dependabot proposes updates
FROM node:26-trixie-slim@sha256:e6bedef217677b276c591795e169840edd9096dbf13f29df8ef8d1856b8820bc

# The server has no npm dependencies and the site has no build step: the engine (demo/engine) and
# the packed game data (demo/data) are committed build products, see README "Demo player".
WORKDIR /app
ENV NODE_ENV=production \
	PORT=5036 \
	DATA_DIR=/data \
	ADDRESS_HEADER=x-forwarded-for
COPY package.json index.html demo.html port.html favicon.png ./
COPY src ./src
COPY assets ./assets
COPY demo ./demo
COPY server ./server
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 5036
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
	CMD node -e "fetch('http://localhost:' + process.env.PORT + '/healthz').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "server/index.mjs"]
