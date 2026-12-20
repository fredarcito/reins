import { parseDate } from '@/lib/dates';

export async function POST(request: Request) {
  const body = await request.json();
  return Response.json({ at: parseDate(body.at).getTime() });
}
