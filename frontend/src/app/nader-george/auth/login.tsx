'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { openDestination, useLogin } from '@/components/forms/use-login';
import { useAuthStore } from '@/stores/auth-store';
import { normalizeEgyptianMobileInput } from '@/utils/phone-utils';
import { ruqaa } from '../font';
import s from '../history.module.css';
import m from '../museum.module.css';
import { TopBar, useMode } from './controls';
import { useCues } from './cues';
import { composeDoors } from './doors';
import { firstName } from './inscription';
import { Relief } from './relief';
import { mobileNumber, wait } from './stage';
import type { Stone } from './stone';
import a from './auth.module.css';

const images = '/images/nader-george/';

function Hall({ guest }: { guest: string }) {
  return (
    <div className={a.hall}>
      <div className={m.wall} aria-hidden>
        <picture>
          <source
            media="(max-aspect-ratio: 11/10)"
            srcSet={images + 'gallery-upright.webp'}
            width={941}
            height={1672}
          />
          <Image src={images + 'gallery-hall.webp'} alt="" width={1672} height={940} unoptimized />
        </picture>
        <div className={m.painting}>
          <Image src={images + 'giza.webp'} alt="" fill unoptimized />
          <div className={m.sitter}>
            <Image src={images + 'nader-pharaonic.webp'} alt="" fill unoptimized />
          </div>
        </div>
        <span className={m.plaque}>نادر جورج</span>
      </div>
      <p role="status">{guest && `نوّرت المتحف يا ${guest}`}</p>
    </div>
  );
}

export function Login() {
  const router = useRouter();
  const mode = useMode();
  const sound = useCues();
  const { cues } = sound;
  const stone = useRef<Stone | null>(null);
  const [approached, setApproached] = useState(false);
  const [guest, setGuest] = useState('');
  const [visible, setVisible] = useState(false);

  const form = useLogin({
    async onSignedIn(fullName) {
      setGuest(firstName(fullName));
      void cues.play('doors');
      await stone.current?.openDoors();
      await wait(1000);
    },
  });
  const { phoneNumber, password } = form.formData;
  const known = mobileNumber.test(phoneNumber);

  // Someone who is already signed in when the page opens goes straight through.
  const checked = useRef(false);
  const { user, isAuthenticated, isLoading, loadFromStorage } = useAuthStore();
  useEffect(() => loadFromStorage(), [loadFromStorage]);
  useEffect(() => {
    if (isLoading || checked.current) return;
    checked.current = true;
    if (isAuthenticated && user) openDestination(user, router);
  }, [isAuthenticated, isLoading, router, user]);

  useEffect(() => {
    if (form.error) stone.current?.jolt();
  }, [form.error]);

  const compose = useCallback(
    (stage: HTMLElement) => composeDoors(stage, phoneNumber, known),
    [phoneNumber, known]
  );
  const play = useCallback((cue: Parameters<typeof cues.play>[0]) => void cues.play(cue), [cues]);

  return (
    <main
      className={`public-page-scroll ${ruqaa.variable} ${s.page} ${a.temple}`}
      data-open={guest ? '' : undefined}
    >
      {approached && <Hall guest={guest} />}
      <Relief
        compose={compose}
        light={mode.light}
        doors
        glow={(known ? 0.45 : 0) + (password.length > 5 ? 0.55 : 0)}
        stoneRef={stone}
        play={play}
      />
      <div className={a.front} inert={!!guest}>
        <TopBar mode={mode} sound={sound} />
        <div className={a.sun} data-carve="sun" />
        <section className={a.niche} data-carve="niche" aria-labelledby="login-title">
          <h1 id="login-title">افتح باب المتحف</h1>
          <div className={a.cartouche} data-carve="cartouche" />
          <p className={a.gloss}>
            {phoneNumber
              ? 'رقمك بالأرقام المصرية القديمة'
              : 'اكتب رقمك وشوفه بيتنقش هنا'}
          </p>
          <form onSubmit={form.handleSubmit} onFocus={() => setApproached(true)}>
            {form.error && (
              <p role="alert" className={a.alert}>
                {form.error}
              </p>
            )}
            <label htmlFor="nader-phone">رقم الموبايل</label>
            <div className={a.slot} data-carve="field">
              <input
                id="nader-phone"
                name="phoneNumber"
                type="tel"
                inputMode="tel"
                dir="ltr"
                autoComplete="username"
                required
                value={phoneNumber}
                onChange={(e) =>
                  form.setFormData((data) => ({
                    ...data,
                    phoneNumber: normalizeEgyptianMobileInput(e.target.value),
                  }))
                }
              />
            </div>
            <label htmlFor="nader-password">كلمة السر</label>
            <div className={a.slot} data-carve="field">
              <input
                id="nader-password"
                name="password"
                type={visible ? 'text' : 'password'}
                className={visible ? undefined : a.scarabs}
                dir="ltr"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) =>
                  form.setFormData((data) => ({ ...data, password: e.target.value }))
                }
              />
              <button
                type="button"
                aria-label="إظهار كلمة السر"
                aria-pressed={visible}
                onClick={() => setVisible(!visible)}
              >
                {visible ? <EyeOff size={20} aria-hidden /> : <Eye size={20} aria-hidden />}
              </button>
            </div>
            <div className={a.options}>
              <label>
                <input
                  type="checkbox"
                  checked={form.rememberMe}
                  onChange={(e) => form.setRememberMe(e.target.checked)}
                />
                افتكرني
              </label>
              <Link href="/nader-george/forgot-password">نسيت كلمة السر؟</Link>
            </div>
            <button type="submit" className={a.submit} disabled={form.loading}>
              {form.loading ? 'بنتأكد من بياناتك…' : 'تسجيل الدخول'}
            </button>
          </form>
          <p className={a.other}>
            أول مرة هنا؟ <Link href="/nader-george/register">اعمل حساب</Link>
          </p>
        </section>
      </div>
    </main>
  );
}
