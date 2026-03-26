/**
 * know.imbila.ai — Cloudflare Worker
 * Handles: auth (magic codes via Resend), session management, content gating, API
 */

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;

    // ── API Routes ──
    if (path.startsWith('/api/')) {
      // CORS headers for API
      if (request.method === 'OPTIONS') {
        return corsResponse(new Response(null, { status: 204 }));
      }

      let response;
      try {
        if (path === '/api/auth/request-code' && request.method === 'POST') {
          response = await handleRequestCode(request, env);
        } else if (path === '/api/auth/verify-code' && request.method === 'POST') {
          response = await handleVerifyCode(request, env);
        } else if (path === '/api/auth/session' && request.method === 'GET') {
          response = await handleSession(request, env);
        } else if (path === '/api/content' && request.method === 'GET') {
          response = await handleContentList(request, env);
        } else if (path.startsWith('/api/content/') && request.method === 'GET') {
          response = await handleContentItem(request, env, path);
        } else if (path === '/api/search' && request.method === 'GET') {
          response = await handleSearch(request, env, url);
        } else {
          response = jsonResponse({ error: 'Not found' }, 404);
        }
      } catch (err) {
        response = jsonResponse({ error: 'Internal server error' }, 500);
      }

      return corsResponse(response);
    }

    // ── Pass through to Cloudflare Pages for static content ──
    return fetch(request);
  },
};

// ══════════════════════════════════════════
// AUTH: Request magic code
// ══════════════════════════════════════════
async function handleRequestCode(request, env) {
  const { email } = await request.json();

  if (!email || !isValidEmail(email)) {
    return jsonResponse({ error: 'Valid email address required.' }, 400);
  }

  const normEmail = email.toLowerCase().trim();

  // Rate limit: max 3 requests per email per hour
  const rateKey = `rate:${normEmail}`;
  const rateCount = parseInt(await env.RATE_LIMITS.get(rateKey) || '0');
  if (rateCount >= 3) {
    return jsonResponse({ error: 'Too many requests. Please try again later.' }, 429);
  }

  // Generate 6-digit code
  const code = generateCode();

  // Store code in KV with 10-minute TTL
  await env.AUTH_CODES.put(`code:${normEmail}`, code, { expirationTtl: 600 });

  // Update rate limit counter
  await env.RATE_LIMITS.put(rateKey, String(rateCount + 1), { expirationTtl: 3600 });

  // Send email via Resend
  try {
    await sendCodeEmail(env, normEmail, code);
  } catch (err) {
    console.error('Resend error:', err);
    return jsonResponse({ error: 'Failed to send email. Please try again.' }, 500);
  }

  return jsonResponse({ ok: true, message: 'Code sent to your email.' });
}

// ══════════════════════════════════════════
// AUTH: Verify code and issue JWT
// ══════════════════════════════════════════
async function handleVerifyCode(request, env) {
  const { email, code } = await request.json();
  const normEmail = (email || '').toLowerCase().trim();

  if (!normEmail || !code) {
    return jsonResponse({ error: 'Email and code required.' }, 400);
  }

  // Retrieve stored code
  const storedCode = await env.AUTH_CODES.get(`code:${normEmail}`);
  if (!storedCode || storedCode !== code.trim()) {
    return jsonResponse({ error: 'Invalid or expired code.' }, 401);
  }

  // Delete used code
  await env.AUTH_CODES.delete(`code:${normEmail}`);

  // Create JWT
  const token = await createJWT(env, {
    sub: normEmail,
    tier: 'email',
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + (30 * 24 * 60 * 60), // 30 days
    iss: 'know.imbila.ai',
  });

  // Log lead capture
  try {
    await logLead(env, normEmail, request);
  } catch (e) {
    // Non-blocking — don't fail auth if logging fails
    console.error('Lead log error:', e);
  }

  // Set cookie and respond
  const response = jsonResponse({ ok: true, authenticated: true, tier: 'email' });
  response.headers.set('Set-Cookie',
    `know_session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${30 * 24 * 60 * 60}`
  );

  return response;
}

// ══════════════════════════════════════════
// AUTH: Session check
// ══════════════════════════════════════════
async function handleSession(request, env) {
  const token = getCookie(request, 'know_session');
  if (!token) {
    return jsonResponse({ authenticated: false });
  }

  try {
    const payload = await verifyJWT(env, token);
    return jsonResponse({
      authenticated: true,
      email: payload.sub,
      tier: payload.tier,
    });
  } catch (e) {
    return jsonResponse({ authenticated: false });
  }
}

// ══════════════════════════════════════════
// CONTENT API: List
// ══════════════════════════════════════════
async function handleContentList(request, env) {
  // Serve the pre-built JSON index from Pages
  const indexUrl = new URL('/index.json', request.url);
  const res = await fetch(indexUrl.toString());
  if (!res.ok) {
    return jsonResponse({ error: 'Content index not available' }, 502);
  }
  const data = await res.json();
  return jsonResponse(data);
}

// ══════════════════════════════════════════
// CONTENT API: Single item
// ══════════════════════════════════════════
async function handleContentItem(request, env, path) {
  // Extract slug from /api/content/:type/:slug or /api/content/:slug
  const slug = path.replace('/api/content/', '');
  const contentUrl = new URL(`/${slug}/index.json`, request.url);
  const res = await fetch(contentUrl.toString());

  if (!res.ok) {
    return jsonResponse({ error: 'Content not found' }, 404);
  }

  const content = await res.json();

  // Check auth for gated content
  const token = getCookie(request, 'know_session');
  let userTier = 'free';
  if (token) {
    try {
      const payload = await verifyJWT(env, token);
      userTier = payload.tier || 'email';
    } catch (e) {
      // Invalid token, treat as free
    }
  }

  // Filter gated sections based on user tier
  const tiers = { free: 0, email: 1, paid: 2 };
  const userLevel = tiers[userTier] || 0;
  const contentTier = content.access_tier || 'free';
  const contentLevel = tiers[contentTier] || 0;

  if (userLevel < contentLevel && content.sections) {
    // Return only preview sections
    const previewCount = content.preview_sections || 1;
    content.sections = content.sections.slice(0, previewCount);
    content.gated = true;
    content.gated_message = 'Authenticate to access the full content.';
  }

  return jsonResponse(content);
}

