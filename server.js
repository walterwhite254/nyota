const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PORT = Number(process.env.PORT) || 3050;
const ROOT = path.join(__dirname, 'public');
const API_TARGET = (process.env.API_TARGET || 'https://api.nyotafund.work').replace(/\/+$/, '');
const USE_MOCK = process.env.MOCK === '1';
const SUCCESS_DELAY_MS = Number(process.env.SUCCESS_DELAY_MS) || 6000;
const payments = new Map();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 1e6) { reject(new Error('Payload too large')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// ==================== REAL BACKEND PROXY ====================
// The production API only allows the nyotafund.work origins, so local requests
// are forwarded server-side with that Origin and the response is passed back.
async function proxyApi(req, res, url) {
  const target = API_TARGET + url.pathname + url.search;
  const headers = { origin: 'https://nyotafund.work', 'user-agent': 'nyota-fund-clone/1.0' };
  for (const name of ['content-type', 'accept', 'authorization']) {
    if (req.headers[name]) headers[name] = req.headers[name];
  }

  let body;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    try { body = await readRawBody(req); }
    catch (err) { return json(res, 400, { success: false, message: err.message }); }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const upstream = await fetch(target, { method: req.method, headers, body, signal: controller.signal, redirect: 'manual' });
    const data = Buffer.from(await upstream.arrayBuffer());
    res.writeHead(upstream.status, {
      'Content-Type': upstream.headers.get('content-type') || 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(data);
    console.log(`[proxy] ${req.method} ${url.pathname} -> ${upstream.status}`);
  } catch (err) {
    console.error(`[proxy] ${req.method} ${url.pathname} failed: ${err.message}`);
    json(res, 502, { success: false, status: 'failed', message: `Backend unreachable: ${err.message}` });
  } finally {
    clearTimeout(timer);
  }
}

// ==================== OFFLINE MOCK (MOCK=1) ====================
function paymentStatus(payment) {
  if (payment.status !== 'pending') return payment.status;
  if (Date.now() - payment.createdAt >= SUCCESS_DELAY_MS) {
    payment.status = 'success';
    payment.confirmedAt = Date.now();
  }
  return payment.status;
}

async function handleMock(req, res, url) {
  if (req.method === 'POST' && url.pathname === '/api/payment/initiate') {
    let body;
    try { body = JSON.parse((await readRawBody(req)).toString() || '{}'); }
    catch { return json(res, 400, { success: false, message: 'Invalid JSON' }); }
    if (!body.amount || !body.phone_number) {
      return json(res, 400, { success: false, message: 'amount and phone_number are required' });
    }
    const reference = body.reference || `NYOTA_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    payments.set(reference, {
      reference,
      amount: Number(body.amount),
      phone: String(body.phone_number),
      description: body.description || '',
      status: 'pending',
      createdAt: Date.now(),
    });
    console.log(`[mock] ${reference} Ksh ${body.amount} -> ${body.phone_number}`);
    return json(res, 200, { success: true, reference, message: 'STK push sent' });
  }

  if (req.method === 'GET' && url.pathname.startsWith('/api/payment/status/')) {
    const reference = decodeURIComponent(url.pathname.slice('/api/payment/status/'.length));
    const payment = payments.get(reference);
    if (!payment) return json(res, 404, { success: false, status: 'not_found', message: 'Transaction not found' });
    const status = paymentStatus(payment);
    return json(res, 200, {
      status,
      reference,
      amount: payment.amount,
      message: status === 'success' ? 'Payment received' : 'Waiting for confirmation',
    });
  }

  if (req.method === 'GET' && url.pathname === '/api/health') {
    return json(res, 200, { status: 'ok', provider: 'mock', payments: payments.size });
  }

  return json(res, 404, { success: false, message: 'Not found' });
}

// ==================== STATIC FILES ====================
function serveStatic(req, res, url) {
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === '/') pathname = '/index.html';
  const filePath = path.normalize(path.join(ROOT, pathname));
  if (!filePath.startsWith(ROOT + path.sep) && filePath !== ROOT) {
    res.writeHead(403); return res.end('Forbidden');
  }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

  if (url.pathname.startsWith('/api/')) {
    const handler = USE_MOCK ? handleMock : proxyApi;
    handler(req, res, url).catch((err) => json(res, 500, { success: false, message: err.message }));
    return;
  }
  serveStatic(req, res, url);
});

server.listen(PORT, () => {
  console.log(`NYOTA Fund clone running at http://localhost:${PORT}`);
  console.log(USE_MOCK ? `Mock backend (auto-confirm ${SUCCESS_DELAY_MS}ms)` : `Proxying /api -> ${API_TARGET}`);
});
