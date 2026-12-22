import { CustomerDirectoryView } from '@/components/crm/customer-directory-view';

export default async function CrmPage({
  searchParams,
}: Readonly<{ searchParams: Promise<{ create?: string }> }>) {
  return (
    <CustomerDirectoryView openCreate={(await searchParams).create === '1'} />
  );
}