// ══════════════════════════════════════════
// SEARCH API
// ══════════════════════════════════════════
async function handleSearch(request, env, url) {
  const query = (url.searchParams.get('q') || '').toLowerCase().trim();
  if (!query || query.length < 2) {
    return jsonResponse({ results: [], query });
  }

  // Fetch search index from Pages
  const indexUrl = new URL('/search-index.json', request.url);
  const res = await fetch(indexUrl.toString());
  if (!res.ok) {
    return jsonResponse({ results: [], query, error: 'Search index unavailable' });
  }

  const index = await res.json();
  const results = index.filter(item =>
    item.title.toLowerCase().includes(query) ||
    item.description.toLowerCase().includes(query) ||
    (item.topics || []).some(t => t.toLowerCase().includes(query))
  ).slice(0, 20);

  return jsonResponse({ results, query, total: results.length });
}

// ══════════════════════════════════════════
// HELPERS
// ══════════════════════════════════════════

function generateCode() {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(arr[0] % 1000000).padStart(6, '0');
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function getCookie(request, name) {
  const cookies = request.headers.get('Cookie') || '';
  const match = cookies.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
  return match ? match[1] : null;
}

// ── JWT (using Web Crypto API available in Workers) ──
async function createJWT(env, payload) {
  const header = { alg: 'HS256', typ: 'JWT' };
  const enc = new TextEncoder();

  const headerB64 = btoa(JSON.stringify(header)).replace(/=/g, '');
  const payloadB64 = btoa(JSON.stringify(payload)).replace(/=/g, '');
  const unsigned = `${headerB64}.${payloadB64}`;

  const key = await crypto.subtle.importKey(
    'raw', enc.encode(env.JWT_SECRET),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );

  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(unsigned));
  const sigB64 = btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');

  return `${unsigned}.${sigB64}`;
}

async function verifyJWT(env, token) {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Invalid token');

  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw', enc.encode(env.JWT_SECRET),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']
  );

  const unsigned = `${parts[0]}.${parts[1]}`;
  const sigStr = atob(parts[2].replace(/-/g, '+').replace(/_/g, '/'));
  const sig = new Uint8Array(sigStr.length);
  for (let i = 0; i < sigStr.length; i++) sig[i] = sigStr.charCodeAt(i);

  const valid = await crypto.subtle.verify('HMAC', key, sig, enc.encode(unsigned));
  if (!valid) throw new Error('Invalid signature');

  const payload = JSON.parse(atob(parts[1]));
  if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) {
    throw new Error('Token expired');
  }

  return payload;
}

// ── Resend email ──
async function sendCodeEmail(env, email, code) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: 'Imbila Know <know@imbila.ai>',
      to: [email],
      subject: `Your access code: ${code}`,
      html: `
        <div style="font-family: -apple-system, sans-serif; max-width: 480px; margin: 0 auto; padding: 2rem;">
          <div style="margin-bottom: 1.5rem;">
            <strong style="color: #1B2A4A; font-size: 1.2rem;">Imbila Know</strong>
          </div>
          <p style="color: #333; line-height: 1.6;">Your access code is:</p>
          <div style="background: #F4F1DE; padding: 1rem; border-radius: 6px; text-align: center; margin: 1rem 0;">
            <span style="font-size: 2rem; font-weight: 700; color: #1B2A4A; letter-spacing: 0.3rem;">${code}</span>
          </div>
          <p style="color: #6C757D; font-size: 0.9rem; line-height: 1.5;">
            This code expires in 10 minutes. Enter it on the site to unlock full access to the Imbila technical library.
          </p>
          <hr style="border: none; border-top: 1px solid #E9ECEF; margin: 1.5rem 0;">
          <p style="color: #999; font-size: 0.8rem;">
            <a href="https://know.imbila.ai" style="color: #2A9D8F;">know.imbila.ai</a> — Free technical manuals and reports for SA technology leaders.
          </p>
        </div>
      `,
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Resend API error: ${res.status} - ${err}`);
  }
}

// ── Lead logging ──
async function logLead(env, email, request) {
  const leadData = {
    email,
    timestamp: new Date().toISOString(),
    page: request.headers.get('Referer') || '',
    userAgent: request.headers.get('User-Agent') || '',
    country: request.cf?.country || '',
    city: request.cf?.city || '',
  };

  // Store in KV (simple approach; migrate to D1 for queries later)
  const key = `lead:${email}`;
  const existing = await env.SESSIONS.get(key, 'json');
  if (existing) {
    existing.visits = (existing.visits || 0) + 1;
    existing.lastSeen = leadData.timestamp;
    existing.pages = [...new Set([...(existing.pages || []), leadData.page])];
    await env.SESSIONS.put(key, JSON.stringify(existing));
  } else {
    await env.SESSIONS.put(key, JSON.stringify({
      ...leadData,
      visits: 1,
      pages: [leadData.page],
      firstSeen: leadData.timestamp,
      lastSeen: leadData.timestamp,
    }));
  }
}

// ── Response helpers ──
function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function corsResponse(response) {
  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin', 'https://know.imbila.ai');
  headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Content-Type');
  headers.set('Access-Control-Allow-Credentials', 'true');
  return new Response(response.body, { status: response.status, headers });
}
