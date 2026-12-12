import { getSession, requireSession } from './app-auth';
import { HttpError } from './http';
export async function publicationSession(request: Request, required = false, write = false) {
  const session = required ? await requireSession(request, write) : await getSession(request);
  const expected = request.headers.get('x-account-id');
  if (expected && expected !== session?.user.id) throw new HttpError('Account changed. Refresh your session.',401);
  return session;
}
export const publicationHeaders = { 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff' };
