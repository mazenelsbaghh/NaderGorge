'use client';

import { isAxiosError } from 'axios';
import Image from 'next/image';
import { useState, type FormEvent } from 'react';
import { AVATAR_LIST } from '@/data/avatars';
import { useStudentTheme } from '@/hooks/useStudentTheme';
import {
  getEducationStageLabel,
  getGradeLevelLabel,
  getStudyTrackLabel,
  GRADES_BY_STAGE,
  requiresTrack,
  STAGE_OPTIONS,
  TRACKS_BY_GRADE,
  type EducationStage,
} from '@/lib/academic-labels';
import {
  studentService,
  type StudentProfileDto,
} from '@/services/student-service';
import { useAuthStore } from '@/stores/auth-store';
import { useStudentData } from './data';
import h from './hall.module.css';
import { Choices, Field, PageTitle, Said, Select, Treasure } from './kit';
import k from './kit.module.css';
import { Gilding, Loading, Trouble } from './parts';

const load = () => studentService.getProfile();
const tabs = [
  ['details', 'بياناتك'],
  ['picture', 'صورتك'],
] as const;

/** The golden mask stands in for a picture that is not chosen or does not load. */
function Portrait({ src, size }: { src?: string; size: number }) {
  const [missing, setMissing] = useState(false);
  return (
    <span className={k.portrait}>
      {src && !missing ? (
        <Image
          src={src}
          alt=""
          width={size}
          height={size}
          unoptimized
          onError={() => setMissing(true)}
        />
      ) : (
        <Treasure name="nav-profile" size={size} />
      )}
    </span>
  );
}

/** The student's pass to the museum. */
function Pass({ profile }: { profile: StudentProfileDto }) {
  const slug = useAuthStore((state) => state.user?.avatarSlug);
  const picture = AVATAR_LIST.find((avatar) => avatar.slug === slug);
  const facts = [
    ['المرحلة', getEducationStageLabel(profile.educationStage)],
    ['الصف', getGradeLevelLabel(profile.gradeLevel)],
    ['الشعبة', profile.studyTrack && getStudyTrackLabel(profile.studyTrack)],
    [
      'المحافظة',
      [profile.governorate, profile.district].filter(Boolean).join('، '),
    ],
    ['تاريخ الميلاد', profile.dateOfBirth],
  ].filter(([, value]) => value);
  return (
    <section className={k.pass} aria-label="كارنيه المتحف">
      <Portrait key={slug} src={picture?.imageUrl} size={120} />
      <h2>{profile.fullName}</h2>
      <p dir="ltr">{profile.phoneNumber}</p>
      <dl>
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className={k.devices}>
        <p>
          الأجهزة المفتوحة: {profile.deviceCount} من {profile.maxDevices}
        </p>
        <Gilding
          percent={Math.min(
            100,
            Math.round(
              (profile.deviceCount / Math.max(1, profile.maxDevices)) * 100
            )
          )}
          label="الأجهزة المستعملة"
        />
        <small>عايز تغيّر جهازك؟ كلّم الدعم.</small>
      </div>
    </section>
  );
}

