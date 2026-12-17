import type { Metadata } from 'next';

import { WaitlistView } from '@/components/crm/waitlist-view';

export const metadata: Metadata = { title: 'Lista de espera' };

export default function CrmWaitlistPage() {
  return <WaitlistView />;
}
