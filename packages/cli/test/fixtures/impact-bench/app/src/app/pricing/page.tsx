import { formatPrice } from '@/lib/price';

export default function PricingPage() {
  return <p>Pro plan: {formatPrice(19.995)}</p>;
}
