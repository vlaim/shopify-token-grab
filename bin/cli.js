#!/usr/bin/env node

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ngrok = require('@ngrok/ngrok');

function parseArgs(argv) {
    const args = {};
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (!a.startsWith('--')) continue;
        const eq = a.indexOf('=');
        if (eq !== -1) {
            args[a.slice(2, eq)] = a.slice(eq + 1);
        } else {
            const next = argv[i + 1];
            if (next === undefined || next.startsWith('--')) {
                args[a.slice(2)] = true;
            } else {
                args[a.slice(2)] = next;
                i++;
            }
        }
    }
    return args;
}

function loadDotEnv() {
    const p = path.join(process.cwd(), '.env');
    if (!fs.existsSync(p)) return;
    for (const raw of fs.readFileSync(p, 'utf8').split('\n')) {
        const line = raw.trim();
        if (!line || line.startsWith('#')) continue;
        const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
        if (!m) continue;
        let val = m[2].trim();
        if ((val.startsWith('"') && val.endsWith('"')) ||
            (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1);
        }
        if (process.env[m[1]] === undefined) process.env[m[1]] = val;
    }
}

function resolveNgrokAuthtoken() {
    if (process.env.NGROK_AUTHTOKEN) return process.env.NGROK_AUTHTOKEN;
    const candidates = [
        path.join(os.homedir(), 'Library', 'Application Support', 'ngrok', 'ngrok.yml'),
        path.join(os.homedir(), '.config', 'ngrok', 'ngrok.yml'),
        path.join(os.homedir(), 'AppData', 'Local', 'ngrok', 'ngrok.yml'),
        path.join(os.homedir(), '.ngrok2', 'ngrok.yml'),
    ];
    for (const p of candidates) {
        if (!fs.existsSync(p)) continue;
        const content = fs.readFileSync(p, 'utf8');
        const m = content.match(/^\s*authtoken\s*:\s*["']?([^"'\s]+)["']?\s*$/m);
        if (m) return m[1];
    }
    return null;
}

