import { CustomerDetailView } from '@/components/crm/customer-detail-view';

export default async function CrmCustomerPage({
  params,
}: Readonly<{ params: Promise<{ id: string }> }>) {
  const { id } = await params;
  return <CustomerDetailView customerId={id} />;
}
