# <img src="apps/web/public/logo.svg" width="36" height="36" align="top" alt=""> Drawlet

A shared whiteboard with an assistant that draws. Make a room, send the code to a friend, and sketch together in real time. Ask the assistant for a system diagram and it proposes one on the board for you to accept or dismiss.

**Live:** https://drawlet.vercel.app (the server sleeps when idle, so the first request can take up to a minute)

## Features

**Board**

- Live drawing in rooms, with a list of who is online and optional room passwords
- Rectangles, diamonds, ellipses, arrows, lines, pencil, highlighter, text and eraser
- Images, video, sticky notes and emoji
- Select, move, resize, duplicate, lock and reorder shapes; set stroke, fill, width and font size
- Zoom, pan, undo and redo, with keyboard shortcuts for every tool
- Export the board or just the selection as PNG
- Light and dark themes, and touch support

Every change is saved, so a reload gets the same board back. Undo history lives in the open tab and starts fresh after a reload.

**Assistant**

- Draws a diagram from a sentence, reviews the board, or suggests an edit
- Drawings and edits appear as a preview; nothing changes until you accept, and one undo takes it all back
- If someone changed a shape while the assistant was thinking, that part of the edit is skipped
- Runs on your own OpenAI key. Add it from the key icon on your rooms page, where you can also pick a model per task and see your usage

**Accounts**

- Continue with Google, or sign up by email: the account is created once you open the link and choose a password
- A Google login with an email that already has an account opens that account. To add a password to a Google account, use "Forgot password?"
- Change password, or reset it by email; either one signs out every other session
- Five wrong passwords within 15 minutes lock sign-in for that email until the oldest one ages out

## Stack

| Part | Tech |
| --- | --- |
| Web | Next.js 16, React 19, Tailwind CSS 4 |
| Server | Node.js 24, Express 5, `ws` |
| Database | PostgreSQL with Prisma 7 |
| AI | OpenAI with structured outputs, validated by Zod |
| Uploads | Cloudinary signed uploads |
| Email | Brevo or SMTP |
| Scaling | Redis pub/sub between server instances (optional) |
| Repo | pnpm workspaces and Turborepo |

## Layout

```
apps/
  web/       Next.js app, UI only
  server/    REST API and the live canvas socket, one Node process
packages/
  ai/        prompts, schemas, model choice, OpenAI calls, key encryption
  common/    request validation schemas used by the server
  db/        Prisma schema, migrations and client
  eslint-config/  typescript-config/
```

## Architecture

![Drawlet architecture: browsers talk to one Node.js server over HTTP and WebSocket, the server uses PostgreSQL, OpenAI, Brevo and Google, and uploads go from the browser to Cloudinary](docs/architecture/architecture.svg)

The website runs on Vercel, the server on Render and PostgreSQL on Neon. The web app only renders. Reads and writes go through `apps/server`, which owns the database, auth, AI calls and the socket. The one exception is image and video files: the server signs the upload and the browser sends the file straight to Cloudinary. With `REDIS_URL` set, several server instances share rooms through Redis pub/sub.

### One stroke

![A board change is sent over the WebSocket, saved to PostgreSQL, and only then sent to everyone in the room](docs/architecture/live-stroke.svg)

A change is saved first and sent second. If saving fails twice, the sender is told and nobody else sees the shape. When two people change the same shape at once, the later change wins; different shapes never conflict.

### Boards as events

![A board is rebuilt from the newest snapshot plus the events after it](docs/architecture/event-log.svg)

### Assistant edits

![An assistant edit: the board becomes short text, the model returns a diff, each change is checked, shown as a preview, and applied only when accepted](docs/architecture/ai-edit.svg)

The `.excalidraw` files next to the images in [`docs/architecture`](docs/architecture) can be edited at excalidraw.com.

## How it works

- **Boards are event logs.** Each add, edit, erase or reorder is one row, saved before it is broadcast. Opening a room replays the rows. Once 500 or more have piled up, the client that loaded them saves a snapshot, and later loads start from there.
- **Room access is checked on the server.** Rooms have random ids in links and the API, so they can't be found by counting. Joining a room returns a signed pass, and both the REST routes and the socket check it for password-protected rooms.
- **Your OpenAI key is encrypted** with AES-256-GCM before it is stored, checked with OpenAI first, and never sent back to the browser. Only the last four characters are shown.
- **Assistant requests are routed first.** A small call decides between draw, review, edit and answer, then a second call does the work. Each account gets 6 model calls a minute by default (`AI_CALLS_PER_MINUTE`).
- **Models are picked cheapest first** for each task, moving to the next one if a model has been retired.

