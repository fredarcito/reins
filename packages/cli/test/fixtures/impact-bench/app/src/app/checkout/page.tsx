import { tax } from '@/features/billing';

export default function CheckoutPage() {
  return <p>Tax: {tax(100)}</p>;
}
