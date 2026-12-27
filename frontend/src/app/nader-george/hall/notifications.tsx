'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  StudentLessonLinks,
  studentLessonPath,
} from '@/components/content/StudentLessonLinks';
import { formatCairoDateTime } from '@/lib/cairo-time';
import { studentService } from '@/services/student-service';
import { count, useStudentData } from './data';
import h from './hall.module.css';
import { EmptyShelf, PageTitle, Said } from './kit';
import k from './kit.module.css';
import { Loading, Trouble } from './parts';

const load = () => studentService.getNotifications();
const examPath =
  /^\/student\/exams\/[0-9a-f-]{36}(?:\?attemptId=[0-9a-f-]{36})?$/i;
const when = {
  day: 'numeric',
  month: 'long',
  hour: 'numeric',
  minute: '2-digit',
} as const;

const actionFor = (url?: string | null) =>
  !url
    ? null
    : examPath.test(url)
      ? 'راجع إجاباتك'
      : studentLessonPath.test(url)
        ? 'افتح الحصة'
        : null;

export function Notifications() {
  const { data, error, refetch } = useStudentData(
    'notifications',
    load,
    'notifications'
  );
  const [busy, setBusy] = useState('');
  const [failed, setFailed] = useState(false);
  const unread = data?.filter((item) => !item.isRead).length ?? 0;

  const read = async (id: string) => {
    setBusy(id);
    setFailed(false);
    try {
      await studentService.markNotificationAsRead(id);
      window.dispatchEvent(new Event('notificationsUpdated'));
      await refetch();
    } catch {
      setFailed(true);
    } finally {
      setBusy('');
    }
  };

  return (
    <div className={h.page}>
      <PageTitle title="الإشعارات">
        {unread > 0
          ? `عندك ${count(unread, ['إشعار واحد جديد', 'إشعارين جداد', 'إشعارات جديدة', 'إشعار جديد'])}.`
          : 'أي جديد في حصصك وامتحاناتك بيوصلك هنا.'}
      </PageTitle>
      {!data ? (
        error ? (
          <Trouble onRetry={() => void refetch()}>
            إشعاراتك ماحمّلتش. اتأكد من النت وجرّب تاني.
          </Trouble>
        ) : (
          <Loading label="بنجيب إشعاراتك" />
        )
      ) : data.length === 0 ? (
        <EmptyShelf piece="nav-notifications" title="كله هادي">
          <p>أول ما يحصل جديد هتسمع الرنّة من هنا.</p>
        </EmptyShelf>
      ) : (
        <section aria-label="كل الإشعارات">
          {failed && <Said bad>الإشعار ماتعلّمش عليه. جرّب تاني.</Said>}
          <ul className={k.rows}>
            {data.map((item) => {
              const action = actionFor(item.actionUrl);
              return (
                <li key={item.id} data-new={!item.isRead || undefined}>
                  <div>
                    <h2>
                      <StudentLessonLinks text={item.title} />
                    </h2>
                    <p>
                      <StudentLessonLinks text={item.body} />
                    </p>
                    <time dateTime={item.createdAt}>
                      {formatCairoDateTime(item.createdAt, when)}
                    </time>
                  </div>
                  {(action || !item.isRead) && (
                    <div className={h.actions}>
                      {action && (
                        <Link className={h.cta} href={item.actionUrl!}>
                          {action}
                        </Link>
                      )}
                      {!item.isRead && (
                        <button
                          type="button"
                          className={h.quiet}
                          disabled={busy === item.id}
                          onClick={() => void read(item.id)}
                        >
                          قريته
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
