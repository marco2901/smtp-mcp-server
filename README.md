# smtp-mcp-server

An MCP (Model Context Protocol) server for **reading (IMAP)** and **sending (SMTP)** emails — designed to run as a Docker container behind Traefik with optional Authelia OIDC authentication. Works with any IMAP/SMTP mailbox (IONOS, T-Online, etc.); run one instance per mailbox.

## Tools

**Reading (IMAP)** — enabled when `IMAP_*` is configured:

| Tool | Description |
|------|-------------|
| `list_emails` | List the most recent emails in a mailbox (default INBOX), optionally unread-only |
| `read_email` | Read the full content of a message by UID (headers, body, attachment list) |
| `search_emails` | Search by sender, recipient, subject, body, date range, or unread state |
| `list_folders` | List all available mailboxes/folders |
| `mark_as_read` / `mark_as_unread` | Toggle a message's read state by UID |
| `list_attachments` | List a message's attachments with a 1-based index |
| `get_attachment` | Download an attachment by UID — returns a short-lived one-time HTTPS link (served from `GET /files/:token`) |
| `move_emails` | Move one or more messages (UIDs) to a folder — a path from `list_folders` or an alias (`inbox`, `archive`, `trash`, `junk`, `sent`, `drafts`) resolved via IMAP special-use flags |
| `delete_emails` | Move messages to the Trash folder; `permanent=true` deletes for good |
| `create_folder` | Create a folder (the server's namespace prefix, e.g. `INBOX.`, is added automatically) |
| `verify_imap_connection` | Check that the IMAP server is reachable and credentials are valid |

**Sending (SMTP)** — enabled when `SMTP_*` is configured:

| Tool | Description |
|------|-------------|
| `send_email` | Send a **new** email with subject, plain text and/or HTML body, optional CC/BCC/Reply-To |
| `verify_smtp_connection` | Check that the SMTP server is reachable and credentials are valid |

**Replying / forwarding / drafts** — enabled when **both** `SMTP_*` and `IMAP_*` are configured:

| Tool | Description |
|------|-------------|
| `reply_email` | Reply to a message by UID — keeps the thread (`In-Reply-To`/`References`), quotes the original; `reply_all` for all recipients |
| `forward_email` | Forward a message by UID to new recipients, including original body **and attachments** |
| `draft_email` | Save a new draft to the Drafts folder without sending |
| `send_draft` | Send a previously saved draft by UID, then file a copy to Sent and remove the draft |

`reply_email`/`forward_email`/`draft_email` **save a draft by default** (IMAP `APPEND` to the auto-detected `\Drafts` folder) for review — then send it with `send_draft`. Pass `send=true` to send in one step; sent copies are filed to the `\Sent` folder.

**Quoting.** `reply_email` and `forward_email` build `multipart/alternative` like Outlook or Apple Mail: your text (`body`, or optional `html`), then a German header line (`Am 26.11.2026 um 09:57 schrieb Name <adresse>:`, time in Europe/Berlin; for forwards `---------- Weitergeleitete Nachricht ----------` with Von/Datum/Betreff/An) and the original as an indented `<blockquote type="cite">` (cleaned original HTML, or the escaped text). The plain-text part quotes line by line with `> `. Inline images of the original are kept as `cid:` parts.

**Attachments.** `send_email`/`reply_email`/`forward_email`/`draft_email` accept an `attachments` array — each file as a `url` (the server fetches it; e.g. a Paperless or OneDrive share link) or as `content_base64`. To hand a file *out of* an email, use `get_attachment`, which returns a one-time download link rather than a raw blob (Claude.ai discards binary tool results). `get_attachment`/`list_attachments` and the `/files` route require `IMAP` plus `OAUTH_PUBLIC_BASE_URL`.

At least one of SMTP / IMAP must be configured. UIDs returned by `list_emails`/`search_emails` are stable per mailbox — pass them to `read_email`/`reply_email`/`forward_email`/`mark_as_read`.

### Multiple mailboxes

Set `MAIL_ACCOUNTS` to a JSON array to serve several mailboxes from one server (see `.env.example`). Every tool then takes an `account` parameter (the account `id`); omit it to use `DEFAULT_MAIL_ACCOUNT` (or the first account). Without `MAIL_ACCOUNTS`, the flat `SMTP_*`/`IMAP_*` variables define a single `default` account (backwards-compatible).

### Deploying before the password is known

A mailbox may be deployed with placeholder credentials — an empty value, `<...>` (e.g. `<PASSWORT_EINTRAGEN>`), `__...__`, `CHANGE_ME` or `TODO` for `user`/`pass`. The server still starts; it logs a `SETUP:` line per incomplete mailbox, `GET /health` reports `"status": "needs_setup"`, and every tool for that mailbox answers with *"Mailbox "x" is not set up yet: … Fill in the credentials in MAIL_ACCOUNTS and restart the server."* A login rejected by the IMAP server is reported as such instead of imapflow's bare "Command failed".

### `send_email` parameters

| Parameter | Required | Description |
|-----------|----------|-------------|
| `to` | ✓ | Recipient(s), comma-separated |
| `subject` | ✓ | Email subject |
| `body` | ✓ | Plain text body |
| `html` | — | HTML body (optional, supplements plain text) |
| `cc` | — | CC recipients, comma-separated |
| `bcc` | — | BCC recipients, comma-separated |
| `reply_to` | — | Reply-To address |
| `from_name` | — | Sender display name (e.g. `"John Doe"`) |

## Setup

### 1. Configure environment

```bash
cp .env.example .env
```

Edit `.env` with your values (see `.env.example` for all options):

```env
# Sending (SMTP)
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=user@example.com
SMTP_PASS=your-password
SMTP_FROM=user@example.com

# Reading (IMAP) — falls IMAP_USER/PASS leer, werden SMTP_USER/PASS genutzt
IMAP_HOST=imap.example.com
IMAP_PORT=993
IMAP_SECURE=true
IMAP_USER=user@example.com
IMAP_PASS=your-password

MCP_DOMAIN=mail-mcp.yourdomain.com

MCP_API_KEY=your-secret-api-key
# Optional: second key with read-only tools (list/read/search/folders/attachments)
MCP_READONLY_API_KEY=another-secret-key

OIDC_CLIENT_ID=mail-mcp
OIDC_CLIENT_SECRET=your-oidc-secret

# OAuth discovery for Claude.ai
OAUTH_PUBLIC_BASE_URL=https://mail-mcp.yourdomain.com
OIDC_ISSUER_URL=https://authelia.yourdomain.com
```

> **Claude.ai OAuth:** when `OAUTH_PUBLIC_BASE_URL` and `OIDC_ISSUER_URL` are set,
> the server publishes `/.well-known/oauth-protected-resource` and
> `/.well-known/oauth-authorization-server` publicly and returns a
> `WWW-Authenticate` header on 401, so Claude.ai discovers Authelia and runs the
> authorization-code flow. Without them, only the static `MCP_API_KEY` Bearer works.

Provider quick-reference:

| Provider | SMTP | IMAP |
|----------|------|------|
| IONOS | `smtp.ionos.de:587` (STARTTLS, `SMTP_SECURE=false`) | `imap.ionos.de:993` (SSL) |
| T-Online | `securesmtp.t-online.de:465` (SSL, `SMTP_SECURE=true`) | `secureimap.t-online.de:993` (SSL) — requires a „Passwort für E-Mail-Programme" |

### 2. Start

```bash
docker compose up -d
```

The image is pulled automatically from GHCR (`ghcr.io/marco2901/smtp-mcp-server:latest`). No local build needed.

## Authentication

The server supports two auth mechanisms — checked in order:

1. **Static Bearer token** (Claude Desktop / direct API clients)
   Set `MCP_API_KEY` and pass it as `Authorization: Bearer <key>`.

2. **JWT via Authelia OIDC introspection** (Claude.ai)
   Claude.ai obtains a JWT from Authelia via OAuth authorization code flow. The server validates it against Authelia's `/api/oidc/introspection` endpoint.
   Requires `OIDC_INTROSPECTION_URL`, `OIDC_CLIENT_ID`, and `OIDC_CLIENT_SECRET`.

If neither `MCP_API_KEY` nor `MCP_READONLY_API_KEY` is set, all requests are accepted without authentication.

### Read-only key

Set `MCP_READONLY_API_KEY` to a second static key for clients that must only read (e.g. a bot that scans a mailbox). A request with `Authorization: Bearer <read-only key>` sees only `list_emails`, `read_email`, `search_emails`, `list_folders`, `list_attachments`, `get_attachment` and `verify_imap_connection` — no sending, replying, drafts, flag changes, moving, deleting or folder creation. Tools are not merely hidden: they are not registered on the read-only server instance, so calling them fails with "Tool not found". Reading does not change the read state (`BODY.PEEK`). An SSE session opened with full access cannot be driven with the read-only key. `MCP_API_KEY` and OIDC tokens keep full access.

### Authelia OIDC client

Add to your Authelia `configuration.yml` under `identity_providers.oidc.clients`:

```yaml
- client_id: smtp-mcp
  client_name: SMTP MCP Server
  client_secret: '$pbkdf2-sha512$310000$...'   # pbkdf2-sha512 hash
  public: false
  authorization_policy: one_factor
  redirect_uris:
    - https://claude.ai/api/mcp/auth_callback
  scopes: [openid, profile, email, offline_access]
  grant_types: [authorization_code, refresh_token]
  response_types: [code]
  token_endpoint_auth_method: client_secret_post
  introspection_endpoint_auth_method: client_secret_basic
```

> **Authelia 4.39+:** OIDC client secrets must be **pbkdf2** or **argon2id** — bcrypt
> (`$2b$…`/`$2y$…`) is deprecated and returns *„client secret did not match"*
> at the token endpoint. Generate a hash with:
> ```bash
> docker run --rm authelia/authelia:latest \
>   authelia crypto hash generate pbkdf2 --variant sha512 \
>   --password '<plain-OIDC_CLIENT_SECRET>'
> ```
> Use the `Digest:` value as `client_secret` in `configuration.yml`. The
> plaintext goes into `OIDC_CLIENT_SECRET` in the stack. Restart Authelia.

> **`OIDC_INTROSPECTION_URL` must be the external HTTPS URL** (e.g.
> `https://authelia.example.com/api/oidc/introspection`). Authelia 4.39+
> validates `X-Forwarded-Proto` against the token issuer and rejects calls
> from internal `http://authelia:9091/...` with *„invalid X-Forwarded-Proto
> header value 'http'"*.

## Connecting to Claude.ai

In Claude.ai → Settings → Connectors → Add custom connector:

| Field | Value |
|-------|-------|
| Name | SMTP Email |
| Remote MCP Server URL | `https://<MCP_DOMAIN>/sse` |
| OAuth Client ID | your `OIDC_CLIENT_ID` |
| OAuth Client Secret | your `OIDC_CLIENT_SECRET` |

> **Note:** Your Authelia instance must have an OAuth client registered with redirect URI `https://claude.ai/api/mcp/auth_callback`.

## Connecting to Claude Desktop

Via HTTP (Docker):

```json
{
  "mcpServers": {
    "smtp-email": {
      "type": "http",
      "url": "https://<MCP_DOMAIN>/mcp",
      "headers": {
        "Authorization": "Bearer your-secret-api-key"
      }
    }
  }
}
```

Via stdio (local):

```json
{
  "mcpServers": {
    "smtp-email": {
      "command": "node",
      "args": ["/path/to/smtp-mcp-server/build/index.js"],
      "env": {
        "SMTP_HOST": "smtp.example.com",
        "SMTP_PORT": "587",
        "SMTP_USER": "user@example.com",
        "SMTP_PASS": "your-password",
        "SMTP_FROM": "user@example.com"
      }
    }
  }
}
```

## Development

```bash
npm install
npm run build       # compile TypeScript
npm run inspect     # launch MCP inspector
```

## Architecture

```
Claude.ai / Claude Desktop
        │
        │ HTTPS (Bearer JWT or static token)
        ▼
   Traefik (reverse proxy + TLS)
        │
        ▼
smtp-mcp-server :3000
        │
        │ STARTTLS / SSL
        ▼
 SMTP (send) + IMAP (read) — same mailbox
```

Endpoints exposed by the server:

| Endpoint | Protocol | Description |
|----------|----------|-------------|
| `POST /mcp` | Streamable HTTP | Primary MCP endpoint |
| `GET /sse` | Server-Sent Events | SSE transport (Claude.ai) |
| `POST /messages` | HTTP | SSE message handler |
| `GET /health` | HTTP (public) | Liveness + setup state per mailbox (`ok` / `needs_setup`); never contains credentials or addresses |

## License

ISC
