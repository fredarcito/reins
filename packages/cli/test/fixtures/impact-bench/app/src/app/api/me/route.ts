import { getSession } from '@auth/session';

export async function GET() {
  return Response.json(await getSession());
}
