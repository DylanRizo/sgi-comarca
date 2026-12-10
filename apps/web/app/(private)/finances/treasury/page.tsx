import type { Metadata } from 'next';

import { TreasuryView } from '@/components/finances/treasury-view';

export const metadata: Metadata = { title: 'Tesorería' };

export default function TreasuryPage() {
  return <TreasuryView />;
}
