import { getSession } from '@/lib/auth/session';

export default async function AccountPage() {
  const session = await getSession();
  return <p>{session?.userId}</p>;
}
