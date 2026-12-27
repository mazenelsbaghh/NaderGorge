'use client';

import { isAxiosError } from 'axios';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { EGYPTIAN_GOVERNORATES } from '@/components/forms/use-registration';
import { getDistrictsForGovernorate } from '@/data/governorate-districts';
import { authService } from '@/services/auth-service';
import { normalizeEgyptianMobileInput } from '@/utils/phone-utils';
import { ruqaa } from '../font';
import s from '../history.module.css';
import { TopBar, useMode } from './controls';
import { useCues } from './cues';
import { composeDoors } from './doors';
import { Relief } from './relief';
import { mobileNumber } from './stage';
import type { Stone } from './stone';
import a from './auth.module.css';

const text = {
  owner: {
    title: 'نسيت كلمة السر؟',
    lead: 'أكّد إن الحساب بتاعك بنفس البيانات اللي سجّلت بيها.',
  },
  secret: {
    title: 'اختار كلمة سر جديدة',
    lead: 'اتأكدنا إنه حسابك. قدامك 10 دقايق تغيّرها.',
  },
  done: {
    title: 'كلمة السر اتغيّرت',
    lead: 'ادخل برقمك وكلمة السر الجديدة.',
  },
};

export function Forgot() {
  const mode = useMode();
  const sound = useCues();
  const { cues } = sound;
  const stone = useRef<Stone | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [step, setStep] = useState<keyof typeof text>('owner');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [governorate, setGovernorate] = useState('');
  const [token, setToken] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const known = mobileNumber.test(phoneNumber);

  const compose = useCallback(
    (stage: HTMLElement) => composeDoors(stage, phoneNumber, step !== 'owner'),
    [phoneNumber, step]
  );
  const play = useCallback((cue: Parameters<typeof cues.play>[0]) => void cues.play(cue), [cues]);

  const first = useRef(true);
  useEffect(() => {
    if (!first.current) heading.current?.focus({ preventScroll: true });
    first.current = false;
  }, [step]);

  const attempt = async (work: () => Promise<void>, otherwise: string) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (problem) {
      setError(
        (isAxiosError<{ message?: string }>(problem) && problem.response?.data?.message) ||
          otherwise
      );
      stone.current?.jolt();
    } finally {
      setBusy(false);
    }
  };

  const verify = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (!known) return setError('رقم الموبايل 11 رقم وبيبدأ بـ 01.');
    void attempt(async () => {
      const { data: answer } = await authService.verifyResetFields({
        phoneNumber,
        dateOfBirth: String(data.get('dateOfBirth')),
        governorate,
        district: String(data.get('district')),
      });
      setToken(answer.data.resetToken);
      setStep('secret');
    }, 'ماقدرناش نتأكد من بياناتك. جرّب تاني.');
  };

  const change = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const newPassword = String(data.get('password'));
    if (newPassword.length < 8) return setError('كلمة السر لازم تكون 8 حروف أو أكتر.');
    if (newPassword !== data.get('confirmPassword'))
      return setError('الكلمتين مش زي بعض. اكتبهم تاني.');
    void attempt(async () => {
      await authService.resetPassword({ token, newPassword });
      setToken('');
      setStep('done');
    }, 'كلمة السر ماتغيّرتش. جرّب تاني.');
  };

  return (
    <main className={`public-page-scroll ${ruqaa.variable} ${s.page} ${a.temple}`}>
      <Relief
        compose={compose}
        light={mode.light}
        doors
        glow={step === 'owner' ? (known ? 0.3 : 0) : step === 'secret' ? 0.6 : 1}
        stoneRef={stone}
        play={play}
      />
      <div className={a.front}>
        <TopBar mode={mode} sound={sound} />
        <div className={a.sun} data-carve="sun" />
        <section className={a.niche} data-carve="niche" aria-labelledby="forgot-title">
          <h1 id="forgot-title" ref={heading} tabIndex={-1}>
            {text[step].title}
          </h1>
          <div className={a.cartouche} data-carve="cartouche" />
          <p className={a.gloss}>{text[step].lead}</p>
          {error && (
            <p role="alert" className={a.alert}>
              {error}
            </p>
          )}
          {step === 'owner' && (
            <form onSubmit={verify}>
              <label htmlFor="nader-phone">رقم الموبايل</label>
              <div className={a.slot} data-carve="field">
                <input
                  id="nader-phone"
                  type="tel"
                  inputMode="tel"
                  dir="ltr"
                  autoComplete="username"
                  required
                  value={phoneNumber}
                  onChange={(event) =>
                    setPhoneNumber(normalizeEgyptianMobileInput(event.target.value))
                  }
                />
              </div>
              <label htmlFor="nader-birth">تاريخ ميلادك</label>
              <div className={a.slot} data-carve="field">
                <input id="nader-birth" name="dateOfBirth" type="date" autoComplete="bday" required />
              </div>
              <div className={a.pair}>
                <div>
                  <label htmlFor="nader-governorate">المحافظة</label>
                  <div className={a.slot} data-carve="field">
                    <select
                      id="nader-governorate"
                      required
                      value={governorate}
                      onChange={(event) => setGovernorate(event.target.value)}
                    >
                      <option value="" disabled>
                        اختار
                      </option>
                      {EGYPTIAN_GOVERNORATES.map((name) => (
                        <option key={name}>{name}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label htmlFor="nader-district">المنطقة</label>
                  <div className={a.slot} data-carve="field">
                    <select
                      key={governorate}
                      id="nader-district"
                      name="district"
                      required
                      disabled={!governorate}
                      defaultValue=""
                    >
                      <option value="" disabled>
                        اختار
                      </option>
                      {getDistrictsForGovernorate(governorate).map((name) => (
                        <option key={name}>{name}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
              <button type="submit" className={a.submit} disabled={busy}>
                {busy ? 'بنتأكد من بياناتك…' : 'أكّد إنه حسابي'}
              </button>
            </form>
          )}
          {step === 'secret' && (
            <form onSubmit={change}>
              {(['password', 'confirmPassword'] as const).map((name) => (
                <div key={name}>
                  <label htmlFor={`nader-${name}`}>
                    {name === 'password' ? 'كلمة السر الجديدة (8 حروف أو أكتر)' : 'اكتبها تاني'}
                  </label>
                  <div className={a.slot} data-carve="field">
                    <input
                      id={`nader-${name}`}
                      name={name}
                      type={visible ? 'text' : 'password'}
                      className={visible ? undefined : a.scarabs}
                      dir="ltr"
                      autoComplete="new-password"
                      required
                    />
                    {name === 'password' && (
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
                </div>
              ))}
              <button type="submit" className={a.submit} disabled={busy}>
                {busy ? 'بنحفظها…' : 'احفظ كلمة السر'}
              </button>
            </form>
          )}
          {step === 'done' ? (
            <Link href="/nader-george/login" className={`${a.submit} ${a.enter}`}>
              افتح باب المتحف
            </Link>
          ) : (
            <p className={a.other}>
              افتكرتها؟ <Link href="/nader-george/login">سجّل دخولك</Link>
            </p>
          )}
        </section>
      </div>
    </main>
  );
}
