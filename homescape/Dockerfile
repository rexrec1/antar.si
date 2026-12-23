# Stage 1: the files of the web app (get-files.sh): the ready-made package of this version when there is one, else a build
# from the repository. HOMESCAPE_REF: a branch or tag to build from; empty means the package, or the default branch.
# Home Assistant offers an update when the version in config.yaml is raised (CONTRIBUTING.md > Releases).
FROM ghcr.io/home-assistant/base:3.24 AS web
ARG HOMESCAPE_REPO=https://github.com/rexrec1/antar.si
ARG HOMESCAPE_PACKAGES=https://rexrec1.github.io/antar.si/app
ARG HOMESCAPE_REF=
COPY . /files
RUN sh /files/get-files.sh /files /out

# Stage 2: a small nginx that serves the files to Home Assistant's ingress
FROM ghcr.io/home-assistant/base:3.24
RUN apk add --no-cache nginx && mkdir -p /run/nginx
COPY nginx.conf /etc/nginx/http.d/default.conf
COPY --from=web /out/ /var/www/homescape/
CMD ["nginx", "-g", "daemon off;"]
