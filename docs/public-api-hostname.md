# A public address for the API: `api.taskflow.theclarus.org`

> **Done on 20 Dec 2026, under a one-level name: `taskflow-api.theclarus.org`.**
> It is an ingress rule in `~/.cloudflared/config-taskflow.yml` (no HTTP Host
> Header override) and a DNS record made with
> `cloudflared tunnel --config ~/.cloudflared/config-taskflow.yml route dns <tunnel id> taskflow-api.theclarus.org`.
> Give the tunnel's id, not its name: without `--config`, cloudflared reads
> `~/.cloudflared/config.yml` and points the record at the `theclarus` tunnel.
> The optional firewall rule in step 3 was not added. The steps below are kept
> as the record of how it works; read `api.taskflow.theclarus.org` as the name above.

These are steps for Ali. Nothing here has been applied: no DNS record, tunnel
rule or Access setting was changed.

## What this gives you

Apps that do not run on this machine (the phone, Clarus on another host, a
hosted agent) can call the API at `https://api.taskflow.theclarus.org/api/exec`
with their own key. The web app keeps its own hostname and its Cloudflare
Access login. The API process still listens only on `127.0.0.1:4100`.

## How the API tells callers apart

| Request | Who it is |
|---|---|
| Carries `Authorization: Bearer tf_…` | That key's app. An unknown or revoked key is refused (401) |
| No key, addressed to `127.0.0.1` or `localhost` (the web app's proxy), having come through the tunnel | Ali, only if it carries a token Cloudflare Access signed (`Cf-Access-Jwt-Assertion`) and the address in the token is `TASKFLOW_OWNER_EMAIL`. Otherwise refused (401) |
| No key, addressed to `127.0.0.1` or `localhost`, with no sign of the tunnel | Ali, at this machine (or on a network the web app has been bound to with `TASKFLOW_BIND`) |
| No key, addressed to any other hostname | Refused (401), whatever headers it carries |

The last row is what makes the public hostname safe. A request that comes in
as `api.taskflow.theclarus.org` keeps that name in its `Host` header, and the
API refuses every keyless request that is not addressed to the machine itself.
A stranger who invents an Access header gets nowhere, because the header is
never consulted for that hostname.

The plain `Cf-Access-Authenticated-User-Email` header is never consulted at
all. The API checks the signed token instead: its signature against the keys
your Access team publishes, its audience against your Access application, its
issuer and its expiry. So if the login in front of the web app were ever
removed or misconfigured, a request naming your address would still be refused.
The web app's proxy also marks every request that arrived under the public
hostname (`TASKFLOW_ALLOWED_HOST`), so the API asks for the token on those even
if Cloudflare's own headers were missing. The old workspace's routes
(`/api/users`, `/api/projects`, `/api/tasks`) follow the same rule.

A write from a browser is taken only when the browser says it came from the
app's own pages (`Sec-Fetch-Site: same-origin`). A page on any other site,
including another `theclarus.org` subdomain, cannot make your browser change
anything. Clients that are not browsers send no such header and are unaffected.

## Before you start

1. **Set the owner address and the Access values.** Add three lines to the
   API's service file (`~/.config/systemd/user/taskflow-api.service`), in
   `[Service]`: the address you sign in to Cloudflare Access with, your Access
   team hostname, and the audience tag of the Access application in front of
   the web app (Zero Trust → Access → Applications → the app → Overview →
   "Application Audience (AUD) Tag"):

   ```
   Environment=TASKFLOW_OWNER_EMAIL=you@example.com
   Environment=TASKFLOW_ACCESS_TEAM_DOMAIN=myteam.cloudflareaccess.com
   Environment=TASKFLOW_ACCESS_AUD=<the audience tag>
   ```

   Then `systemctl --user daemon-reload && systemctl --user restart taskflow-api`.
   Until all three are set, nobody counts as you through the public web
   address (the API answers 401 there); the app on this machine itself keeps
   working. A wrong team hostname or audience tag has the same effect. Open the
   web app through its public address afterwards to check you are let in.

2. **Make a key** to test with: Settings → API keys, scope `read`.

## Steps in Cloudflare

### 1. Add the hostname to the tunnel

Zero Trust → Networks → Tunnels → the tunnel that serves
`taskflow.theclarus.org` → Public Hostname → Add a public hostname:

| Field | Value |
|---|---|
| Subdomain | `api.taskflow` |
| Domain | `theclarus.org` |
| Type | `HTTP` |
| URL | `127.0.0.1:4100` |

Leave **HTTP Host Header** empty under Additional application settings. The
API relies on seeing the public name there; setting it to `127.0.0.1` would
make every keyless request from the internet look local.

If the tunnel is configured from a file instead of the dashboard, the rule is:

```yaml
ingress:
  - hostname: api.taskflow.theclarus.org
    service: http://127.0.0.1:4100
  # … the existing rules, then the catch-all …
  - service: http_status:404
```

and the DNS record is made with
`cloudflared tunnel route dns <tunnel-name> api.taskflow.theclarus.org`.

Note the depth of the name: `api.taskflow.theclarus.org` is two levels below
the zone. Cloudflare's free Universal SSL certificate covers
`*.theclarus.org` only, so this name needs either an Advanced Certificate
(Total TLS or a certificate for `*.taskflow.theclarus.org`) or a one-level name
instead, such as `taskflow-api.theclarus.org`. If you pick another name, use it
everywhere below; nothing in the code depends on the name.

### 2. Let API calls through Access

Apps cannot sign in to Access, so this one hostname is exempt and the key does
the job instead.

If the Access application for Taskflow covers only `taskflow.theclarus.org`,
there is nothing to do: the new hostname is not behind Access.

If it covers a wildcard (`*.theclarus.org` or `*.taskflow.theclarus.org`), add
an application for the API alone:

Zero Trust → Access → Applications → Add an application → Self-hosted:

| Field | Value |
|---|---|
| Application name | `Taskflow API` |
| Application domain | `api.taskflow.theclarus.org` |
| Policy name | `Keys only` |
| Action | `Bypass` |
| Include | `Everyone` |

Do not change the application that protects `taskflow.theclarus.org`.

### 3. Optional: limit the path

Only `/api/exec/*` and `/mcp` are meant to be public. The old workspace's routes
(`/api/users`, `/api/projects`, `/api/tasks`) share the port and have no login
of their own; the API already answers 404 for them under any public hostname.
A WAF custom rule is a second lock on the same door:

Security → WAF → Custom rules → Create rule:

- Expression: `(http.host eq "api.taskflow.theclarus.org" and not starts_with(http.request.uri.path, "/api/exec/") and http.request.uri.path ne "/mcp" and not starts_with(http.request.uri.path, "/oauth/") and not starts_with(http.request.uri.path, "/.well-known/oauth-"))`

`/mcp` is the connector for AIs on other machines (`server/mcp/README.md`). It always needs a key.
`/oauth/*` and `/.well-known/oauth-*` are sign-in for hosted assistants (same README); they exist only when sign-in is switched on.
Hosted assistants call from their vendors' servers, so any bot-blocking on the zone (Block AI bots, Bot Fight Mode) must skip this hostname, or they get Cloudflare's 403 page before Taskflow sees them.
- Action: Block

## Check it

From any machine that is not this one (`$KEY` is the read key):

```
# 1. No key: must be 401.
curl -s -o /dev/null -w '%{http_code}\n' https://api.taskflow.theclarus.org/api/exec/portfolio

# 2. A made-up Access header and no key: must still be 401.
curl -s -o /dev/null -w '%{http_code}\n' -H 'Cf-Access-Authenticated-User-Email: you@example.com' \
  https://api.taskflow.theclarus.org/api/exec/portfolio

# 3. A wrong key: 401.
curl -s -o /dev/null -w '%{http_code}\n' -H 'Authorization: Bearer tf_wrong' \
  https://api.taskflow.theclarus.org/api/exec/portfolio

# 4. The real key: 200.
curl -s -o /dev/null -w '%{http_code}\n' -H "Authorization: Bearer $KEY" \
  https://api.taskflow.theclarus.org/api/exec/portfolio

# 5. Outside /api/exec: 404 from the API, or 403 if you added the WAF rule.
curl -s -o /dev/null -w '%{http_code}\n' https://api.taskflow.theclarus.org/api/users

# 6. The connector with no key: 401. With the real key: 200.
curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' https://api.taskflow.theclarus.org/mcp
curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' -H "Authorization: Bearer $KEY" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' https://api.taskflow.theclarus.org/mcp

# 7. The web app still asks you to sign in.
curl -s -o /dev/null -w '%{http_code}\n' https://taskflow.theclarus.org/
```

If check 1 or 2 answers 200, remove the public hostname again and look at the
tunnel's HTTP Host Header setting first.

`/api/exec/health` and `/api/exec/openapi.json` answer without a key on
purpose: one says the API is up, the other describes it. Neither shows data.

## Afterwards

- Give each app its own key (Settings → API keys) and its public address:
  `TASKFLOW_API_URL=https://api.taskflow.theclarus.org/api/exec`.
- Revoke the test key.
- A key is limited to 300 requests a minute.

## To undo

Delete the public hostname from the tunnel (and the bypass application and the
WAF rule, if you added them). Keys keep working from this machine.
