import { NextResponse } from 'next/server';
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
  } catch (error: any) {
    console.error('Failed to fetch students from DB:', error);
    return NextResponse.json(
      { error: error.message || 'Database query failed', data: [] },
      { status: 500 }
    );
  }
}
