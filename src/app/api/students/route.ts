import { NextResponse } from 'next/server';
import { handleApiError } from '@/shared/errors/api-error';
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from '@/shared/security/rate-limit';
import {
  applyAuthCookiesToResponse,
  resolveRequestAuth,
  type ResolvedRequestAuth,
} from '@/modules/auth/server';
import { listStudentDirectory } from '@/modules/students/server';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  let authResult: ResolvedRequestAuth | null = null;
  try {
    const rl = checkRateLimit({ key: `students-dir:${getClientIp(req)}`, limit: 60, windowMs: 60_000 });
    if (!rl.allowed) return rateLimitExceededResponse(rl.retryAfterSeconds, { data: [] });

    authResult = await resolveRequestAuth(req);
    const { authUser } = authResult;
    if (!authUser || (authUser.role !== 'admin' && authUser.role !== 'staff')) {
      return applyAuthCookiesToResponse(
        NextResponse.json(
          { error: 'Forbidden: Admin authorization required to query student directory.' },
          { status: 403 }
        ),
        authResult
      );
    }

    const { searchParams } = new URL(req.url);
    const parsedLimit = Number.parseInt(searchParams.get('limit') || '30', 10);
    const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(parsedLimit, 100)) : 30;
    const data = await listStudentDirectory(limit);

    return applyAuthCookiesToResponse(NextResponse.json({ success: true, data }), authResult);
  } catch (error: unknown) {
    const res = handleApiError(error, 'Students Directory Error', { data: [] });
    return authResult ? applyAuthCookiesToResponse(res, authResult) : res;
  }
}
