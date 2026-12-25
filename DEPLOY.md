# Self-Hosting Guide

Run yopedia as a Docker container with a single command.

## Prerequisites

- [Docker](https://docs.docker.com/get-docker/) (v20+)
- [Docker Compose](https://docs.docker.com/compose/install/) (v2+)
- An API key for at least one LLM provider
- A free [Clerk](https://clerk.com) account with Twitter/X OAuth enabled (for authentication)

## Quick Start

1. **Clone the repository**

   ```sh
   git clone https://github.com/yologdev/yopedia.git
   cd yopedia
   ```

2. **Create a `.env` file** with your credentials

   ```sh
   cat > .env <<'EOF'
   # Clerk auth (required — sign up free at https://clerk.com)
   NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
   CLERK_SECRET_KEY=sk_test_...

   # LLM provider (at least one required)
   ANTHROPIC_API_KEY=sk-ant-...

   # Site owner handle (optional — enables "Mine | All" personal lens)
   # NEXT_PUBLIC_OWNER_HANDLE=your-x-handle
   EOF
   ```

3. **Start the app**

   ```sh
   docker compose up -d
   ```

4. **Open** [http://localhost:3000](http://localhost:3000)

That's it. Your wiki data persists in Docker volumes across restarts.

## Environment Variables

Configure your LLM provider by setting the relevant API key in `.env`:

| Variable | Provider | Example |
|---|---|---|
| `ANTHROPIC_API_KEY` | Anthropic Claude | `sk-ant-api03-...` |
| `OPENAI_API_KEY` | OpenAI | `sk-proj-...` |
| `GOOGLE_GENERATIVE_AI_API_KEY` | Google Gemini | `AIza...` |
| `DEEPSEEK_API_KEY` | DeepSeek | `sk-...` |
| `OLLAMA_BASE_URL` | Ollama (local) | `http://host.docker.internal:11434` |

You only need **one** provider. The app auto-detects which key is set.

### Authentication (Clerk)

All write operations (ingest, query, wiki create, agent register) require a
signed-in user. yopedia uses [Clerk](https://clerk.com) for authentication.
Without these variables the UI loads and read-only browsing works, but every
write returns 401 and no sign-in button appears.

1. Create a free account at [clerk.com](https://clerk.com)
2. Create an application in the Clerk dashboard
3. Under **User & Authentication → Social Connections**, enable **Twitter/X**
   OAuth (this is the SSO provider yopedia uses)
4. Copy the two keys from **API Keys** in the Clerk dashboard

| Variable | Required | Description |
|---|---|---|
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | **Yes** | Clerk publishable key (starts with `pk_test_` or `pk_live_`) |
| `CLERK_SECRET_KEY` | **Yes** | Clerk secret key (starts with `sk_test_` or `sk_live_`) |
| `NEXT_PUBLIC_OWNER_HANDLE` | No | Your X/Twitter handle — gates owner-only admin tools (Lint) and enables the "Mine \| All" personal lens. Unset → nobody is owner. |

### Additional Settings

| Variable | Description | Default |
|---|---|---|
| `LLM_MODEL` | Override the default model name | Provider default |
| `EMBEDDING_MODEL` | Override the embedding model name | Provider default |
| `VISION_MODEL` | Override the vision/image-description model | Provider default |
| `PORT` | Server port inside the container | `3000` |
| `YOUTUBE_TRANSCRIPT_API_KEY` | YouTube transcript API key (only needed when direct transcript fetch is blocked) | — |
| `X_BEARER_TOKEN` | X API v2 bearer token for ingesting full-body X Articles (plain tweets work without it) | — |
| `NEXT_PUBLIC_POSTHOG_KEY` | PostHog project key for page-view analytics | Built-in key |
| `NEXT_PUBLIC_POSTHOG_HOST` | PostHog host URL | `https://us.i.posthog.com` |

## Volume Mounts

The compose file defines two named volumes:

| Volume | Container Path | Purpose |
|---|---|---|
| `wiki-data` | `/app/wiki` | Generated wiki markdown pages |
| `raw-data` | `/app/raw` | Ingested source documents |

Your wiki data lives in these volumes and persists even if you remove the container.

### Using a local directory instead

To map wiki data to a directory on your host machine:

```yaml
# docker-compose.yml override
services:
  wiki:
    volumes:
      - ./my-wiki:/app/wiki
      - ./my-sources:/app/raw
```

## Using Ollama (Local LLMs)

If you run [Ollama](https://ollama.com) on your host machine, the container needs to reach it:

```sh
# .env
OLLAMA_BASE_URL=http://host.docker.internal:11434
```

On Linux, you may need to add `--add-host=host.docker.internal:host-gateway` or use the host network:

```yaml
services:
  wiki:
    extra_hosts:
      - "host.docker.internal:host-gateway"
```

## Updating

Pull the latest code and rebuild:

```sh
git pull
docker compose up -d --build
```

Your wiki data in the volumes is preserved.

## Building from Source (without Docker)

If you prefer running directly on your machine:

1. **Install Node.js 22+** and **pnpm**

   ```sh
   corepack enable
   ```

2. **Install dependencies**

   ```sh
   pnpm install
   ```

3. **Create `.env.local`** with your credentials (see [Authentication](#authentication-clerk) above)

   ```sh
   cat > .env.local <<'EOF'
   NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
   CLERK_SECRET_KEY=sk_test_...
   ANTHROPIC_API_KEY=sk-ant-...
   EOF
   ```

4. **Run in development mode**

   ```sh
   pnpm dev
   ```

   Or build and run in production mode:

   ```sh
   pnpm build
   pnpm start
   ```

## Troubleshooting

### Container exits immediately

Check the logs:

```sh
docker compose logs wiki
```

Most common cause: missing API key in `.env`.

### Port already in use

Change the host port mapping:

```yaml
ports:
  - "8080:3000"
```

### Permission errors on mounted directories

Ensure the host directories are writable, or use named volumes (the default).
