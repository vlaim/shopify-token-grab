#!/usr/bin/env node

const http = require('http');
const fs = require('fs');
const path = require('path');

const CLIENT_ID = process.env.CLIENT_ID;
const CLIENT_SECRET = process.env.CLIENT_SECRET;
const PORT = Number(process.env.PORT) || 8000;

if (!CLIENT_ID || !CLIENT_SECRET) {
    console.error('Missing CLIENT_ID or CLIENT_SECRET. Copy .env.dist to .env and fill in your Shopify app credentials.');
    process.exit(1);
}
const TOKEN_PATH = path.join(__dirname, 'token.txt');

const DEFAULT_SCOPES = ['read_products', 'read_inventory', 'write_inventory'];

function escapeHtml(s) {
    return String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function publicOrigin(req) {
    const proto = req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http');
    const host = req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`;
    return `${proto}://${host}`;
}

function renderIndex(req, res, query) {
    let shop = (query.shop || '').toString();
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
            <li>The access token will be saved to <code>token.txt</code> in this directory.</li>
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

server.listen(PORT, '127.0.0.1', () => {
    console.log(`Server running on http://127.0.0.1:${PORT}`);
});
