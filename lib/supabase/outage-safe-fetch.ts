type Fetch = typeof fetch;

// Supabase's auth library deletes the saved login when a token refresh fails
// with an error it does not classify as temporary. It only knows a fixed list
// of 5xx codes (502-504, 520-524, 530), so a Cloudflare 526 page during an
// Auth outage (2026-12-09) logged every user out. Reporting any auth 5xx as
// 503 makes the library keep the session and retry later instead.
export function outageSafeFetch(baseFetch?: Fetch): Fetch {
  return async (input, init) => {
    const response = await (baseFetch ?? fetch)(input, init);
    if (response.status < 500 || response.status === 503) return response;

    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!url.includes('/auth/v1/')) return response;

    return new Response(response.body, {
      status: 503,
      statusText: 'Service Unavailable',
      headers: response.headers,
    });
  };
}
