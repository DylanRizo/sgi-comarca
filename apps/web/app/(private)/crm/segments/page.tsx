import type { Metadata } from 'next';

import { SegmentsView } from '@/components/crm/segments-view';

export const metadata: Metadata = { title: 'Segmentos' };

export default function CrmSegmentsPage() {
  return <SegmentsView />;
}
