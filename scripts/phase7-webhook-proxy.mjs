import http from 'node:http';

const upstream = process.env.LOGIFLOW_WEBHOOK_UPSTREAM || 'http://127.0.0.1:3006';
const port = Number(process.env.LOGIFLOW_WEBHOOK_PROXY_PORT || 3007);
const path = '/api/billing/razorpay/webhook';

http.createServer(async (request, response) => {
  if (request.method !== 'POST' || request.url !== path) {
    response.writeHead(404);
    response.end();
    return;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 128_000) {
      response.writeHead(413);
      response.end();
      return;
    }
    chunks.push(chunk);
  }
  try {
    const result = await fetch(`${upstream}${path}`, {
      method: 'POST',
      headers: {
        'content-type': request.headers['content-type'] || 'application/json',
        'x-razorpay-signature': request.headers['x-razorpay-signature'] || '',
        'x-razorpay-event-id': request.headers['x-razorpay-event-id'] || '',
      },
      body: Buffer.concat(chunks),
      signal: AbortSignal.timeout(15_000),
    });
    response.writeHead(result.status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    response.end(Buffer.from(await result.arrayBuffer()));
  } catch {
    response.writeHead(502);
    response.end();
  }
}).listen(port, '127.0.0.1', () => {
  process.stdout.write(`Webhook-only proxy listening on 127.0.0.1:${port}\n`);
});
