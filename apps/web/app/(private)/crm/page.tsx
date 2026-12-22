import { CustomerDirectoryView } from '@/components/crm/customer-directory-view';

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

export default async function CrmPage({
  searchParams,
}: Readonly<{ searchParams: Promise<{ create?: string; segment?: string }> }>) {
  const params = await searchParams;
  // Only a well-formed id opens the directory on a segment ("Ver fichas").
  const segment =
    params.segment && uuidPattern.test(params.segment)
      ? params.segment.toLowerCase()
      : undefined;
  return (
    <CustomerDirectoryView
      openCreate={params.create === '1'}
      {...(segment ? { initialSegmentId: segment } : {})}
    />
  );
}
