import { runGuardedApi, type ApiSegments } from './http';
import { handleProductsPost } from './products';
import { handleResearchGet, handleResearchPost } from './research';
import { handleSellersGet, handleSellersPost } from './sellers';
import { handleSystemGet, handleSystemPost } from './system';

async function routeGet(segments: ApiSegments): Promise<Response | null> {
  return (
    (await handleSellersGet(segments)) ??
    (await handleResearchGet(segments)) ??
    (await handleSystemGet(segments))
  );
}

async function routePost(segments: ApiSegments, body: unknown): Promise<Response | null> {
  return (
    (await handleSellersPost(segments, body)) ??
    (await handleResearchPost(segments, body)) ??
    (await handleProductsPost(segments, body)) ??
    (await handleSystemPost(segments, body))
  );
}

export function dispatchApiRequest(req: Request, segments: string[]): Promise<Response> {
  return runGuardedApi(req, segments, { get: routeGet, post: routePost });
}
