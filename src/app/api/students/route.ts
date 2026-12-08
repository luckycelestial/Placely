import { NextResponse } from 'next/server';
import { handleApiError } from '@/shared/errors/api-error';
import { getAuthenticatedUser } from '@/modules/auth/server';
import { listStudentDirectory } from '@/modules/students/server';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  try {
    const authUser = await getAuthenticatedUser(req);
    if (!authUser || (authUser.role !== 'admin' && authUser.role !== 'staff')) {
      return NextResponse.json(
        { error: 'Forbidden: Admin authorization required to query student directory.' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const limit = Math.min(parseInt(searchParams.get('limit') || '30', 10), 100);
    const data = await listStudentDirectory(limit);

    return NextResponse.json({ success: true, data });
  } catch (error: unknown) {
    return handleApiError(error, 'Students Directory Error', { data: [] });
  }
}
