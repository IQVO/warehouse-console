# syntax=docker/dockerfile:1.7
#
# warehouse-console depends on @warehouse/ui-kit via `file:../warehouse-ui-kit`
# (a sibling checkout, not a registry package -- see package.json). Build with:
#   docker build --build-context uikit=../warehouse-ui-kit -t warehouse-console .
#
# Endpoints are NO LONGER baked in: src/config.ts resolves every service URL at
# runtime from window.__WAREHOUSE_CONFIG__.apiOrigin, which runtime-config.ts
# fetches from /config.json (mounted from a ConfigMap) before the app mounts.
# One image now serves any environment.
#
# Installs use `npm ci` against the committed package-lock.json -- hash-verified
# and reproducible, unlike an unpinned `npm install` -- following the pattern
# proven in sibling facility-layout (web/Dockerfile). The lockfile is generated
# cross-platform and carries linux entries for the platform-specific optional
# dependencies Vite 8 pulls in (@rolldown/binding-linux-*, lightningcss-*,
# @oxlint/binding-linux-*), so `npm ci` resolves the *-gnu bindings on the
# Debian/glibc base below; darwin entries let macOS hosts install from the
# same lockfile.
#
# 1. node:26-bookworm-slim, not node:26-alpine: Debian/glibc matches the
#    *-gnu bindings the lockfile resolves on the linux build platform.

# --- ui-kit build stage (sibling dependency) ---
FROM node:26-bookworm-slim@sha256:662933cf47f013bc8e4beb31a6116448427a82057ba7c42c97e4c5ba766504c2 AS uikit-build
WORKDIR /uikit
COPY --from=uikit . .
# The uikit named context is a sibling CHECKOUT and may carry its own
# node_modules holding only the host platform's bindings; strip it, then
# install from the checkout's committed package-lock.json via `npm ci`
# (not regenerated). warehouse-ui-kit is gaining its own .dockerignore,
# but this stays so the build does not depend on which revision happens
# to be checked out.
RUN --mount=type=cache,target=/root/.npm \
    rm -rf node_modules && npm ci && npm run build

# --- app build stage ---
FROM node:26-bookworm-slim@sha256:662933cf47f013bc8e4beb31a6116448427a82057ba7c42c97e4c5ba766504c2 AS build
WORKDIR /workspace/warehouse-ui-kit
COPY --from=uikit-build /uikit/package.json ./package.json
COPY --from=uikit-build /uikit/dist ./dist

WORKDIR /workspace/warehouse-console
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci
COPY . .
RUN npm run build

# --- runtime stage ---
FROM nginxinc/nginx-unprivileged:1.31-alpine@sha256:b5047b9b76845eac124358373c6852377c52e4b05834a47647e955dd91cb8f1e AS runtime
# apk upgrade picks up any CVE fixes published to the 3.21 branch since the
# base image was last rebuilt (openssl, libxml2, etc.), matching the fleet's
# Go-service runtime stages. Root is only needed for this one step.
USER root
# pcre2>=10.49-r0 is pinned explicitly (CVE-2026-103111, HIGH). Without a
# change to this line the build cache re-used an older `apk upgrade` layer
# that predates the fix, and the trivy-scan gate kept failing.
# tiff>=4.7.2-r0 is pinned the same way (CVE-2026-4775, HIGH): the latest
# nginx-unprivileged:1.31-alpine still ships 4.7.1-r0, and the pin also busts
# the cached `apk upgrade` layer.
# libexpat>=2.10.0-r0 is pinned explicitly (CVE-2026-77214, HIGH, plus the
# 2026-11-06 trivy-scan finding: CVE-2026-113351/115506/117610/118370, all
# HIGH, installed 2.9.0-r0, fixed in 2.10.0-r0). The raised floor busts
# cached upgrade layers and ensures the fixed package is installed.
# libx11>=1.8.14-r0 is pinned the same way (CVE-2026-88806, HIGH): trivy-scan
# found 1.8.13-r0 in the alpine 3.24.2 runtime layer; the pin also busts the
# cached `apk upgrade` layer so the fixed package is installed.
RUN apk upgrade --no-cache && apk add --no-cache 'libexpat>=2.10.0-r0' 'pcre2>=10.49-r0' 'tiff>=4.7.2-r0' 'libx11>=1.8.14-r0'
USER nginx
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build --chown=nginx:nginx /workspace/warehouse-console/dist /usr/share/nginx/html
EXPOSE 8080
