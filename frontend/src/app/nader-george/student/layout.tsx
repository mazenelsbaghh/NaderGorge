import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { ruqaa } from '../font';
import h from '../hall/hall.module.css';
import { StudentSite } from '../hall/shell';
import skin from '../hall/skin.module.css';

export const metadata: Metadata = {
  title: 'متحفك | نادر جورج',
  description: 'حصصك وواجباتك وامتحاناتك مع الأستاذ نادر جورج.',
};

export default function NaderStudentLayout({ children }: { children: ReactNode }) {
  return (
    <div className={`${h.site} ${ruqaa.variable}`} dir="rtl">
      <span className={skin.skin} hidden />
      <StudentSite>{children}</StudentSite>
    </div>
  );
}
