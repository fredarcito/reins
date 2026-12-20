import { type OrderLine } from './types';

export function OrderLineRow({ line }: { line: OrderLine }) {
  return <tr><td>{line.sku}</td><td>{line.quantity}</td></tr>;
}
