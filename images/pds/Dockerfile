# Test-only staged-incoming PDS: the recorded AiaB image (tests/atmosphere/
# pds-release.json) with four compiled files of @atproto/pds replaced by the
# reviewed 0.6.0 port of atproto #5831 (entryway-stage-incoming.patch). The
# atproto tag is fetched at a pinned commit, the patch applied and checked
# against the reviewed tree, and the two patched sources transpiled by
# transpile.mjs after it has reproduced the image's own bytes for the unpatched
# sources. Nothing else in the image changes. See tests/atmosphere/PROVENANCE.md.
# tests/atmosphere/install.py renders the build arguments from pds-release.json
# and stage.json; build it only through that renderer.
ARG BASE_IMAGE

FROM ${BASE_IMAGE} AS build
ARG ATPROTO_REVISION
ARG ATPROTO_PDS_VERSION
ARG PORT_TREE
ARG PATCH_SHA256
RUN apk add --no-cache git
WORKDIR /src
RUN git init -q . \
 && git fetch -q --depth 1 https://github.com/bluesky-social/atproto.git "$ATPROTO_REVISION" \
 && git checkout -q FETCH_HEAD \
 && test "$(git rev-parse HEAD)" = "$ATPROTO_REVISION"
COPY entryway-stage-incoming.patch stage.json /tool/
# The arguments and stage.json must describe the same patch, and the patch must
# be exactly the reviewed port: same tree, and only the two runtime sources
# under packages/pds/src.
RUN echo "$PATCH_SHA256  /tool/entryway-stage-incoming.patch" | sha256sum -c - \
 && test "$(node -p 'require("/tool/stage.json").patch.sha256')" = "$PATCH_SHA256" \
 && test "$(node -p 'require("/tool/stage.json").atprotoRevision')" = "$ATPROTO_REVISION" \
 && test "$(node -p 'require("/tool/stage.json").atprotoPdsVersion')" = "$ATPROTO_PDS_VERSION" \
 && test "$(node -p 'require("/tool/stage.json").port.tree')" = "$PORT_TREE" \
 && git apply --check /tool/entryway-stage-incoming.patch \
 && git apply --index /tool/entryway-stage-incoming.patch \
 && test "$(git write-tree)" = "$PORT_TREE" \
 && git diff --cached --name-only | sort > /tmp/changed \
 && node -p 'require("/tool/stage.json").patch.files.sort().join("\n")' > /tmp/changed-expected \
 && cmp /tmp/changed /tmp/changed-expected \
 && git diff --cached --name-only -- packages/pds/src | sed 's|^packages/pds/||' > /tmp/sources \
 && node -p 'require("/tool/stage.json").sources.sort().join("\n")' > /tmp/sources-expected \
 && cmp /tmp/sources /tmp/sources-expected
# The unpatched sources, for the reproduction self-check below.
RUN mkdir /unpatched && for source in $(node -p 'require("/tool/stage.json").sources.join(" ")'); do \
      mkdir -p "/unpatched/$(dirname "$source")" \
   && git show "HEAD:packages/pds/$source" > "/unpatched/$source"; done
COPY package.json package-lock.json transpile.mjs /tool/
# The tag's tsconfig extends @tsconfig/node22, resolved from /src/node_modules.
RUN cd /tool && npm ci --ignore-scripts --include=dev && ln -s /tool/node_modules /src/node_modules
ENV PDS_PACKAGE=/app/node_modules/.pnpm/@atproto+pds@${ATPROTO_PDS_VERSION}/node_modules/@atproto/pds
RUN test "$(readlink -f /app/node_modules/@atproto/pds)" = "$PDS_PACKAGE" \
 && for path in $(node -p 'require("/tool/stage.json").overlay.map((entry) => entry.path).join(" ")'); do test -f "$PDS_PACKAGE/$path"; done
# Self-check, then the patched files. Either failure stops the build.
RUN node /tool/transpile.mjs reproduce /tool/stage.json /src/packages/pds /unpatched "$PDS_PACKAGE/dist" \
 && node /tool/transpile.mjs build /tool/stage.json /src/packages/pds /src/packages/pds /out
# Link check on a throwaway copy of the image's own package.
RUN cp -r /out/dist/. "$PDS_PACKAGE/dist/" && cd /app && node --input-type=module -e "import '@atproto/pds'"

FROM ${BASE_IMAGE}
ARG BASE_IMAGE
ARG ATPROTO_REVISION
ARG ATPROTO_PDS_VERSION
ARG PORT_TREE
ARG PATCH_SHA256
LABEL io.entryway.pds-stage.base-image="${BASE_IMAGE}" \
      io.entryway.pds-stage.atproto-revision="${ATPROTO_REVISION}" \
      io.entryway.pds-stage.port-tree="${PORT_TREE}" \
      io.entryway.pds-stage.patch-sha256="${PATCH_SHA256}"
COPY --from=build /out/dist/ /app/node_modules/.pnpm/@atproto+pds@${ATPROTO_PDS_VERSION}/node_modules/@atproto/pds/dist/
