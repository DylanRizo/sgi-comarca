import type { Metadata } from 'next';

import { PipelineBoardView } from '@/components/crm/pipeline-board-view';

export const metadata: Metadata = { title: 'Embudo' };

export default function CrmPipelinePage() {
  return <PipelineBoardView />;
}
