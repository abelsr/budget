# MCP server: connect Claude and other assistants

The app includes a [Model Context Protocol](https://modelcontextprotocol.io)
server. Connect it to Claude (or any MCP client) and ask things like *"how much
did we spend on groceries this month?"*, *"are we over budget anywhere?"* or
*"log 250 pesos of gas on the credit card"*.

Each person connects with their own account through OAuth. The assistant sees
the same data that person sees in the app: shared accounts, plus the personal
accounts that belong to them. Each person can disconnect it at any time.

## Connect

1. In the app, open **Ajustes → Asistentes de IA** and copy the server URL. It
   is your address plus `/mcp`, for example `https://budget.example.com/mcp`.
2. Add it as a connector in the client:
   - **Claude (web, desktop, mobile):** Settings → Connectors → Add custom
     connector → paste the URL.
   - **Claude Code:** `claude mcp add --transport http budget https://budget.example.com/mcp`
   - **Clients that only speak the older SSE transport:** use
     `https://budget.example.com/mcp/sse`.
3. The client opens the app in the browser. Sign in if needed, review the
   permissions, and press **Permitir**. You can turn off *Registrar
   movimientos* to give read-only access.

The connection appears under **Ajustes → Asistentes de IA**. **Desconectar**
revokes it at once. Changing your password, or being removed from the
household, also disconnects every assistant.

### Reachability

The client must be able to reach the URL:

- **Claude on the web or mobile** connects from Anthropic's servers, so the
  app must be published on the internet with HTTPS (Option A or C in
  [deploy.md](deploy.md)).
- **Claude Desktop, Claude Code** and other local clients connect from your
  computer, so a local-network install (Option B, `http://192.168.x.x`)
  works as long as that computer is on the same network.

## Tools

| Tool | What it does |
| --- | --- |
| `get_overview` | Household, currency, today's date, accounts with balances, totals for this month |
| `list_accounts` | Accounts with balance; credit cards include statement and due dates |
| `list_categories` | Active categories (expense / income) |
| `get_month_summary` | Income, expenses and spending by category for a month |
| `get_monthly_trend` | Income / expense / net per month over a range (up to 24 months) |
| `search_transactions` | Transactions filtered by month or dates, text, category, account and type |
| `get_budget_status` | Budget, available, spent and % used per category |
| `list_savings_goals` | Goals with progress and the monthly contribution needed |
| `list_recurring` | Recurring income and expenses with their next date |
| `add_transaction` | Record an expense or income *(needs write permission)* |
| `add_transfer` | Move money between accounts, e.g. pay a card *(needs write permission)* |

The tools accept category and account **names** (`"super"`, `"Débito"`), so the
assistant does not need ids. No tool deletes or edits existing data.

## How it works

- **Transports:** Streamable HTTP at `/mcp` (the current MCP transport;
  responses are streamed as Server-Sent Events) and HTTP+SSE at `/mcp/sse`
  with messages posted to `/mcp/messages/`. Both run inside the backend.
  nginx forwards them without buffering.
- **Authorization:** the backend is an OAuth 2.1 authorization server:
  - metadata at `/.well-known/oauth-authorization-server` (RFC 8414) and
    `/.well-known/oauth-protected-resource/mcp` (RFC 9728);
  - dynamic client registration at `/oauth/register` (RFC 7591);
  - authorization code with mandatory PKCE S256, including `iss` in the
    redirect (RFC 9207);
  - rotating refresh tokens and revocation at `/oauth/revoke` (RFC 7009).

  Unauthenticated MCP requests get `401` with a `WWW-Authenticate` header that
  points to the metadata. That is how clients discover the flow by themselves.
- **Tokens:** opaque random strings. The database stores only their SHA-256.
  Access tokens last 60 minutes and refresh tokens 30 days. A refresh token
  rotates on every use; if an old one is presented again, the whole
  connection is revoked, because that means it leaked.
- **Scopes:** `budget:read` and `budget:write`.
- **Data access:** the tools call the same functions as the REST API, so
  household isolation, the privacy of personal accounts and validation are
  the same as in the app.

## Configuration

Nothing is required. The OAuth URLs are built from the address the request
arrived at (`Host` and `X-Forwarded-Proto`). If the app is reachable under
several names and you want one canonical issuer, set it in `.env`:

```bash
PUBLIC_URL=https://budget.example.com
```

Optional tuning: `OAUTH_ACCESS_TOKEN_MINUTES` (60), `OAUTH_REFRESH_TOKEN_DAYS`
(30), `OAUTH_REGISTER_LIMIT` / `OAUTH_REGISTER_WINDOW_SECONDS` (20 client
registrations per IP per hour).

If you run your own proxy in front of the app, it must pass `/mcp`,
`/oauth/` and `/.well-known/` through to the frontend container, which the
bundled configurations already do, and it must not buffer responses on
`/mcp`.
