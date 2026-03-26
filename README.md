# know.imbila.ai

Site engine for the Imbila Know technical library — agent-friendly content platform for South African technology leaders.

**This repo is the rendering engine only.** Content lives in separate repos (see [Content architecture](#content-architecture) below).

## Architecture

- **Hugo** — Static site generator (layouts, templates, CSS, JS)
- **Cloudflare Pages** — Global CDN delivery
- **Cloudflare Workers** — Auth, content gating, API endpoints
- **Resend** — Transactional email for magic login codes

## Content architecture

Content is pulled from external repos at build time via `content.toml`:

```
know.imbila.ai (this repo)          ← Site engine: layouts, CSS, Worker
  └── content.toml                  ← Maps content repos → Hugo sections
  └── scripts/assemble-content.sh   ← Clones repos into /content/ at build

know-imbila-content                 ← Imbila's own content library
  ├── explainers/
  ├── manuals/
  ├── reports/
  ├── reference/
  └── toolkits/

any-other-repo                      ← Any GitHub repo can be mounted
  └── docs/                         ← Mapped to a section via content.toml
```

When content repos push to `main`, they trigger a site rebuild via GitHub `repository_dispatch`.

## Local development

```bash
# 1. Assemble content from configured repos
./scripts/assemble-content.sh

# 2. Run Hugo dev server
hugo server -D

# 3. (Optional) Run Worker locally
cd workers && npx wrangler dev
```

## Adding a content source

Edit `content.toml` to add a new content repo:

```toml
[[source]]
name    = "my-content-repo"
repo    = "https://github.com/user/repo.git"
branch  = "main"
path    = "/docs"                 # Subdirectory in source repo
target  = "/manuals/my-manual"    # Maps to /content/manuals/my-manual/
enabled = true
```

## Deployment

Push to `main` triggers: content assembly → Hugo build → Cloudflare Pages deploy. Workers deploy separately via GitHub Actions.

## Setup checklist

1. Create Cloudflare Pages project linked to this repo
2. Set custom domain: `know.imbila.ai`
3. Set Pages build command: `./scripts/assemble-content.sh && hugo --minify`
4. Set Pages output directory: `public`
5. Create KV namespaces: `wrangler kv:namespace create AUTH_CODES`, `SESSIONS`, `RATE_LIMITS`
6. Add KV namespace IDs to `workers/wrangler.toml`
7. Set Worker secrets: `wrangler secret put JWT_SECRET`, `wrangler secret put RESEND_API_KEY`
8. Configure Resend: verify `imbila.ai` domain, create API key
9. Add GitHub secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`
10. In content repos: add `SITE_REPO_TOKEN` secret (PAT with repo scope) for rebuild triggers

## Agent access

- **llms.txt**: `https://know.imbila.ai/llms.txt`
- **JSON API**: `https://know.imbila.ai/index.json`
- **Content API**: `https://know.imbila.ai/api/content/`
- **Search**: `https://know.imbila.ai/api/search?q=`
