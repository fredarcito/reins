import dynamic from 'next/dynamic';

const Chart = dynamic(() => import('@/components/Chart'));

export default function ReportsPage() {
  return <Chart points={[1, 2, 3]} />;
}
