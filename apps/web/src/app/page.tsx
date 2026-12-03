import { MissionControl } from '@/components/MissionControl';
import { getAegisOverview } from '@/lib/live-state';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const initialData = await getAegisOverview();
  return <MissionControl initialData={initialData} />;
}
