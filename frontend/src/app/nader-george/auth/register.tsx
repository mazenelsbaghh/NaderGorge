'use client';

import Image from 'next/image';
import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';
import { ArrowRight, Eye, EyeOff } from 'lucide-react';
import {
  EGYPTIAN_GOVERNORATES,
  normalizeFormData,
  useRegistration,
  type RegistrationFormState,
} from '@/components/forms/use-registration';
import { ARAB_NATIONALITIES } from '@/data/arab-nationalities';
import { AVATAR_LIST } from '@/data/avatars';
import { getDistrictsForGovernorate } from '@/data/governorate-districts';
import { SCHOOL_TYPES } from '@/data/school-types';
import {
  GRADES_BY_STAGE,
  STAGE_OPTIONS,
  TRACKS_BY_GRADE,
  getGradeLevelLabel,
  requiresTrack,
  type AcademicData,
} from '@/lib/academic-labels';
import { cairoDateAfterDays } from '@/lib/cairo-time';
import { ruqaa } from '../font';
import s from '../history.module.css';
import { TopBar, useMode } from './controls';
import { useCues } from './cues';
import type { Sign } from './glyphs';
import {
  carveCartouche,
  carveLine,
  carveOutline,
  carveSun,
  firstName,
  numeral,
  spell,
  type Carving,
} from './inscription';
import { Relief } from './relief';
import { inset, measure, mobileNumber, wait } from './stage';
import type { Scene, Stone } from './stone';
import a from './auth.module.css';

const steps = [
  {
    name: 'اسمك',
    title: 'اكتب اسمك، وشوفه بيتنقش',
    lead: 'ملوك مصر كانوا بيكتبوا أساميهم جوه خرطوش. ده خرطوشك.',
    fields: ['fullName', 'gender'],
  },
  {
    name: 'بياناتك',
    title: 'عرّفنا بيك',
    lead: 'رقمك هو اللي هتدخل بيه كل مرة.',
    fields: [
      'phoneNumber',
      'secondaryPhone',
      'dateOfBirth',
      'nationality',
      'governorate',
      'district',
      'address',
    ],
  },
  {
    name: 'أهلك',
    title: 'أهل البيت',
    lead: 'بنتواصل معاهم لمتابعة مستواك وحضورك.',
    fields: [
      'parentPhone',
      'fatherDateOfBirth',
      'motherPhone',
      'motherDateOfBirth',
      'secondaryParentPhone',
    ],
  },
  {
    name: 'دراستك',
    title: 'بتدرس إيه؟',
    lead: 'على أساس صفّك هتظهر لك الحصص والامتحانات.',
    fields: ['educationStage', 'gradeLevel', 'studyTrack', 'schoolName', 'schoolType'],
  },
  {
    name: 'كلمة السر',
    title: 'آخر خطوة',
    lead: 'اختار صورتك وكلمة سر تفتكرها.',
    fields: ['avatarSlug', 'password', 'confirmPassword'],
  },
] as const;

const stepFields = steps.map(({ fields }) => fields);

function gradeNumber(grade: string) {
  const digits = /\d+$/.exec(grade)?.[0];
  if (digits) return Number(digits);
  const order = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth'];
  return order.findIndex((word) => grade.startsWith(word)) + 1;
}

/** What each completed part of the form carves on the stela. */
function readInscription(data: RegistrationFormState) {
  const year = Number(data.dateOfBirth.slice(0, 4));
  const grade = data.gradeLevel ? gradeNumber(data.gradeLevel) : 0;
  const family =
    mobileNumber.test(data.parentPhone) ||
    mobileNumber.test(data.motherPhone) ||
    mobileNumber.test(data.secondaryParentPhone);
  const sealed = data.password.length >= 8 && data.password === data.confirmPassword;
  const rows: { signs: Sign[]; caption: string }[] = [
    {
      signs: year > 1900 && year < 2100 ? numeral(year) : [],
      caption: `مواليد ${year}`,
    },
    { signs: family ? ['𓉐', '𓀀', '𓁐', '𓏥'] : [], caption: 'أهل البيت' },
    {
      signs: grade ? ['𓏞', '𓀀', ...numeral(grade)] : [],
      caption: grade ? `كاتب في ${getGradeLevelLabel(data.gradeLevel)}` : '',
    },
    { signs: sealed ? ['𓋹', '𓍑', '𓋴'] : [], caption: 'حياة وعافية وصحة' },
  ];
  return rows;
}

