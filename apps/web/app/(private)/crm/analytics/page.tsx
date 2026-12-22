import type { Metadata } from 'next';

import { CrmAnalyticsView } from '@/components/crm/crm-analytics-view';

export const metadata: Metadata = { title: 'Analítica comercial' };

export default function CrmAnalyticsPage() {
  return <CrmAnalyticsView />;
}
