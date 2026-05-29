'use client';

import { NotificationsList } from '@/components/notifications/notifications-list';
import { usePageTitle } from '@/components/shell/PageHeaderContext';

export default function NotificationsPage() {
  usePageTitle('Notifications');
  return (
    <main className="container max-w-2xl py-6 md:py-10">
      <NotificationsList />
    </main>
  );
}
