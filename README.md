<div align="center">

# RagKno

**Ask naturally. Verify every answer.**

An open-source retrieval-augmented generation workspace for turning documents, websites, and Google Drive files into cited, streaming answers.

[![RagKno v1.0](https://img.shields.io/badge/RagKno-v1.0-111111)](https://github.com/Ragkno/Ragkno)
[![CI](https://github.com/Ragkno/Ragkno/actions/workflows/ci.yml/badge.svg)](https://github.com/Ragkno/Ragkno/actions/workflows/ci.yml)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](LICENSE.md)
[![Python 3.13](https://img.shields.io/badge/Python-3.13-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![React 18](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=111)](https://react.dev/)

[Documentation](#documentation) · [Quickstart](#quickstart) · [Deployment](docs/DEPLOYMENT.md) · [Contributing](CONTRIBUTING.md)

</div>

![RagKno landing page](docs/screenshots/landing-desktop.webp)

## What RagKno does

RagKno gives each user a private knowledge workspace. Add supported files, a public web page, or selected Google Drive documents; RagKno extracts and chunks the content, indexes it with user-scoped metadata, retrieves and reranks relevant evidence, and streams an answer with citations back to the conversation.

- **Multiple knowledge sources** — PDF, DOCX, TXT, public URLs, and Google Drive
- **Grounded conversations** — dense and keyword retrieval, semantic reranking, parent-context expansion, and inline citations
- **Streaming interface** — token streaming over server-sent events with visible retrieval progress
- **Private workspaces** — authenticated users, scoped threads, messages, sources, vectors, and Drive credentials
- **Conversation management** — persistent chat history, rename/delete controls, Markdown, and responsive UI
- **Evaluation** — a RAGAS-based evaluation command and sample dataset
- **Self-hosting** — Docker backend, Cloudflare Pages proxy, health endpoints, and environment templates

## Product preview

![RagKno documentation](docs/screenshots/docs.webp)

## How it works

```mermaid
flowchart LR
    A[Files, URLs, Drive] --> B[Extract and chunk]
    B --> C[Chroma vector index]
    Q[User question] --> D[Dense + BM25 retrieval]
    C --> D
    D --> E[Cross-encoder reranking]
    E --> F[AgentRouter or Google model]
    F --> G[Streaming answer + citations]
    P[(PostgreSQL)] --- Q
    P --- G
```

The React client talks to FastAPI through `/api`. In production, a Cloudflare Pages Function forwards that path to the backend, keeping sessions first-party while streaming the response. PostgreSQL stores accounts, threads, messages, source metadata, and encrypted Drive credentials. Chroma stores the vector index on a persistent volume.

## Stack

- **Frontend:** React 18, Vite, React Router, Motion, GSAP
- **API:** FastAPI, Uvicorn, Pydantic
- **Retrieval:** ChromaDB, sentence-transformers, BM25, CrossEncoder reranking
- **Generation:** AgentRouter by default; Google Generative AI is supported as an alternative
- **Persistence:** PostgreSQL in production, SQLite for local development, and Chroma on disk
- **Hosting target:** Cloudflare Pages + Pages Functions for the frontend; Docker Compose with Caddy on an Oracle Cloud Ampere A1 instance for the API

## Quickstart

### Requirements

- Python 3.13
- [uv](https://docs.astral.sh/uv/)
- Node.js 22 and npm
- An AgentRouter key or Google AI key

### 1. Clone and configure

```bash
git clone https://github.com/Ragkno/Ragkno.git
cd Ragkno
cp .env.example .env
```

For a minimal local run, set one model provider in `.env`:

```env
LLM_PROVIDER=agentrouter
AGENTROUTER_API_KEY=your_key
AGENTROUTER_MODEL=deepseek-v4-flash
FRONTEND_URL=http://localhost:5173
ENV=development
PORT=8000
```

When `DATABASE_URL` is omitted locally, RagKno uses an ignored SQLite database. Google OAuth variables are only required for Google sign-in and Drive sync.

### 2. Install dependencies

```bash
uv sync --dev
npm --prefix frontend ci
```

### 3. Run the application

In terminal one:

```bash
uv run uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload
```

In terminal two:

```bash
npm --prefix frontend run dev
```

Open [http://localhost:5173](http://localhost:5173). API documentation is available at [http://localhost:8000/docs](http://localhost:8000/docs).

## Environment variables

Start from [`.env.example`](.env.example). The production-critical settings are:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection used for users, sessions, chats, metadata, and OAuth tokens |
| `AGENTROUTER_API_KEY` | Primary model-provider credential |
| `LLM_PROVIDER` | `agentrouter` or `google` |
| `RAGKNO_SESSION_SECRET` | Random secret of at least 32 characters |
| `RAGKNO_ENCRYPTION_KEY` | Optional Fernet key that encrypts stored Drive tokens; derived from the session secret when unset. Changing the active key requires users to reconnect Drive |
| `FRONTEND_URL` | Canonical HTTPS frontend origin |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google login and Drive OAuth credentials |
| `GOOGLE_APP_REDIRECT_URI` | Google sign-in callback, normally `https://app.example.com/api/login/google/callback` |
| `GOOGLE_REDIRECT_URI` | Drive callback, normally `https://app.example.com/api/auth/callback` |
| `RAGKNO_DATA_DIR` | Durable runtime directory; `/data` in the Docker deployment |
| `CHROMA_PERSIST_DIR` | Optional explicit Chroma location |
| `VITE_MINILYTICS_SITE_ID` / `VITE_MINILYTICS_HOST` | Optional frontend **build** variables (set in Cloudflare Pages). When both are set, the site loads [Minilytics](https://github.com/surendrapandar/minilytics) analytics and records sign-up, sign-in, upload, and question events. `VITE_MINILYTICS_HOST` is the dashboard origin, for example `https://minilytics.example.com` |

Never commit `.env`, provider keys, OAuth credentials, database files, uploaded documents, or vector-store data. The repository ignore rules cover these artifacts; run the readiness checks below before every public release.

## Deployment

The supported deployment path is:

1. **Cloudflare Pages** builds `frontend/` and serves the application.
2. **Cloudflare Pages Functions** proxies `/api/*` to the backend so cookies and OAuth callbacks remain first-party.
3. **Docker Compose on one server** runs FastAPI on port `7860` with one worker, behind Caddy for HTTPS.
4. **A persistent Docker volume at `/data`** preserves the Chroma index, ingestion jobs, and model cache across restarts.
5. **Managed PostgreSQL** preserves user and conversation data.

Follow the **[Oracle Cloud deployment guide](docs/OCI_DEPLOYMENT.md)** to run the backend on an Always Free Ampere A1 (Arm) instance. It covers free-tier limits, networking and host firewall rules, HTTPS, backups, and migrating an existing EC2 deployment. The same Compose files also run on AWS EC2 (**[AWS deployment guide](docs/AWS_DEPLOYMENT.md)**). The **[Hugging Face deployment guide](docs/DEPLOYMENT.md)** describes Spaces setup and its hosting limitations.

## API

FastAPI publishes an interactive OpenAPI reference at `/docs`. Common routes include:

- `GET /health/live` and `GET /health/ready`
- `POST /auth/register`, `POST /auth/login`, and `POST /auth/logout`
- `GET|POST /threads` and `GET /threads/{id}/messages`
- `POST /ingest/files`, `POST /ingest/url`, and `POST /drive/sync`
- `POST /query` and `POST /query/stream`
- `GET /ingest/sources` and `POST /ingest/unindex`

Mutation routes validate the session and CSRF token. Retrieval and source operations are scoped to the authenticated user.

## Quality checks

```bash
uv lock --check
uv run pytest -q
uv sync --group evaluation
uv run python evaluation/ragas_eval.py --help
npm --prefix frontend test
npm --prefix frontend run build
git diff --check
```

Run the sample RAGAS evaluation after indexing a representative dataset:

```bash
uv sync --group evaluation
uv run python evaluation/ragas_eval.py \
  --dataset evaluation/testset.sample.json \
  --user-id YOUR_USER_ID \
  --top-k 3
```

## Repository layout

```text
backend/                 FastAPI routes, auth, ingestion, and streaming
frontend/                React application and Cloudflare Pages Function
src/                     Retrieval, storage, ingestion, and Drive integration
evaluation/              RAGAS evaluation command and sample dataset
deploy/huggingface/      Hugging Face Space metadata template
deploy/aws/              Provider-neutral Docker Compose and Caddy files (used on Oracle Cloud and AWS)
docs/                    Deployment guides and repository screenshots
.github/workflows/       CI checks
```

## Documentation

The app includes a responsive documentation experience at `/docs`. Repository documentation includes:

- [Oracle Cloud deployment](docs/OCI_DEPLOYMENT.md)
- [AWS EC2 deployment](docs/AWS_DEPLOYMENT.md)
- [Hugging Face Spaces deployment](docs/DEPLOYMENT.md)
- [Contributing](CONTRIBUTING.md)
- [Security policy](SECURITY.md)
- [Code of Conduct](CODE_OF_CONDUCT.md)

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) for setup, branch, commit, test, and pull-request guidance. Please follow the [Code of Conduct](CODE_OF_CONDUCT.md). Report vulnerabilities privately using the process in [SECURITY.md](SECURITY.md).

## License

RagKno is available under the [Apache License 2.0](LICENSE.md).
