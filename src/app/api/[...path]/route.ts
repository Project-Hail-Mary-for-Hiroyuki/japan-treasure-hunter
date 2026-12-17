import { dispatchApiRequest } from '@/server/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ path: string[] }> };

async function handle(req: Request, context: Context) {
  const { path: segments } = await context.params;
  return dispatchApiRequest(req, segments);
}

export const GET = handle;
export const POST = handle;
