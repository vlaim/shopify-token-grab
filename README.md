# shopify-token-grab

A small CLI for obtaining a Shopify Admin API access token via the OAuth install flow. It boots a local Node server, exposes it over an ngrok tunnel so Shopify can reach the callback, generates the install URL for any store + scopes, and writes the resulting token to `./token.txt`.

Useful when you need a quick offline token for scripting, testing, or one-off integrations without standing up a full app server.

## Requirements

- Node.js 18+ (uses the built-in `fetch`)
- An [ngrok](https://ngrok.com/) auth token — either in the `NGROK_AUTHTOKEN` env var, or pre-configured via `ngrok config add-authtoken <token>`. The `ngrok` CLI binary itself is **not** required (the tunnel is opened via the `@ngrok/ngrok` SDK).
- A Shopify Partner app (or custom app) with its **Client ID** and **Client secret** (Partner Dashboard → Apps → your app → Client credentials).

## Usage

Run via `npx` (no install needed):

```bash
npx shopify-token-grab \
  --client-id=<your_client_id> \
  --client-secret=<your_client_secret>
```

Or, if `CLIENT_ID` / `CLIENT_SECRET` (and optionally `NGROK_AUTHTOKEN`) are exported in your environment, or set in a `.env` file in the current directory:

```bash
npx shopify-token-grab
```

### What happens next

1. The CLI prints the ngrok URL and opens the install page in your browser.
2. In the **Shopify Partner Dashboard**, go to **Apps → your app → Configuration** and update the following two URLs to the values printed in the terminal, then click **Save**:
   - **App URL** → `https://<ngrok-subdomain>/`
   - **Allowed redirection URL(s)** → `https://<ngrok-subdomain>/callback`

   Without this step the install link will fail with a redirect-URI mismatch.
3. In the browser, enter the target shop (e.g. `my-store` or `my-store.myshopify.com`), adjust the scopes if needed, then click **Generate install link**.
4. Click the generated link, log in if prompted, and approve the install.
5. Shopify redirects to `/callback`, which exchanges the code and writes the access token to `./token.txt` in your current directory.

## Options

| Flag | Env var | Default | Description |
|---|---|---|---|
| `--client-id=<id>` | `CLIENT_ID` | — | Shopify app Client ID. **Required.** |
| `--client-secret=<secret>` | `CLIENT_SECRET` | — | Shopify app Client secret. **Required.** |
| `--scopes=<a,b,c>` | `SCOPES` | `read_products,read_inventory,write_inventory` | Default scopes shown in the form. |
| `--shop=<my-store>` | `SHOP` | — | Pre-fill the shop field in the form. |
| `--port=<n>` | `PORT` | `8000` | Local port to bind. |
| `--help` | — | — | Show help. |
| — | `NGROK_AUTHTOKEN` | — | ngrok auth token. Falls back to local `ngrok.yml` if present. |

A `.env` file in the current directory is loaded automatically, so the same vars can live there instead of being exported.

## Local development

```bash
git clone <this-repo>
cd shopify-token-grab
npm install
cp .env.dist .env   # then edit and fill in CLIENT_ID / CLIENT_SECRET
./bin/cli.js        # or: node bin/cli.js
```

## Notes

- The token in `token.txt` is sensitive — do not commit it.
- `.env` is git-ignored; never commit your `CLIENT_SECRET`.
- Each run produces a **new ngrok URL**; you must re-update **App URL** and **Allowed redirection URL(s)** in the Partner Dashboard each time (or use a reserved ngrok domain to keep them stable).
