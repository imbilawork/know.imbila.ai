# know.imbila.ai

Agent-friendly technical content library — free manuals, reports, and explainers for South African technology leaders.

## Architecture

- **Hugo** — Static site generator
- **Cloudflare Pages** — Global CDN delivery
- **Cloudflare Workers** — Auth, content gating, API endpoints
- **Resend** — Transactional email for magic login codes

## Local development

```bash
# Run Hugo dev server
hugo server -D

# Deploy Worker locally
cd workers && npx wrangler dev
```

## Content authoring

```bash
# New explainer
hugo new explainers/my-topic.md

# New manual
hugo new manuals/my-manual.md
```

Content uses [front matter](archetypes/default.md) for metadata. Use the `{{</* gated tier="email" */>}}` shortcode to mark sections that require authentication.

## Deployment

Push to `main` triggers Cloudflare Pages build. Workers deploy via GitHub Actions.

## Setup checklist

1. Create Cloudflare Pages project linked to this repo
2. Set custom domain: `know.imbila.ai`
3. Create KV namespaces: `wrangler kv:namespace create AUTH_CODES`, `SESSIONS`, `RATE_LIMITS`
4. Add KV namespace IDs to `workers/wrangler.toml`
5. Set Worker secrets: `wrangler secret put JWT_SECRET`, `wrangler secret put RESEND_API_KEY`
6. Configure Resend: verify `imbila.ai` domain, create API key
7. Add GitHub secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`

## Agent access

- **llms.txt**: `https://know.imbila.ai/llms.txt`
- **JSON API**: `https://know.imbila.ai/index.json`
- **Content API**: `https://know.imbila.ai/api/content/`
- **Search**: `https://know.imbila.ai/api/search?q=`
