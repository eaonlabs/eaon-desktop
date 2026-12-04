# Eaon Connect (connect.eaon.dev)

Eaon's Composio, so people sign in to Gmail, Google Calendar, GitHub and the
other Composio apps on the Plugins page with a click, with no Composio account
or key of their own. The app side is `src/main/composio.ts` (the hosted
backend) and `src/shared/composio.ts`.

```
Eaon (device key, in its vault) ──Bearer──▶ connect.eaon.dev ──x-api-key──▶ Composio
```

- Each install makes a random device key (`eaonc1_…`) once. The Worker turns it
  into that install's Composio user (HMAC under `DEVICE_SALT`), and everything
  it forwards is for that user only: sessions it opens, sign-in links on them,
  MCP traffic to them, and accounts in that user's own list.
- Sessions are handed back as tokens signed for the caller's user, so nobody
  else can use them. Nothing is stored; everything is derived per request.
- Eaon's Composio project key never leaves the Worker. A 401/403 from Composio
  is answered as 502: it's Eaon's key at fault, not the caller.
- Rate limit: 300 requests a minute per install (`LIMITER`).

## Deploy

1. In the Composio dashboard (organization "eaon", project "eaon") create a
   project API key for the server: session management, session tool
   execution, connected accounts and auth configs (write); the rest read.
2. Secrets (each read from stdin, never typed on the command line):
   - `wrangler secret put COMPOSIO_API_KEY`
   - `wrangler secret put DEVICE_SALT` (32+ random bytes; changing it gives
     every install a new Composio user, so their apps sign in again)
3. `wrangler deploy`

Locally: put both in `.dev.vars` (ignored by git) and run `wrangler dev`.
