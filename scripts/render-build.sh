#!/usr/bin/env bash
# Render build for drawlet-server. The dashboard build command is just `bash scripts/render-build.sh`,
# so build changes live here in git instead of in Render settings.
set -euo pipefail
pnpm() { npx -y pnpm@12.29.0 "$@"; }  # the Node image's global pnpm is read-only
pnpm install --prod=false
# Render's build cache restores node_modules, which skips postinstall, so generate explicitly
pnpm --filter=@repo/db exec prisma generate
pnpm --filter=@drawlet/server build

# Last, so a failed build never touches the database, and a failed migration fails the deploy and
# leaves the running version up. The old code runs until the new one starts, so migrations must
# keep working with it. Neon's pooled host can't run migrations, its direct host is the same name
# without "-pooler". Retried because a sleeping database can miss the first connection.
migrate() { DATABASE_URL="${DATABASE_URL/-pooler./.}" pnpm --filter=@repo/db exec prisma migrate deploy; }
migrate || { sleep 5; migrate; } || { sleep 10; migrate; }
