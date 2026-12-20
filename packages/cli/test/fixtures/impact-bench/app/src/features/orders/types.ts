export type Order = { id: string; total: number };

export interface OrderLine {
  sku: string;
  quantity: number;
}

export const ORDER_STATUSES = ['open', 'paid', 'shipped'] as const;
