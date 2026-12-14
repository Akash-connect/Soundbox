import { isAdminAuthenticated } from '@/lib/adminAuth';
import { getAdminDashboardSnapshot, type AdminDashboardSnapshot } from '@/lib/adminData';
import { AdminShell } from '@/components/admin/AdminShell';

export const dynamic = 'force-dynamic';

export default async function AdminPage() {
  const authenticated = await isAdminAuthenticated();
  let initialSnapshot: AdminDashboardSnapshot | null = null;
  let initialError: string | null = null;

  if (authenticated) {
    try {
      initialSnapshot = await getAdminDashboardSnapshot();
    } catch (err: unknown) {
      initialError =
        err instanceof Error ? err.message : 'Failed to connect to PostgreSQL database.';
    }
  }

  return (
    <AdminShell
      initialAuthenticated={authenticated}
      initialSnapshot={initialSnapshot}
      initialError={initialError}
    />
  );
}
