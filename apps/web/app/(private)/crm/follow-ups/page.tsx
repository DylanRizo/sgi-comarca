import type { Metadata } from 'next';

import { FollowUpsView } from '@/components/crm/follow-ups-view';

export const metadata: Metadata = { title: 'Seguimientos' };

export default function CrmFollowUpsPage() {
  return <FollowUpsView />;
}
