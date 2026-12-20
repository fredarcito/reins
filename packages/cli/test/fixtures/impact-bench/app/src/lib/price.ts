import { toCents } from './currency';

export function formatPrice(amount: number): string {
  return `$${(toCents(amount) / 100).toFixed(2)}`;
}
