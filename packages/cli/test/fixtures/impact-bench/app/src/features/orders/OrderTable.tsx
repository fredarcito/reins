import type { Order } from './types';

export function OrderTable({ orders }: { orders: Order[] }) {
  return <table>{orders.map((order) => <tr key={order.id}><td>{order.total}</td></tr>)}</table>;
}
