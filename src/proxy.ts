import { createServerClient } from '@supabase/ssr';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { applyAuthCookiesToResponse, refreshSessionCookiesIfNeeded } from '@/modules/auth/server';

/**
 * Next.js 16 Proxy Convention
 * Replaces deprecated middleware.ts
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const isApiRoute = request.nextUrl.pathname.startsWith('/api/');

  if (!isApiRoute) {
    const hasPlacelyCookie = request.cookies.has('placely-access-token') || request.cookies.has('placely-refresh-token');
    const hasSupabaseSsrCookie = request.cookies.getAll().some((c) => c.name.startsWith('sb-') && c.name.includes('auth-token'));

    if (!hasPlacelyCookie && hasSupabaseSsrCookie) {
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const supabaseKey =
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY;

      if (supabaseUrl && supabaseKey) {
        const supabase = createServerClient(supabaseUrl, supabaseKey, {
          cookies: {
            getAll() {
              return request.cookies.getAll();
            },
            setAll(cookiesToSet) {
              cookiesToSet.forEach(({ name, value }) => {
                request.cookies.set(name, value);
              });
              response = NextResponse.next({ request });
              cookiesToSet.forEach(({ name, value, options }) => {
                response.cookies.set(name, value, options);
              });
            },
          },
        });
        await supabase.auth.getUser().catch(() => null);
      }
    }

    if (hasPlacelyCookie) {
      try {
        const authResult = await refreshSessionCookiesIfNeeded(request);
        applyAuthCookiesToResponse(response, { authUser: null, ...authResult });
      } catch {
        // Do not fail page navigation if auth refresh encounters a transient error
      }
    }
  }

  // Security Headers
  response.headers.set('X-Frame-Options', 'SAMEORIGIN');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  let supabaseOrigin = "https://*.supabase.co";
  if (process.env.NEXT_PUBLIC_SUPABASE_URL) {
    try {
      const parsedUrl = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
      if (
        process.env.NODE_ENV !== "production" ||
        (parsedUrl.hostname !== "127.0.0.1" && parsedUrl.hostname !== "localhost")
      ) {
        supabaseOrigin = parsedUrl.origin;
      }
    } catch {
      // Keep fallback pattern if URL is malformed
    }
  }

  const connectSources = [
    "'self'",
    supabaseOrigin,
    ...(process.env.NODE_ENV !== "production" ? ["http://127.0.0.1:54321", "ws://127.0.0.1:*"] : []),
    "https://challenges.cloudflare.com",
    "https://www.googleapis.com",
    "https://api.github.com",
  ].join(" ");

  const imgSources = [
    "'self'",
    "data:",
    "blob:",
    "https://lh3.googleusercontent.com",
    "https://drive.google.com",
    "https://lh3.google.com",
    "https://avatars.githubusercontent.com",
    supabaseOrigin,
  ].join(" ");

  response.headers.set(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://challenges.cloudflare.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      `img-src ${imgSources}`,
      `connect-src ${connectSources}`,
      "frame-src 'self' https://challenges.cloudflare.com https://drive.google.com https://docs.google.com",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'self'",
    ].join('; ')
  );
  response.headers.set('x-middleware-type', 'next-proxy');

  return response;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - static assets (.svg, .png, .jpg, .webp)
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
