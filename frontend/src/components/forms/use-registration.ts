'use client';

/**
 * Shared registration state, validation and submission.
 *
 * Every student-facing registration screen (Massar and the Nader George site)
 * uses this hook, so they create the same account through the same API calls.
 */

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { ZodIssue } from 'zod';

import { requiresTrack, type AcademicData } from '@/lib/academic-labels';
import { getRegistrationApiErrors } from '@/lib/api-errors';
import { cairoCurrentDate } from '@/lib/cairo-time';
import { authService, getDeviceFingerprint } from '@/services/auth-service';
import { useAuthStore } from '@/stores/auth-store';
import { normalizeEgyptianMobileInput } from '@/utils/phone-utils';

export const EGYPTIAN_GOVERNORATES = [
  'القاهرة', 'الجيزة', 'الإسكندرية', 'الدقهلية', 'البحيرة', 'الفيوم',
  'الغربية', 'الإسماعيلية', 'المنوفية', 'المنيا', 'القليوبية', 'الوادي الجديد',
  'السويس', 'أسوان', 'أسيوط', 'بني سويف', 'بورسعيد', 'دمياط',
  'الشرقية', 'جنوب سيناء', 'كفر الشيخ', 'مطروح', 'الأقصر', 'قنا',
  'شمال سيناء', 'سوهاج', 'البحر الأحمر',
];