function composeStela(
  stage: HTMLElement,
  name: Sign[],
  rows: ReturnType<typeof readInscription>,
  gilded: number
): Scene {
  const [ring] = measure(stage, 'cartouche');
  const [sun] = measure(stage, 'sun');
  const [slab] = measure(stage, 'slab');
  if (!ring) return { carvings: [], panels: [] };
  const carvings: Carving[] = [
    ...carveCartouche(ring, gilded > 0),
    ...carveLine(name, inset(ring, ring.h * 0.4, ring.h * 0.2), {
      id: 'name',
      gold: gilded > 0,
    }),
  ];
  if (sun) carvings.push(...carveSun(sun, gilded > 4));
  if (slab && sun) {
    const edge = new Path2D();
    for (const step of [0, 9]) {
      const { x, y, w, h } = inset(slab, step);
      const shoulder = Math.min(w * 0.32, 150);
      edge.moveTo(x, y + h);
      edge.lineTo(x, y + shoulder);
      edge.bezierCurveTo(x, y + shoulder * 0.35, x + w * 0.2, y, x + w / 2, y);
      edge.bezierCurveTo(x + w * 0.8, y, x + w, y + shoulder * 0.35, x + w, y + shoulder);
      edge.lineTo(x + w, y + h);
      edge.closePath();
    }
    carvings.push(carveOutline('slab', edge, 2));
  }
  const rules = new Path2D();
  const boxes = measure(stage, 'row');
  boxes.forEach((box, i) => {
    rules.moveTo(box.x, box.y);
    rules.lineTo(box.x + box.w, box.y);
    carvings.push(
      ...carveLine(rows[i].signs, { ...inset(box, 6, box.h * 0.17), w: box.w * 0.56 }, {
        id: `row${i}`,
        gold: gilded > i + 1,
        align: 'start',
      }).map((carving) => {
        // The line starts at the right edge of the row.
        const shift = box.w * 0.44 - 12;
        return {
          ...carving,
          x: carving.x + shift,
          center: carving.center && { ...carving.center, x: carving.center.x + shift },
        };
      })
    );
  });
  if (boxes.length) carvings.push(carveOutline('rules', rules, 1.3));
  return { carvings, panels: [] };
}

function Field({
  id,
  label,
  error,
  optional,
  wide,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  optional?: boolean;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={a.field} data-wide={wide || undefined}>
      <label htmlFor={id}>
        {label} {optional && <small>(اختياري)</small>}
      </label>
      {children}
      {error && (
        <p id={id + '-error'} className={a.error}>
          {error}
        </p>
      )}
    </div>
  );
}

