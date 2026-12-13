import { NextRequest, NextResponse } from 'next/server';
import { AUTH_COOKIE_NAME, verifyAuthToken } from '@/lib/jwt';

const PROTECTED_PAGE_PREFIXES = [
  '/dashboard',
  '/home',
  '/create',
  '/creator',
  '/host',
  '/profile',
  '/settings',
];
const PROTECTED_API_PREFIXES = [
  '/api/quizzes',
  '/api/ai',
  '/api/sessions',
  '/api/reports',
];

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  const isProtectedApi = PROTECTED_API_PREFIXES.some((prefix) =>
    pathname.startsWith(prefix)
  );
  const isProtectedPage = PROTECTED_PAGE_PREFIXES.some((prefix) =>
    pathname.startsWith(prefix)
  );

  if (!isProtectedApi && !isProtectedPage) {
    return NextResponse.next();
  }

  const token = req.cookies.get(AUTH_COOKIE_NAME)?.value;
  const user = token ? await verifyAuthToken(token) : null;

  if (!user) {
    if (isProtectedApi) {
      return NextResponse.json(
        { error: 'Authentication required. Please sign in with email OTP.' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    const loginUrl = new URL('/login', req.url);
    loginUrl.searchParams.set('next', pathname);
    const redirectRes = NextResponse.redirect(loginUrl);
    redirectRes.headers.set('Cache-Control', 'no-store, must-revalidate');
    return redirectRes;
  }

  const res = NextResponse.next();
  res.headers.set('Cache-Control', 'no-store, must-revalidate');
  return res;
}

export const config = {
  matcher: [
    '/dashboard/:path*',
    '/home/:path*',
    '/create/:path*',
    '/creator/:path*',
    '/host/:path*',
    '/profile/:path*',
    '/settings/:path*',
    '/api/quizzes/:path*',
    '/api/ai/:path*',
    '/api/sessions/:path*',
    '/api/reports/:path*',
  ],
};