const egyptianPhoneRegex = /^01[0125]\d{8}$/;
const isPastCairoDate = (date: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(date) && date < cairoCurrentDate();

// Zod skips cross-field checks while any other field is invalid. Later steps are still
// empty when an earlier one is validated, so these checks have to run regardless.
const always = () => true;

type RegistrationSchema = {
  safeParse: (value: unknown) =>
    | { success: true; data: unknown }
    | { success: false; error: { issues: ZodIssue[] } };
};

let registrationSchemaPromise: Promise<RegistrationSchema> | undefined;

function getRegistrationSchema() {
  registrationSchemaPromise ??= import('zod').then(({ z }) => z.object({
    fullName: z.string().min(5, 'يرجى إدخال اسمك رباعيًا')
      .regex(/^[\u0621-\u064A\s]+$/, 'يرجى كتابة الاسم بالحروف العربية فقط')
      .refine((n) => n.trim().split(/\s+/).length >= 4, 'يرجى إدخال اسمك رباعيًا (مثال: أحمد محمد محمود علي)'),
    phoneNumber: z.string().regex(egyptianPhoneRegex, 'تأكد من كتابة رقم الهاتف بشكل صحيح، مثال: 01012345678'),
    secondaryPhone: z.string().regex(egyptianPhoneRegex, 'تأكد من كتابة رقم الهاتف بشكل صحيح').optional().or(z.literal('')),
    dateOfBirth: z.string().min(1, 'يرجى تحديد تاريخ ميلادك')
      .refine(d => !d || new Date(d) <= new Date('2019-12-31'), 'يجب أن تكون مولودًا قبل عام 2020 للتسجيل في المنصة'),
    gender: z.enum(['Male', 'Female'], { message: 'يرجى تحديد النوع' }),
    nationality: z.string().min(1, 'يرجى اختيار الجنسية'),
    governorate: z.string().min(1, 'يرجى اختيار المحافظة'),
    district: z.string().min(1, 'يرجى اختيار المنطقة / الحي'),
    address: z.string().min(3, 'يرجى كتابة عنوانك بالتفصيل'),
    parentPhone: z.string().optional().or(z.literal('')),
    secondaryParentPhone: z.string().regex(egyptianPhoneRegex, 'تأكد من كتابة رقم ولي أمر إضافي بشكل صحيح').optional().or(z.literal('')),
    motherPhone: z.string().optional().or(z.literal('')),
    isFatherAlive: z.boolean(),
    isMotherAlive: z.boolean(),
    fatherDateOfBirth: z.string().optional().or(z.literal('')),
    motherDateOfBirth: z.string().optional().or(z.literal('')),
    schoolName: z.string().min(2, 'يرجى كتابة اسم المدرسة'),
    schoolType: z.string().min(1, 'يرجى اختيار نوع المدرسة'),
    educationStage: z.enum(['Secondary', 'Baccalaureate', 'Primary', 'Preparatory', 'Azhari', 'American'], { message: 'يرجى اختيار المرحلة الدراسية' }),
    gradeLevel: z.string().min(1, 'يرجى اختيار الصف الدراسي'),
    studyTrack: z.string().optional(),
    password: z.string().min(8, 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل'),
    confirmPassword: z.string(),
    avatarSlug: z.string().min(1, 'يرجى اختيار الأفاتار الخاص بك'),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'كلمتا المرور غير متطابقتين',
    path: ['confirmPassword'], when: always,
  })
  .refine((d) => {
    if (d.isFatherAlive && !d.parentPhone?.match(egyptianPhoneRegex)) return false;
    return true;
  }, { message: 'تأكد من كتابة رقم هاتف الأب بشكل صحيح', path: ['parentPhone'], when: always })
  .refine((d) => {
    if (d.isFatherAlive && !d.fatherDateOfBirth) return false;
    return true;
  }, { message: 'يرجى إدخال تاريخ ميلاد الأب', path: ['fatherDateOfBirth'], when: always })
  .refine((d) => {
    if (d.fatherDateOfBirth && !isPastCairoDate(d.fatherDateOfBirth)) return false;
    return true;
  }, { message: 'تاريخ ميلاد الأب يجب أن يكون تاريخًا سابقًا لليوم', path: ['fatherDateOfBirth'], when: always })
  .refine((d) => {
    if (d.isMotherAlive && !d.motherPhone?.match(egyptianPhoneRegex)) return false;
    return true;
  }, { message: 'تأكد من كتابة رقم هاتف الأم بشكل صحيح', path: ['motherPhone'], when: always })
  .refine((d) => {
    if (d.isMotherAlive && !d.motherDateOfBirth) return false;
    return true;
  }, { message: 'يرجى إدخال تاريخ ميلاد الأم', path: ['motherDateOfBirth'], when: always })
  .refine((d) => {
    if (d.motherDateOfBirth && !isPastCairoDate(d.motherDateOfBirth)) return false;
    return true;
  }, { message: 'تاريخ ميلاد الأم يجب أن يكون تاريخًا سابقًا لليوم', path: ['motherDateOfBirth'], when: always })
  .refine((d) => {
    if (requiresTrack(d.gradeLevel) && !d.studyTrack) return false;
    return true;
  }, {
    message: 'يرجى اختيار الشعبة / التخصص',
    path: ['studyTrack'], when: always,
  }));

  return registrationSchemaPromise;
}

type FormError = { field?: string; message: string };

const EMPTY_FORM = {
  fullName: '',
  phoneNumber: '',
  secondaryPhone: '',
  dateOfBirth: '',
  gender: '' as 'Male' | 'Female' | '',
  nationality: '',
  governorate: '',
  district: '',
  address: '',
  parentPhone: '',
  secondaryParentPhone: '',
  motherPhone: '',
  isFatherAlive: true,
  isMotherAlive: true,
  fatherDateOfBirth: '',
  motherDateOfBirth: '',
  schoolName: '',
  schoolType: '',
  educationStage: '' as 'Secondary' | 'Baccalaureate' | 'Primary' | 'Preparatory' | 'Azhari' | 'American' | '',
  gradeLevel: '',
  studyTrack: '',
  password: '',
  confirmPassword: '',
  avatarSlug: '',
};

export type RegistrationFormState = typeof EMPTY_FORM;

export function normalizeFormData(data: Partial<RegistrationFormState>): RegistrationFormState {
  return {
    fullName: data.fullName ?? '',
    phoneNumber: normalizeEgyptianMobileInput(data.phoneNumber ?? ''),
    secondaryPhone: normalizeEgyptianMobileInput(data.secondaryPhone ?? ''),
    dateOfBirth: data.dateOfBirth ?? '',
    gender: data.gender ?? '',
    nationality: data.nationality ?? '',
    governorate: data.governorate ?? '',
    district: data.district ?? '',
    address: data.address ?? '',
    parentPhone: normalizeEgyptianMobileInput(data.parentPhone ?? ''),
    secondaryParentPhone: normalizeEgyptianMobileInput(data.secondaryParentPhone ?? ''),
    motherPhone: normalizeEgyptianMobileInput(data.motherPhone ?? ''),
    isFatherAlive: data.isFatherAlive ?? true,
    isMotherAlive: data.isMotherAlive ?? true,
    fatherDateOfBirth: data.fatherDateOfBirth ?? '',
    motherDateOfBirth: data.motherDateOfBirth ?? '',
    schoolName: data.schoolName ?? '',
    schoolType: data.schoolType ?? '',
    educationStage: data.educationStage ?? '',
    gradeLevel: data.gradeLevel ?? '',
    studyTrack: data.studyTrack ?? '',
    password: data.password ?? '',
    confirmPassword: data.confirmPassword ?? '',
    avatarSlug: data.avatarSlug ?? '',
  };
}

const STEP_FIELDS = [
  ['fullName', 'phoneNumber', 'secondaryPhone', 'dateOfBirth', 'gender', 'nationality', 'governorate', 'district', 'address', 'avatarSlug'],
  ['parentPhone', 'secondaryParentPhone', 'motherPhone', 'fatherDateOfBirth', 'motherDateOfBirth'],
  ['educationStage', 'gradeLevel', 'studyTrack', 'schoolName', 'schoolType'],
  ['password', 'confirmPassword'],
] as const;

interface RegistrationOptions {
  /** Which fields each step validates before moving on. */
  stepFields?: readonly (readonly string[])[];
  /** Runs after the account is signed in and before opening the dashboard. */
  onRegistered?: () => Promise<void>;
}

export function useRegistration({ stepFields = STEP_FIELDS, onRegistered }: RegistrationOptions = {}) {
  const router = useRouter();
  const { setAuth } = useAuthStore();
  const validationInFlight = useRef(false);

  const [formData, setFormData] = useState<RegistrationFormState>(EMPTY_FORM);
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<FormError[]>([]);
  const [activeStep, setActiveStep] = useState(0);

  const fieldError = (name: string) => errors.find((e) => e.field === name)?.message;

  const updateFieldValue = (name: string, value: string | boolean) => {
    setFormData((prev) => normalizeFormData({ ...prev, [name]: value }));
    setErrors((prev) => prev.filter((err) => err.field !== name));
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    const newValue = type === 'checkbox' ? (e.target as HTMLInputElement).checked : value;
    updateFieldValue(name, newValue);
    // Reset district when governorate changes
    if (name === 'governorate') {
      setFormData((prev) => normalizeFormData({ ...prev, district: '' }));
      setErrors((prev) => prev.filter((err) => err.field !== 'district'));
    }
  };

  const handleAcademicChange = (academic: AcademicData) => {
    setFormData((prev) => normalizeFormData({ ...prev, ...academic }));
    setErrors((prev) =>
      prev.filter((err) => !['educationStage', 'gradeLevel', 'studyTrack'].includes(err.field || '')),
    );
  };

  const mapIssuesToErrors = (issues: ZodIssue[]) =>
    issues.map((issue) => ({
      field: issue.path[0]?.toString(),
      message: issue.message,
    }));

  const findStepIndexForField = (field?: string) => {
    if (!field) return 0;
    const index = stepFields.findIndex((fields) => fields.includes(field as never));
    return index === -1 ? 0 : index;
  };

  const validateStep = async (stepIndex: number) => {
    const schema = await getRegistrationSchema();
    const result = schema.safeParse(formData);
    if (result.success) return true;

    const fieldsInStep = stepFields[stepIndex];
    const relevantIssues = result.error.issues.filter((issue) => {
      const field = issue.path[0]?.toString();
      return !!field && fieldsInStep.includes(field as never);
    });

    if (relevantIssues.length === 0) return true;

    setErrors((prev) => [
      ...prev.filter((err) => !fieldsInStep.includes((err.field || '') as never)),
      ...mapIssuesToErrors(relevantIssues),
    ]);
    return false;
  };

  const goToNextStep = async () => {
    if (validationInFlight.current) return;
    validationInFlight.current = true;
    try {
      if (!(await validateStep(activeStep))) return;
      setActiveStep((prev) => Math.min(prev + 1, stepFields.length - 1));
    } finally {
      validationInFlight.current = false;
    }
  };

  const goToStep = async (stepIndex: number) => {
    if (stepIndex <= activeStep) {
      setActiveStep(stepIndex);
      return;
    }

    if (validationInFlight.current) return;
    validationInFlight.current = true;
    try {
      if (!(await validateStep(activeStep))) return;
      setActiveStep(stepIndex);
    } finally {
      validationInFlight.current = false;
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors([]);

    const schema = await getRegistrationSchema();
    const result = schema.safeParse(formData);
    if (!result.success) {
      const mappedErrors = mapIssuesToErrors(result.error.issues);
      setErrors(mappedErrors);
      setActiveStep(findStepIndexForField(mappedErrors[0]?.field));
      return;
    }

    setLoading(true);
    try {
      await authService.register({
        fullName: formData.fullName,
        phoneNumber: formData.phoneNumber,
        secondaryPhone: formData.secondaryPhone || undefined,
        password: formData.password,
        dateOfBirth: formData.dateOfBirth,
        gender: formData.gender as 'Male' | 'Female',
        nationality: formData.nationality || undefined,
        governorate: formData.governorate,
        district: formData.district,
        address: formData.address,
        parentPhone: formData.parentPhone || undefined,
        secondaryParentPhone: formData.secondaryParentPhone || undefined,
        motherPhone: formData.motherPhone || undefined,
        isFatherAlive: formData.isFatherAlive,
        isMotherAlive: formData.isMotherAlive,
        fatherDateOfBirth: formData.fatherDateOfBirth || undefined,
        motherDateOfBirth: formData.motherDateOfBirth || undefined,
        schoolName: formData.schoolName || undefined,
        schoolType: formData.schoolType || undefined,
        educationStage: formData.educationStage as 'Secondary' | 'Baccalaureate' | 'Primary' | 'Preparatory' | 'Azhari' | 'American',
        gradeLevel: formData.gradeLevel,
        studyTrack: formData.studyTrack || undefined,
        avatarSlug: formData.avatarSlug,
      });

      // Auto login after successful registration
      const loginRes = await authService.login({
        phoneNumber: formData.phoneNumber,
        password: formData.password,
        deviceFingerprint: getDeviceFingerprint(),
        deviceName: navigator.userAgent.slice(0, 100),
      });

      const { accessToken, user } = loginRes.data.data;

      setAuth(
        {
          id: user.id,
          fullName: user.fullName,
          phone: user.phone,
          roles: user.roles,
          profileComplete: user.profileComplete,
          avatarSlug: user.avatarSlug,
          permissions: user.permissions || [],
          allowedDomains: user.allowedDomains || [],
          allowedNavbarItems: user.allowedNavbarItems || [],
        },
        accessToken,
        true // rememberMe: true ensures session persistence
      );

      await onRegistered?.();

      // Redirect directly to the student dashboard
      router.push('/student');
    } catch (err: unknown) {
      const localizedErrors = getRegistrationApiErrors(err);
      setErrors(localizedErrors);
      setActiveStep(findStepIndexForField(localizedErrors[0]?.field));
    } finally {
      setLoading(false);
    }
  };

  return {
    formData,
    setFormData,
    loading,
    errors,
    activeStep,
    setActiveStep,
    fieldError,
    updateFieldValue,
    handleChange,
    handleAcademicChange,
    goToNextStep,
    goToStep,
    handleSubmit,
  };
}
