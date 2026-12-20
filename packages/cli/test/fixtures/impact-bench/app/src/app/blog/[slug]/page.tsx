import { formatDate } from '@/lib/dates';

export default function PostPage() {
  return <time>{formatDate(new Date(0))}</time>;
}