function Choice({
  name,
  label,
  options,
  value,
  error,
  onChange,
}: {
  name: string;
  label: string;
  options: readonly { value: string; label: string }[];
  value: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  return (
    <fieldset
      className={a.field}
      data-wide
      aria-describedby={error ? `${name}-error` : undefined}
    >
      <legend>{label}</legend>
      <div className={a.choices}>
        {options.map((option) => (
          <label key={option.value}>
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              data-invalid={!!error}
              onChange={() => onChange(option.value)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
      {error && (
        <p id={`${name}-error`} className={a.error}>
          {error}
        </p>
      )}
    </fieldset>
  );
}

const alive = [
  { value: 'true', label: 'على قيد الحياة' },
  { value: 'false', label: 'متوفّى' },
];

export function Register() {
  const mode = useMode();
  const sound = useCues();
  const { cues } = sound;
  const stone = useRef<Stone | null>(null);
  const panel = useRef<HTMLFormElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [done, setDone] = useState(false);
  const [visible, setVisible] = useState(false);

  const form = useRegistration({
    stepFields,
    async onRegistered() {
      setDone(true);
      stone.current?.present();
      void cues.play('award');
      await wait(2200);
    },
  });
  const { formData: data, fieldError, activeStep, handleChange } = form;
  const step = steps[activeStep];
  const final = activeStep === steps.length - 1;
  const name = firstName(data.fullName);
  const rows = readInscription(data);
  const inscription = JSON.stringify([spell(name, data.gender), rows]);
  const gilded = done ? steps.length : activeStep;

  const compose = useCallback(
    (stage: HTMLElement) => {
      const [signs, lines] = JSON.parse(inscription);
      return composeStela(stage, signs, lines, gilded);
    },
    [inscription, gilded]
  );
  const play = useCallback((cue: Parameters<typeof cues.play>[0]) => void cues.play(cue), [cues]);

  const shown = useRef(0);
  const submitted = useRef(false);
  useEffect(() => {
    if (shown.current === activeStep) return;
    shown.current = activeStep;
    submitted.current = false;
    heading.current?.focus({ preventScroll: true });
    if (panel.current && panel.current.getBoundingClientRect().top < 0)
      panel.current.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [activeStep]);

  // Take the student to the first problem once its message is on the page.
  useEffect(() => {
    if (!submitted.current || !form.errors.length) return;
    submitted.current = false;
    panel.current
      ?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid="true"]')
      ?.focus();
  }, [form.errors]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    submitted.current = true;
    if (final) await form.handleSubmit(event);
    else await form.goToNextStep();
  }

  const describe = (field: keyof RegistrationFormState) => ({
    id: 'nader-' + field,
    name: field,
    value: String(data[field]),
    onChange: handleChange,
    'aria-invalid': !!fieldError(field),
    'aria-describedby': fieldError(field) ? `nader-${field}-error` : undefined,
  });
  const input = (
    field: keyof RegistrationFormState,
    label: string,
    {
      wide,
      optional,
      ...rest
    }: InputHTMLAttributes<HTMLInputElement> & { wide?: boolean; optional?: boolean } = {}
  ) => (
    <Field
      id={'nader-' + field}
      label={label}
      error={fieldError(field)}
      wide={wide}
      optional={optional}
    >
      <input type="text" {...describe(field)} {...rest} />
    </Field>
  );
  const phone = (
    field: keyof RegistrationFormState,
    label: string,
    rest: InputHTMLAttributes<HTMLInputElement> & { optional?: boolean } = {}
  ) => input(field, label, { type: 'tel', inputMode: 'tel', dir: 'ltr', ...rest });
  const select = (
    field: keyof RegistrationFormState,
    label: string,
    options: readonly { value: string; label: string }[],
    { placeholder = 'اختار', ...rest }: SelectHTMLAttributes<HTMLSelectElement> & { placeholder?: string } = {}
  ) => (
    <Field id={'nader-' + field} label={label} error={fieldError(field)}>
      <select {...describe(field)} {...rest}>
        <option value="" disabled>
          {placeholder}
        </option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  );
  const plain = (values: readonly string[]) => values.map((value) => ({ value, label: value }));

  const academic: AcademicData = {
    educationStage: data.educationStage,
    gradeLevel: data.gradeLevel as AcademicData['gradeLevel'],
    studyTrack: data.studyTrack as AcademicData['studyTrack'],
  };
  const grades = academic.educationStage ? GRADES_BY_STAGE[academic.educationStage] : [];

  const parent = (
    who: string,
    aliveField: 'isFatherAlive' | 'isMotherAlive',
    phoneField: 'parentPhone' | 'motherPhone',
    birthField: 'fatherDateOfBirth' | 'motherDateOfBirth'
  ) => (
    <>
      <Choice
        name={aliveField}
        label={who}
        options={
          aliveField === 'isMotherAlive' ? [alive[0], { value: 'false', label: 'متوفّاة' }] : alive
        }
        value={String(data[aliveField])}
        onChange={(value) =>
          form.setFormData((previous) =>
            normalizeFormData({
              ...previous,
              [aliveField]: value === 'true',
              ...(value === 'false' && { [phoneField]: '', [birthField]: '' }),
            })
          )
        }
      />
      {data[aliveField] && (
        <>
          {phone(phoneField, `رقم ${who}`)}
          {input(birthField, `تاريخ ميلاد ${who}`, {
            type: 'date',
            max: cairoDateAfterDays(-1),
          })}
        </>
      )}
    </>
  );

  const fields = [
    <>
      {input('fullName', 'الاسم الرباعي بالعربي', {
        wide: true,
        autoComplete: 'name',
        placeholder: 'أحمد محمد محمود علي',
      })}
      <Choice
        name="gender"
        label="النوع"
        options={[
          { value: 'Male', label: 'ولد' },
          { value: 'Female', label: 'بنت' },
        ]}
        value={data.gender}
        error={fieldError('gender')}
        onChange={(value) => form.updateFieldValue('gender', value)}
      />
    </>,
    <>
      {phone('phoneNumber', 'رقم الموبايل', { autoComplete: 'tel' })}
      {phone('secondaryPhone', 'رقم تاني', { optional: true })}
      {input('dateOfBirth', 'تاريخ الميلاد', { type: 'date', max: '2019-12-31' })}
      {select('nationality', 'الجنسية', plain(ARAB_NATIONALITIES))}
      {select('governorate', 'المحافظة', plain(EGYPTIAN_GOVERNORATES))}
      {select(
        'district',
        'المنطقة أو الحي',
        plain(getDistrictsForGovernorate(data.governorate)),
        {
          disabled: !data.governorate,
          placeholder: data.governorate ? 'اختار' : 'اختار المحافظة الأول',
        }
      )}
      {input('address', 'العنوان بالتفصيل', {
        wide: true,
        autoComplete: 'street-address',
        placeholder: '15 شارع المحطة، الدور التاني',
      })}
    </>,
    <>
      {parent('الأب', 'isFatherAlive', 'parentPhone', 'fatherDateOfBirth')}
      {parent('الأم', 'isMotherAlive', 'motherPhone', 'motherDateOfBirth')}
      {phone('secondaryParentPhone', 'رقم ولي أمر تاني', { optional: true })}
    </>,
    <>
      <Choice
        name="educationStage"
        label="المرحلة"
        options={STAGE_OPTIONS}
        value={data.educationStage}
        error={fieldError('educationStage')}
        onChange={(value) =>
          form.handleAcademicChange({
            educationStage: value as AcademicData['educationStage'],
            gradeLevel: '',
            studyTrack: '',
          })
        }
      />
      {grades.map(({ groupLabel, grades: options }, i) => (
        <Choice
          key={groupLabel ?? 'grades'}
          name="gradeLevel"
          label={groupLabel ?? 'الصف'}
          options={options}
          value={data.gradeLevel}
          error={i === grades.length - 1 ? fieldError('gradeLevel') : undefined}
          onChange={(value) =>
            form.handleAcademicChange({
              ...academic,
              gradeLevel: value as AcademicData['gradeLevel'],
              studyTrack: '',
            })
          }
        />
      ))}
      {requiresTrack(data.gradeLevel) && (
        <Choice
          name="studyTrack"
          label="الشعبة"
          options={TRACKS_BY_GRADE[data.gradeLevel] ?? []}
          value={data.studyTrack}
          error={fieldError('studyTrack')}
          onChange={(value) =>
            form.handleAcademicChange({
              ...academic,
              studyTrack: value as AcademicData['studyTrack'],
            })
          }
        />
      )}
      {input('schoolName', 'اسم المدرسة')}
      {select('schoolType', 'نوع المدرسة', SCHOOL_TYPES)}
    </>,
    <>
      <fieldset
        className={a.field}
        data-wide
        aria-describedby={fieldError('avatarSlug') ? 'avatar-error' : undefined}
      >
        <legend>صورتك</legend>
        <div className={a.avatars}>
          {AVATAR_LIST.map((avatar) => (
            <label key={avatar.slug}>
              <input
                type="radio"
                name="avatarSlug"
                value={avatar.slug}
                checked={data.avatarSlug === avatar.slug}
                data-invalid={!!fieldError('avatarSlug')}
                onChange={handleChange}
              />
              <Image src={avatar.imageUrl} alt="" width={68} height={68} unoptimized />
              <span>{avatar.name}</span>
            </label>
          ))}
        </div>
        {fieldError('avatarSlug') && (
          <p id="avatar-error" className={a.error}>
            {fieldError('avatarSlug')}
          </p>
        )}
      </fieldset>
      {(['password', 'confirmPassword'] as const).map((field) => (
        <Field
          key={field}
          id={'nader-' + field}
          label={field === 'password' ? 'كلمة السر (8 حروف أو أكتر)' : 'اكتبها تاني'}
          error={fieldError(field)}
        >
          <div className={a.secret}>
            <input
              {...describe(field)}
              type={visible ? 'text' : 'password'}
              className={visible ? undefined : a.scarabs}
              dir="ltr"
              autoComplete="new-password"
            />
            {field === 'password' && (
              <button
                type="button"
                aria-label="إظهار كلمة السر"
                aria-pressed={visible}
                onClick={() => setVisible(!visible)}
              >
                {visible ? <EyeOff size={20} aria-hidden /> : <Eye size={20} aria-hidden />}
              </button>
            )}
          </div>
        </Field>
      ))}
    </>,
  ];

  return (
    <main
      className={`public-page-scroll ${ruqaa.variable} ${s.page} ${a.workshop}`}
      data-done={done || undefined}
    >
      <TopBar mode={mode} sound={sound} />
      <aside className={a.stela} aria-label="لوحتك المنقوشة">
        <Relief compose={compose} light={mode.light} stoneRef={stone} play={play} />
        <div className={a.slab} data-carve="slab">
          <div className={a.slabSun} data-carve="sun" />
          <div className={a.nameRing} data-carve="cartouche" />
          <p className={a.nameplate}>
            {name || 'خرطوش مستنّي اسمك'}
            {name && <small>كتابة صوتية تقريبية بالهيروغليفي</small>}
          </p>
          <ul>
            {rows.map(({ signs, caption }, i) => (
              <li key={i} data-carve="row">
                {signs.length > 0 && <span>{caption}</span>}
              </li>
            ))}
          </ul>
        </div>
      </aside>
      {done ? (
        <section className={a.finished} role="status">
          <h1>اسمك بقى في المتحف يا {name}</h1>
          <p>حسابك جاهز، وبنفتح لك دروسك.</p>
        </section>
      ) : (
        <form ref={panel} className={a.panel} onSubmit={submit} noValidate>
          <ol className={a.steps} aria-label="خطوات إنشاء الحساب">
            {steps.map(({ name: label }, i) => (
              <li key={label} aria-current={i === activeStep ? 'step' : undefined}>
                <button
                  type="button"
                  disabled={i >= activeStep}
                  onClick={() => form.setActiveStep(i)}
                >
                  {label}
                </button>
              </li>
            ))}
          </ol>
          <h1 ref={heading} tabIndex={-1}>
            {step.title}
          </h1>
          <p className={a.lead}>{step.lead}</p>
          {form.errors
            .filter(({ field }) => !field)
            .map(({ message }) => (
              <p key={message} role="alert" className={a.alert}>
                {message}
              </p>
            ))}
          <div className={a.fields} key={activeStep}>
            {fields[activeStep]}
          </div>
          <div className={a.actions}>
            <button type="submit" className={a.submit} disabled={form.loading}>
              {final ? (form.loading ? 'بنعمل حسابك…' : 'إنشاء الحساب') : 'التالي'}
            </button>
            {activeStep > 0 && (
              <button
                type="button"
                className={a.back}
                onClick={() => form.setActiveStep(activeStep - 1)}
              >
                <ArrowRight size={18} aria-hidden /> رجوع
              </button>
            )}
          </div>
          <p className={a.other}>
            عندك حساب؟ <Link href="/nader-george/login">سجّل دخولك</Link>
          </p>
        </form>
      )}
    </main>
  );
}
