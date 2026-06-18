# shopify-token-grab

A small local helper for obtaining a Shopify Admin API access token via the OAuth install flow. It boots a local Node server, exposes it over ngrok so Shopify can reach the callback, generates the install URL for any store + scopes, and writes the resulting token to `token.txt`.

Useful when you need a quick offline token for scripting, testing, or one-off integrations without standing up a full app server.

## Requirements

- macOS or Linux
- Node.js 20.6+ (uses the built-in `fetch` and the `--env-file` flag)
- [ngrok](https://ngrok.com/) installed and authenticated (`ngrok config add-authtoken ...`)
- [`jq`](https://stedolan.github.io/jq/) for parsing the ngrok tunnel URL
- A Shopify Partner app (or custom app) — you'll paste its credentials into `.env`

## Usage

1. Create your local `.env` from the template and fill in your app credentials:
   ```bash
   cp .env.dist .env
   # then edit .env and set CLIENT_ID and CLIENT_SECRET
   ```
   Find these in the Partner Dashboard under **Apps → your app → Client credentials** (`Client ID` and `Client secret`).
2. Start the local server and tunnel:
   ```bash
   ./start.sh
   ```
3. The script prints the ngrok URL and opens the install page in your browser.
4. In the **Shopify Partner Dashboard**, go to **Apps → your app → Configuration** and update the following two URLs to the values printed in the terminal, then click **Save**:
   - **App URL** → `https://<ngrok-subdomain>/`
   - **Allowed redirection URL(s)** → `https://<ngrok-subdomain>/callback`

   Without this step the install link will fail with a redirect-URI mismatch.
5. In the browser, enter the target shop (e.g. `my-store` or `my-store.myshopify.com`) and adjust the scopes if needed, then click **Generate install link**.
6. Click the generated link, log in if prompted, and approve the install.
7. Shopify redirects to `/callback`, which exchanges the code and writes the access token to `token.txt`.

## Files

- `server.js` — Node HTTP server: serves the install form at `/` and handles the OAuth redirect at `/callback`, writing the token to `token.txt`.
- `start.sh` — boots `node server.js` on port 8000 and `ngrok http 8000`, prints the public URL, opens the browser.
- `.env.dist` — template for the required environment variables; copy to `.env` and fill in.
- `.env` — your local secrets (`CLIENT_ID`, `CLIENT_SECRET`). **Not committed.**
- `token.txt` — destination for the obtained access token (overwritten on each install).

## Configuration

- `CLIENT_ID` (env, required) — Shopify app Client ID.
- `CLIENT_SECRET` (env, required) — Shopify app Client secret.
- `PORT` (env, default `8000`) — port for the local Node server.
- Scopes default to `read_products,read_inventory,write_inventory` but can be edited in the form per install.

Environment variables are loaded from `.env` via Node's built-in `--env-file` flag (requires Node 20.6+).

## Notes

- The token in `token.txt` is sensitive — do not commit it.
- `.env` is git-ignored; never commit your `CLIENT_SECRET`.
- Each run of `start.sh` produces a new ngrok URL; you must re-update **App URL** and **Allowed redirection URL(s)** in the Partner Dashboard each time (or use a reserved ngrok domain to keep them stable).