function escapeHtml(s) {
    return String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function openInBrowser(url) {
    let cmd, args;
    if (process.platform === 'darwin') { cmd = 'open'; args = [url]; }
    else if (process.platform === 'win32') { cmd = 'cmd'; args = ['/c', 'start', '', url]; }
    else { cmd = 'xdg-open'; args = [url]; }
    try {
        spawn(cmd, args, { stdio: 'ignore', detached: true }).unref();
    } catch {
        // best-effort; user can open the printed URL manually
    }
}

loadDotEnv();
const args = parseArgs(process.argv.slice(2));

if (args.help || args.h) {
    process.stdout.write(`Usage: npx shopify-token-grab [options]

Starts a local server + ngrok tunnel and walks Shopify's OAuth install flow,
writing the resulting Admin API access token to ./token.txt.

Options:
  --client-id=<id>          Shopify app Client ID (or CLIENT_ID env var)
  --client-secret=<secret>  Shopify app Client secret (or CLIENT_SECRET env var)
  --scopes=<a,b,c>          Default scopes shown in the form
                            (default: read_products,read_inventory,write_inventory)
  --shop=<my-store>         Pre-fill the shop field in the form
  --port=<n>                Local port (default: 8000)
  --help                    Show this help

ngrok auth:
  Provide a token via NGROK_AUTHTOKEN env var, or pre-configure with
  \`ngrok config add-authtoken <token>\`.

Credentials can also be placed in a .env file in the current directory.
`);
    process.exit(0);
}

const CLIENT_ID = args['client-id'] || process.env.CLIENT_ID;
const CLIENT_SECRET = args['client-secret'] || process.env.CLIENT_SECRET;
const PORT = Number(args.port || process.env.PORT) || 8000;
const DEFAULT_SCOPES = (args.scopes || process.env.SCOPES || 'read_products,read_inventory,write_inventory')
    .split(',').map(s => s.trim()).filter(Boolean);
const PREFILL_SHOP = (args.shop || process.env.SHOP || '').toString();
const TOKEN_PATH = path.join(process.cwd(), 'token.txt');

if (!CLIENT_ID || !CLIENT_SECRET) {
    console.error('Missing client ID or secret.');
    console.error('Provide via --client-id and --client-secret, CLIENT_ID/CLIENT_SECRET env vars, or a .env file in the current directory.');
    process.exit(1);
}

const NGROK_AUTHTOKEN = resolveNgrokAuthtoken();
if (!NGROK_AUTHTOKEN) {
    console.error('Missing ngrok authtoken.');
    console.error('Set NGROK_AUTHTOKEN, or run `ngrok config add-authtoken <token>` first.');
    process.exit(1);
}

function publicOrigin(req) {
    const proto = req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http');
    const host = req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`;
    return `${proto}://${host}`;
}

function renderIndex(req, res, query) {
    let shop = (query.shop || PREFILL_SHOP || '').toString();
    const scopesInput = (query.scopes || DEFAULT_SCOPES.join(',')).toString();

    let installUrl = '';
    let scopes = '';
    if (shop !== '') {
        if (!shop.includes('.')) shop = `${shop}.myshopify.com`;

        scopes = scopesInput.split(',').map(s => s.trim()).filter(Boolean).join(',');

        const redirect = `${publicOrigin(req)}/callback`;

        const params = new URLSearchParams({
            client_id: CLIENT_ID,
            scope: scopes,
            redirect_uri: redirect,
        });

        installUrl = `https://${shop}/admin/oauth/authorize?${params.toString()}`;
    }

    const linkBlock = installUrl ? `
        <p><a href="${escapeHtml(installUrl)}">${escapeHtml(installUrl)}</a></p>

        <h3>After clicking the link:</h3>
        <ol>
            <li>Log in to your Shopify store if prompted.</li>
            <li>Review the requested scopes (<code>${escapeHtml(scopes)}</code>) and click <strong>Install app</strong>.</li>
            <li>Shopify will redirect you to <code>/callback</code>, which exchanges the code for an access token.</li>
            <li>The access token will be saved to <code>token.txt</code> in your current directory.</li>
            <li>Verify by opening <code>token.txt</code> &mdash; it should contain a string starting with <code>shpat_</code>.</li>
        </ol>` : '';

    const body = `<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <title>Shopify Install</title>
</head>
<body>
    <form method="get">
        <p>
            <label for="shop">Which Shopify store?</label><br>
            <input type="text" id="shop" name="shop" placeholder="my-store or my-store.myshopify.com" value="${escapeHtml(shop)}" required size="50">
        </p>
        <p>
            <label for="scopes">Scopes (comma-separated):</label><br>
            <input type="text" id="scopes" name="scopes" value="${escapeHtml(scopesInput)}" required size="50">
        </p>
        <button type="submit">Generate install link</button>
    </form>
${linkBlock}
</body>
</html>`;

    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(body);
}

async function handleCallback(req, res, query) {
    const shop = (query.shop || '').toString();
    const code = (query.code || '').toString();

    if (!shop || !code) {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        res.end('Missing shop or code');
        return;
    }

    const tokenRes = await fetch(`https://${shop}/admin/oauth/access_token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            client_id: CLIENT_ID,
            client_secret: CLIENT_SECRET,
            code,
        }),
    });

    const data = await tokenRes.json();

    if (data.access_token) {
        fs.writeFileSync(TOKEN_PATH, data.access_token);
        console.log(`\nToken written to ${TOKEN_PATH}`);
    } else {
        console.error('\nToken exchange failed:', data);
    }

    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<pre>${escapeHtml(JSON.stringify(data, null, 2))}</pre>`);
}

const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const query = Object.fromEntries(u.searchParams);

    try {
        if (u.pathname === '/') {
            renderIndex(req, res, query);
        } else if (u.pathname === '/callback') {
            await handleCallback(req, res, query);
        } else {
            res.writeHead(404, { 'Content-Type': 'text/plain' });
            res.end('Not found');
        }
    } catch (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end(`Error: ${err.message}`);
    }
});

let listener;
let shuttingDown = false;
async function shutdown() {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log('\nShutting down...');
    try { if (listener) await listener.close(); } catch {}
    try { server.close(); } catch {}
    process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, '127.0.0.1', async () => {
    console.log(`Server listening on http://127.0.0.1:${PORT}`);
    try {
        listener = await ngrok.forward({ addr: PORT, authtoken: NGROK_AUTHTOKEN });
    } catch (err) {
        console.error('Failed to start ngrok tunnel:', err.message || err);
        process.exit(1);
    }

    const url = listener.url();
    const callbackUrl = `${url}/callback`;
    const indexUrl = `${url}/`;

    console.log(`
=========================================================================
 ngrok tunnel ready: ${url}
=========================================================================

 1) In the Shopify Partner Dashboard, go to:
      Apps -> your app -> Configuration

    Set these two URLs and click Save:
      App URL:                 ${indexUrl}
      Allowed redirection URL: ${callbackUrl}

 2) Opening the install page in your browser:
      ${indexUrl}

 3) After approval, the token is written to:
      ${TOKEN_PATH}

 Press Ctrl+C to stop.
=========================================================================
`);

    openInBrowser(indexUrl);
});
