# Stage 1: the web app. Uses the files in ./www when present (npm run build:app), else builds them from the repository.
# HOMESCAPE_REF empty: the repository's default branch at the moment of installing or updating; a release tag builds exactly
# that version. Home Assistant offers an update when the version in config.yaml is raised (CONTRIBUTING.md > Releases).
# The type check is left out here: it runs on GitHub, and would only make a Raspberry Pi wait and need more memory.
FROM node:22-alpine AS web
ARG HOMESCAPE_REPO=https://github.com/rexrec1/antar.si
ARG HOMESCAPE_REF=
COPY . /files
RUN if [ -f /files/www/index.html ]; then \
      cp -r /files/www /out; \
    else \
      apk add --no-cache git \
      && git clone --depth 1 ${HOMESCAPE_REF:+--branch "${HOMESCAPE_REF}"} "${HOMESCAPE_REPO}" /src \
      && cd /src \
      && npm ci --no-audit --no-fund \
      && npx vite build \
      && cp -r dist /out; \
    fi

# Stage 2: a small nginx that serves the files to Home Assistant's ingress
FROM ghcr.io/home-assistant/base:3.24
RUN apk add --no-cache nginx && mkdir -p /run/nginx
COPY nginx.conf /etc/nginx/http.d/default.conf
COPY --from=web /out/ /var/www/homescape/
CMD ["nginx", "-g", "daemon off;"]