function Details({
  profile,
  onSaved,
}: {
  profile: StudentProfileDto;
  onSaved: () => Promise<unknown>;
}) {
  const [stage, setStage] = useState(profile.educationStage || '');
  const [grade, setGrade] = useState(profile.gradeLevel || '');
  const [track, setTrack] = useState(profile.studyTrack || '');
  const [saving, setSaving] = useState(false);
  const [said, setSaid] = useState<{ bad?: boolean; text: string } | null>(
    null
  );
  const tracks = TRACKS_BY_GRADE[grade] ?? [];
  const groups = GRADES_BY_STAGE[stage as EducationStage] ?? [];
  // Older accounts hold grade names that are no longer offered.
  const retired =
    grade &&
    !groups.some(({ grades }) => grades.some(({ value }) => value === grade));

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? '').trim();
    setSaving(true);
    setSaid(null);
    try {
      await studentService.updateProfile({
        fullName: text('fullName'),
        address: text('address'),
        secondaryPhone: text('secondaryPhone') || null,
        parentPhone: text('parentPhone') || null,
        secondaryParentPhone: text('secondaryParentPhone') || null,
        motherPhone: text('motherPhone') || null,
        schoolName: text('schoolName') || null,
        educationStage: stage,
        gradeLevel: grade,
        studyTrack: track || null,
      });
      setSaid({ text: 'بياناتك اتحفظت.' });
      await onSaved();
    } catch (error) {
      const message =
        isAxiosError<{ message?: string }>(error) &&
        error.response?.data?.message;
      setSaid({ bad: true, text: message || 'بياناتك ماتحفظتش. جرّب تاني.' });
    } finally {
      setSaving(false);
    }
  };

  const phone = (label: string, name: keyof StudentProfileDto) => (
    <Field
      label={label}
      name={name}
      type="tel"
      inputMode="numeric"
      dir="ltr"
      defaultValue={(profile[name] as string | null) ?? ''}
    />
  );
  return (
    <form className={k.form} onSubmit={save}>
      <fieldset>
        <legend>إنت</legend>
        <Field
          label="اسمك بالكامل"
          name="fullName"
          required
          minLength={2}
          autoComplete="name"
          defaultValue={profile.fullName}
          hint="رقم موبايلك مابيتغيرش من هنا عشان حسابك يفضل في أمان."
        />
        <Field
          label="العنوان بالتفصيل"
          name="address"
          required
          autoComplete="street-address"
          defaultValue={profile.address}
        />
        {phone('رقم تاني ليك', 'secondaryPhone')}
      </fieldset>
      <fieldset>
        <legend>دراستك</legend>
        <Select
          label="المرحلة"
          required
          value={stage}
          onChange={(event) => {
            setStage(event.target.value);
            setGrade('');
            setTrack('');
          }}
        >
          <option value="" disabled>
            اختار المرحلة
          </option>
          {STAGE_OPTIONS.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
        <Select
          label="الصف"
          required
          disabled={!stage}
          value={grade}
          onChange={(event) => {
            setGrade(event.target.value);
            setTrack('');
          }}
        >
          <option value="" disabled>
            اختار الصف
          </option>
          {retired && (
            <option value={grade}>{getGradeLevelLabel(grade)}</option>
          )}
          {groups.map(({ groupLabel, grades }, index) => (
            <optgroup
              key={index}
              label={groupLabel || getEducationStageLabel(stage)}
            >
              {grades.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
        {requiresTrack(grade) && (
          <Select
            label="الشعبة"
            required
            value={track}
            onChange={(event) => setTrack(event.target.value)}
          >
            <option value="" disabled>
              اختار الشعبة
            </option>
            {tracks.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        )}
        <Field
          label="المدرسة"
          name="schoolName"
          defaultValue={profile.schoolName ?? ''}
        />
      </fieldset>
      <fieldset>
        <legend>أهلك</legend>
        {phone('موبايل الأب', 'parentPhone')}
        {phone('موبايل الأم', 'motherPhone')}
        {phone('رقم تاني لولي الأمر', 'secondaryParentPhone')}
      </fieldset>
      {said && <Said bad={said.bad}>{said.text}</Said>}
      <button type="submit" className={h.cta} disabled={saving}>
        {saving ? 'بنحفظ…' : 'احفظ بياناتك'}
      </button>
    </form>
  );
}

function Pictures() {
  const slug = useAuthStore((state) => state.user?.avatarSlug);
  const { updateAvatar, isReady, isSavingPreferences } = useStudentTheme();
  const [failed, setFailed] = useState(false);
  const chosen = AVATAR_LIST.find((avatar) => avatar.slug === slug);
  return (
    <div className={k.form}>
      <p>اختار الشخصية اللي تظهر على الكارنيه.</p>
      {failed && <Said bad>الصورة ماتحفظتش. جرّب تاني.</Said>}
      <ul className={k.portraits}>
        {AVATAR_LIST.map((avatar) => (
          <li key={avatar.slug}>
            <button
              type="button"
              aria-pressed={avatar.slug === slug}
              disabled={!isReady || isSavingPreferences}
              onClick={() => {
                setFailed(false);
                void updateAvatar(avatar.slug).catch(() => setFailed(true));
              }}
            >
              <Portrait src={avatar.imageUrl} size={84} />
              {avatar.name}
            </button>
          </li>
        ))}
      </ul>
      {chosen && <p role="status">{chosen.info}</p>}
    </div>
  );
}

export function Profile() {
  const { data, error, refetch } = useStudentData('profile', load);
  const [tab, setTab] = useState<(typeof tabs)[number][0]>('details');
  return (
    <div className={h.page}>
      <PageTitle title="الملف الشخصي" />
      {!data ? (
        error ? (
          <Trouble onRetry={() => void refetch()}>
            بياناتك ماحمّلتش. جرّب تاني.
          </Trouble>
        ) : (
          <Loading label="بنجيب بياناتك" />
        )
      ) : (
        <div className={k.desk}>
          <Pass profile={data} />
          <div>
            <Choices
              label="اعرض"
              options={tabs}
              value={tab}
              onChange={setTab}
            />
            {tab === 'details' ? (
              <Details profile={data} onSaved={refetch} />
            ) : (
              <Pictures />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
