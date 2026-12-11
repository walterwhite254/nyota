const API_TARGET = 'https://api.nyotafund.work';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      const headers = new Headers(request.headers);
      headers.set('origin', 'https://nyotafund.work');
      headers.delete('host');

      const init = { method: request.method, headers, redirect: 'manual' };
      if (request.method !== 'GET' && request.method !== 'HEAD') init.body = request.body;

      const upstream = await fetch(API_TARGET + url.pathname + url.search, init);
      const out = new Headers(upstream.headers);
      out.set('access-control-allow-origin', '*');
      out.set('cache-control', 'no-store');
      return new Response(upstream.body, { status: upstream.status, headers: out });
    }

    return env.ASSETS.fetch(request);
  },
};
