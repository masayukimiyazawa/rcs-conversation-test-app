#!/usr/bin/env bash
set -euo pipefail

# VCR may run the build with NODE_ENV=production, which makes npm skip
# devDependencies. Vite is a devDependency, so force a full install.
export NODE_ENV=development
export NPM_CONFIG_PRODUCTION=false
export NPM_CONFIG_OMIT=""

# Vite needs devDependencies to build the frontend.
npm ci --include=dev
npm run build

# Drop dev-only packages from the runtime image.
npm prune --omit=dev
