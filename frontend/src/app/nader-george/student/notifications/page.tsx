import type { Metadata } from 'next';
import { Notifications } from '../../hall/notifications';

export const metadata: Metadata = { title: 'الإشعارات | نادر جورج' };

export default function NotificationsPage() {
  return <Notifications />;
}