### Prompt injection in a shared room

Anyone in a room can write a message that ends up in someone else's assistant context. The prompts treat the board and the history as untrusted, but the real guard is that the assistant has no way to change the board. It returns a proposal, and only the person who asked can accept it.

`apps/server/injection-check.mjs` plants an instruction in the chat and checks that the board is untouched. With the server running, use a throwaway room without a password. The token file holds two login tokens, one per line, and the second user needs an OpenAI key saved:

```bash
cd apps/server
pnpm exec dotenv -e ../../.env -- pnpm exec tsx injection-check.mjs <tokenFile> <roomId>
```

## Running locally

You need Node 24, pnpm 12 and a PostgreSQL database.

```bash
git clone https://github.com/satyam45-dev/drawlet.git
cd drawlet
cp .env.example .env
pnpm install
pnpm db:migrate
pnpm dev
```

Web runs on http://localhost:3001 and the server on http://localhost:8080. `pnpm db:migrate` runs Prisma's development migrations, so point `DATABASE_URL` at a development database, never a live one.

What to fill in:

| Variable | Needed for |
| --- | --- |
| `DATABASE_URL`, `JWT_SECRET` | Everything |
| `AI_KEY_ENCRYPTION_KEY` | Saving an OpenAI key, and showing owners their room passwords. 32 random bytes in base64; the command is in `.env.example` |
| `CLOUDINARY_*` | Images and video |
| `BREVO_API_KEY` + `MAIL_FROM`, or `SMTP_*` | Sending email. Without either, sign-up and reset links are printed in the server log in development |
| `OPENAI_API_KEY` | Optional. Only checks at startup which models are available; it never pays for a user's request |
| `AI_MODEL_*` | Optional. Tried before the built-in models; remove them to use the built-in order |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional. Shows "Continue with Google". Use an OAuth client of type Web application with `http://localhost:8080/auth/google/callback` as a redirect URI, plus the same path on your deployed server |
| `REDIS_URL` | Optional. Lets several server instances share rooms |

Checks:

```bash
pnpm test          # unit tests for the web app, server and AI package
pnpm check-types
pnpm lint
```

CI runs these plus a full build on every pull request and on pushes to `main`.

## Deploying

- **Web on Vercel.** `vercel.json` builds `@drawlet/web`. Set `NEXT_PUBLIC_SERVER_URL` to the server's URL.
- **Server on Render.** The build command is `bash scripts/render-build.sh` (install, Prisma generate, build, migrate), so build changes ship in git. It starts `apps/server/dist/index.js`. Set the variables listed in `render.yaml`. `WEB_ORIGIN` is the web app's URL, so CORS allows it, and `APP_URL` is the base for links in emails; sign-up and reset emails are refused in production without it.
- **Migrations** run at the end of the server build. If one fails, the deploy fails and the running version stays up. The old version keeps serving until the new one starts, so a migration has to work with both.
- **Email** goes through Brevo's HTTPS API, since Render's free plan blocks SMTP ports. SMTP works elsewhere.
- **Monitoring.** `GET /health` is the health check, and `GET /metrics` returns open sockets, active rooms, message counts and the models in use.

The sign-in lock and the one-email-a-minute limit are kept in memory, so they are per instance even with Redis on.

## Measured limits

One server instance on a laptop, Neon as the database, Redis fan-out on:

```
60 sockets across 5 rooms, 15s
sent 295 | delivered 3540 | failed sockets 0
broadcast latency  p50 299ms  p95 1085ms  p99 1369ms
```

Latency follows the database write, not the fan-out: every board event is saved before it is broadcast, so nobody ever sees a shape that a reload would lose.

Reproduce with `node apps/server/loadtest.mjs <tokenFile> <roomIds> [sockets] [seconds]`, where the file holds a login token. It writes events to those rooms, so use throwaway ones.
