'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PurchaseContentModal } from '@/components/balance/PurchaseContentModal';
import { getGradeLevelLabel } from '@/lib/academic-labels';
import type { PublicExamProductDto } from '@/services/admin-sales-service';
import { publicExamsService } from '@/services/public-exams-service';
import { useStudentData } from './data';
import h from './hall.module.css';
import { Choices, EmptyShelf, PageTitle, Treasure } from './kit';
import { Ticket } from './moments';
import { Loading, Trouble } from './parts';

const load = () => publicExamsService.list();
const hrefOf = (exam: PublicExamProductDto) =>
  `/student/exams/${exam.examId}?from=public-exams`;

function Exam({
  exam,
  onBuy,
}: {
  exam: PublicExamProductDto;
  onBuy: () => void;
}) {
  const open = exam.hasAccess ?? !exam.isPaid;
  const done = exam.hasCompletedAttempt === true;
  const about = [
    exam.gradeLevel && getGradeLevelLabel(exam.gradeLevel),
    done
      ? 'حليته'
      : open
        ? exam.isPaid
          ? 'مفتوح ليك'
          : 'مجاني'
        : `${exam.price} جنيه`,
  ];
  const ticket = (
    <>
      <Treasure name={done ? 'nav-grades' : 'nav-exams'} size={60} />
      <span>
        <strong>{exam.examTitle}</strong>
        <span>{about.filter(Boolean).join(' · ')}</span>
      </span>
      <b data-quiet={done || undefined}>
        {done ? 'شوف نتيجتك' : open ? 'ادخل الامتحان' : 'اشتري'}
      </b>
    </>
  );
  return (
    <li>
      {open ? (
        <Ticket href={hrefOf(exam)}>{ticket}</Ticket>
      ) : (
        <button type="button" onClick={onBuy}>
          {ticket}
        </button>
      )}
    </li>
  );
}

export function Exams() {
  const router = useRouter();
  const { data, error, refetch } = useStudentData(
    'public-exams',
    load,
    'public-exams'
  );
  const [grade, setGrade] = useState('all');
  const [buying, setBuying] = useState<PublicExamProductDto | null>(null);
  const grades = [
    ...new Set(
      data?.map((exam) => exam.gradeLevel).filter((value) => value != null)
    ),
  ];
  const shown = data?.filter(
    (exam) => grade === 'all' || exam.gradeLevel === grade
  );
  return (
    <div className={h.page}>
      <PageTitle title="امتحاناتي">
        امتحانات مستر نادر اللي برّه الحصص.
      </PageTitle>
      {!shown ? (
        error ? (
          <Trouble onRetry={() => void refetch()}>
            الامتحانات ماحمّلتش. جرّب تاني.
          </Trouble>
        ) : (
          <Loading label="بنجهّز الامتحانات" />
        )
      ) : shown.length === 0 ? (
        <EmptyShelf piece="nav-exams" title="مفيش امتحانات لصفّك دلوقتي">
          <p>أول ما ينزل امتحان جديد هتلاقيه هنا. امتحانات الحصص جوه كل حصة.</p>
          <Link className={h.cta} href="/student/lessons">
            روح لدروسك
          </Link>
        </EmptyShelf>
      ) : (
        <section aria-label="الامتحانات">
          {grades.length > 1 && (
            <Choices
              label="الصف"
              value={grade}
              onChange={setGrade}
              options={[
                ['all', 'كل الصفوف'],
                ...grades.map(
                  (value) => [value, getGradeLevelLabel(value)] as const
                ),
              ]}
            />
          )}
          <ul className={h.duties}>
            {shown.map((exam) => (
              <Exam key={exam.id} exam={exam} onBuy={() => setBuying(exam)} />
            ))}
          </ul>
        </section>
      )}
      {buying && (
        <PurchaseContentModal
          isOpen
          onClose={() => setBuying(null)}
          onPurchaseSuccess={async () => {
            await refetch();
            router.push(hrefOf(buying));
          }}
          contentType="Exam"
          contentId={buying.id}
          contentName={buying.examTitle}
          price={buying.price}
        />
      )}
    </div>
  );
}
