#!/bin/sh
# Publishes the site: the exported pages, plus the contact form's function.
set -e
cd "$(dirname "$0")"
pnpm build
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
cp -R out/. "$stage"
cp -R api vercel.json "$stage"
rm -f "$stage/photos/SOURCES.md"
cd "$stage"
export VERCEL_ORG_ID=team_fkQpQQUziqqRFOmPRbjfUHkq VERCEL_PROJECT_ID=prj_iXo07ceXGLox2xYcwCVxJwPHjWzb
${VERCEL:-npx vercel} deploy --prod --yes
