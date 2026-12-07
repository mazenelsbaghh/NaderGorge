'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle, BarChart3, BookOpenText, Plus, ChevronLeft, Sparkles, Video, Search, Eye, Folder, FolderOpen, FileText, Upload, Tags, Layers3, RefreshCw,
} from 'lucide-react';
import { AdminPage, AdminPageSkeleton, AdminStatCard, AdminTabBar, AiOutputLanguageField, ContentArchiveControl, ContentSummaryPanel } from '@/components/admin';
import { AssistantShellChrome } from '@/components/assistant/AssistantShellChrome';
import { OrganizationalCourseTree } from '@/components/admin/OrganizationalCourseTree';
import type { OrganizationalCourseDto } from '@/services/content-service';
import { contentService, CONTENT_CACHE_KEYS, PACKAGE_CONTENT_MODE_OPTIONS, getContentRootLabel, getContentRootOption, PackageDto, TermDto, ContentSectionDto, LessonSummaryDto, type ContentSummaryTeacherDto, type PackageContentMode } from '@/services/content-service';
import { adminService } from '@/services/admin-service';
import { teacherService, SubjectDto, TeacherDto } from '@/services/teacher-service';
import NeumorphButton from '@/components/ui/neumorph-button';
import toast from 'react-hot-toast';
import { resolveMediaUrl } from '@/utils/resolve-media-url';
import { Dropdown } from '@/components/ui/dropdown';
import {
  GRADE_LEVEL_LABELS,
  GRADES_BY_STAGE,
  getGradeLevelLabel,
  type EducationStage,
  type GradeLevel,
} from '@/lib/academic-labels';
import { useAuthStore } from '@/stores/auth-store';
import { registerCacheStore } from '@/lib/cache-invalidation';
import type { AiOutputLanguage } from '@/lib/ai-output-language';

const GRADE_NAMES = GRADE_LEVEL_LABELS;

type ContentTeacher = Pick<
  TeacherDto,
  'id' | 'fullName' | 'phoneNumber' | 'profileImageUrl' | 'specialization' | 'subjectIds' | 'subjectNames'
>;

function getStageForGrade(grade: string): EducationStage | '' {
  for (const [stage, groups] of Object.entries(GRADES_BY_STAGE) as [EducationStage, typeof GRADES_BY_STAGE[EducationStage]][]) {
    if (groups.some((group) => group.grades.some((item) => item.value === grade))) {
      return stage;
    }
  }

  return '';
}

function getTeacherPackageGrades(teacher: ContentTeacher | undefined): { value: GradeLevel; label: string }[] {
  if (!teacher || !teacher.specialization) return [];
  const specs = teacher.specialization.split(',');
  const list: { value: GradeLevel; label: string }[] = [];

  const mapping: Record<string, { value: GradeLevel; label: string }> = {
    'FirstSecondary': { value: 'FirstSecondary', label: getGradeLevelLabel('FirstSecondary') },
    'SecondSecondary': { value: 'SecondSecondary', label: getGradeLevelLabel('SecondSecondary') },
    'SecondaryGrade3': { value: 'SecondaryGrade3', label: getGradeLevelLabel('SecondaryGrade3') },
    '1st Secondary': { value: 'FirstSecondary', label: getGradeLevelLabel('1st Secondary') },
    '2nd Secondary': { value: 'SecondSecondary', label: getGradeLevelLabel('2nd Secondary') },
    '3rd Secondary': { value: 'SecondaryGrade3', label: getGradeLevelLabel('3rd Secondary') },
  };

  specs.forEach(spec => {
    const trimmed = spec.trim();
    if (mapping[trimmed]) {
      list.push(mapping[trimmed]);
    } else if (getStageForGrade(trimmed)) {
      list.push({ value: trimmed as GradeLevel, label: getGradeLevelLabel(trimmed) });
    } else {
      const compact = trimmed.replace(/\s+/g, '');
      if (getStageForGrade(compact)) {
        list.push({ value: compact as GradeLevel, label: getGradeLevelLabel(compact) });
      }
    }
  });

  return list;
}

// ─── Create Package Inline Form ───────────────────────────────────────────────
function CreatePackageRow({
  onSuccess,
  teachers,
  subjects,
  activeTeacherId
}: {
  onSuccess: () => void;
  teachers: ContentTeacher[];
  subjects: SubjectDto[];
  activeTeacherId?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [selectedTeacherId, setSelectedTeacherId] = useState(activeTeacherId || '');
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [selectedGrades, setSelectedGrades] = useState<GradeLevel[]>([]);
  const [contentMode, setContentMode] = useState<PackageContentMode>('TermWithSections');
  const [aiOutputLanguage, setAiOutputLanguage] = useState<AiOutputLanguage>('Auto');
  const [saving, setSaving] = useState(false);
  const selectedContentType = getContentRootOption(contentMode);

  // Image Upload States
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (activeTeacherId) {
      setSelectedTeacherId(activeTeacherId);
    } else {
      setSelectedTeacherId('');
    }
  }, [activeTeacherId]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (!file.type.startsWith('image/')) {
        toast.error('اختر ملف صورة صالحًا.');
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        toast.error('حجم الصورة يجب ألا يتجاوز 10 ميجابايت.');
        return;
      }
      setImageFile(file);
      const reader = new FileReader();
      reader.onloadend = () => {
        setImagePreview(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  async function handleCreate() {
    if (!name.trim() || !selectedSubjectId || !selectedTeacherId || selectedGrades.length === 0) return;
    try {
      setSaving(true);
      const newPkg = await adminService.createPackage({
        name: name.trim(),
        description: description.trim(),
        price: Number(price) || 0,
        subjectId: selectedSubjectId,
        targetGrade: selectedGrades.join(','),
        teacherId: selectedTeacherId,
        academicScopes: selectedGrades.map((grade) => ({
          scopeLevel: 'Exact',
          educationStage: getStageForGrade(grade) as EducationStage,
          gradeLevel: grade,
          subjectId: selectedSubjectId,
        })),
        contentMode,
        aiOutputLanguage,
      });

      if (newPkg?.id && imageFile) {
        try {
          await adminService.uploadContentImage('package', newPkg.id, imageFile);
        } catch {
          toast.error(`تم حفظ ${selectedContentType.entityLabel}، لكن فشل رفع الصورة.`);
        }
      }

      toast.success(`تمت إضافة ${selectedContentType.entityLabel} بنجاح.`);
      setName(''); setDescription(''); setPrice('');
      if (!activeTeacherId) setSelectedTeacherId('');
      setSelectedSubjectId(''); setSelectedGrades([]); setContentMode('TermWithSections'); setAiOutputLanguage('Auto');
      setImageFile(null); setImagePreview(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setOpen(false);
      onSuccess();
    } catch {
      toast.error('حدث خطأ أثناء الإضافة.');
    } finally {
      setSaving(false);
    }
  }

  const teacherOptions = teachers.map((t) => ({
    value: t.id,
    label: t.fullName,
  }));

  const selectedTeacher = teachers.find(t => t.id === selectedTeacherId);
  const filteredSubjects = selectedTeacher
    ? subjects.filter(s => selectedTeacher.subjectIds?.includes(s.id))
    : [];
  const subjectOptions = filteredSubjects.map((s) => ({
    value: s.id,
    label: s.name,
  }));

  const teacherGrades = getTeacherPackageGrades(selectedTeacher);
  const gradeOptions = teacherGrades;

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[var(--admin-border)] bg-transparent py-5 text-sm font-bold text-[var(--admin-muted)] transition hover:border-[var(--admin-primary)] hover:text-[var(--admin-primary)] hover:bg-[var(--admin-primary-15)]/20"
      >
        <Plus className="h-4 w-4" />
        إضافة محتوى جديد
      </button>
    );
  }

  return (
    <div className="rounded-2xl border-2 border-dashed border-[var(--admin-primary)] bg-[var(--admin-primary-15)]/30 p-5 space-y-3">
      <p className="text-sm font-black text-[var(--admin-primary)]">إضافة محتوى جديد</p>
      <input
        autoFocus
        type="text"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder={`اكتب اسم ${selectedContentType.entityLabel}`}
        className="admin-input"
        onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}
      />
      <textarea
        rows={2}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="وصف مختصر للباقة..."
        className="admin-input resize-none"
      />
      <input
        type="number"
        min={0}
        value={price}
        onChange={(e) => setPrice(e.target.value)}
        placeholder="السعر (جنيه مصري)"
        className="admin-input"
      />

      <div className="space-y-2 text-right">
        <span className="text-xs font-bold text-[var(--admin-muted)]">نوع المحتوى</span>
        <Dropdown
          value={contentMode}
          onChange={(value) => setContentMode((Array.isArray(value) ? value[0] : value) as PackageContentMode)}
          options={PACKAGE_CONTENT_MODE_OPTIONS.map((option) => ({ value: option.value, label: option.label }))}
          placeholder="اختر نوع المحتوى..."
          className="w-full"
        />
        <p className="text-xs text-[var(--admin-muted)]">
          {PACKAGE_CONTENT_MODE_OPTIONS.find((option) => option.value === contentMode)?.description}
        </p>
      </div>

      <AiOutputLanguageField
        language={aiOutputLanguage}
        onLanguageChange={setAiOutputLanguage}
        disabled={saving}
      />

      {/* صورة الباقة */}
      <div className="space-y-1 text-right">
        <span className="text-xs font-bold text-[var(--admin-muted)]">صورة الباقة (اختياري)</span>
        <div
          onClick={() => fileInputRef.current?.click()}
          className="relative flex flex-col items-center justify-center border-2 border-dashed border-[var(--admin-border)] rounded-2xl p-4 bg-[var(--admin-card)] hover:border-[var(--admin-primary)] cursor-pointer transition min-h-[100px]"
        >
          {imagePreview ? (
            <div className="relative w-full aspect-video rounded-xl overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imagePreview} alt="Preview" className="w-full h-full object-cover" />
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setImageFile(null);
                  setImagePreview(null);
                  if (fileInputRef.current) fileInputRef.current.value = '';
                }}
                className="absolute top-2 right-2 bg-red-500 text-white rounded-full p-1.5 hover:bg-red-600 transition shadow"
                title="إزالة الصورة"
              >
                <span className="block text-xs font-black px-1.5">إزالة</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center gap-1.5 text-[var(--admin-muted)]">
              <Upload className="h-5 w-5 text-[var(--admin-primary)]" />
              <span className="text-xs font-bold">اضغط هنا لاختيار صورة للباقة</span>
              <span className="text-xs">الحد الأقصى 10 ميجابايت (يتم تحويلها لـ WebP)</span>
            </div>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleFileChange}
          />
        </div>
      </div>

      {!activeTeacherId && (
        <Dropdown
          value={selectedTeacherId}
          onChange={(val) => {
            const stringVal = Array.isArray(val) ? val[0] : val;
            setSelectedTeacherId(stringVal);
            setSelectedSubjectId('');
            setSelectedGrades([]);
          }}
          options={teacherOptions}
          placeholder="اختر المدرس..."
          className="w-full"
        />
      )}

      <Dropdown
        value={selectedSubjectId}
        onChange={(val) => {
          const stringVal = Array.isArray(val) ? val[0] : val;
          setSelectedSubjectId(stringVal);
          setSelectedGrades([]);
        }}
        options={subjectOptions}
        placeholder={selectedTeacherId ? 'اختر المادة...' : 'يرجى اختيار المدرس أولاً...'}
        disabled={!selectedTeacherId}
        className="w-full"
      />

      <Dropdown
        value={selectedGrades}
        onChange={(val) => {
          setSelectedGrades((Array.isArray(val) ? val : [val]) as GradeLevel[]);
        }}
        options={gradeOptions}
        placeholder="اختر الصفوف والمراحل الدراسية..."
        disabled={!selectedSubjectId}
        multiple
        searchable
        className="w-full"
      />
      <p className="text-xs text-[var(--admin-muted)]">يمكن اختيار أكثر من صف، مثل الأول الثانوي والأول بكالوريا، لنفس الكورس.</p>

      <div className="flex justify-end gap-2 pt-1">
        <button
          onClick={() => setOpen(false)}
          className="rounded-xl border border-[var(--admin-border)] px-4 py-2 text-sm font-bold text-[var(--admin-muted)] hover:bg-[var(--admin-card-strong)] transition"
        >
          إلغاء
        </button>
        <NeumorphButton
          onClick={() => void handleCreate()}
          disabled={saving || !name.trim() || !selectedSubjectId || !selectedTeacherId || selectedGrades.length === 0}
          loading={saving}
          intent="primary"
          size="md"
          pill
        >
          حفظ {selectedContentType.entityLabel}
        </NeumorphButton>
      </div>
    </div>
  );
}

// ─── Nested Rows ─────────────────────────────────────────────────────────────
function LessonRow({ lesson }: { lesson: Pick<LessonSummaryDto, 'id' | 'title'> }) {
  return (
    <div className="flex items-center justify-between py-2 px-3 rounded-xl hover:bg-[var(--admin-card-soft)] transition-colors">
      <div className="flex items-center gap-3 min-w-0">
        <FileText className="h-4 w-4 text-[var(--admin-muted)] shrink-0" />
        <span className="text-xs font-semibold text-[var(--admin-text)] truncate">{lesson.title}</span>
      </div>
      <Link
        href={`/admin/content/lessons/${lesson.id}`}
        prefetch={false}
        className="p-1.5 rounded-lg text-[var(--admin-muted)] hover:bg-[var(--admin-primary-15)] hover:text-[var(--admin-primary)] transition"
        title="عرض الدرس"
      >
        <Eye className="h-4 w-4" />
      </Link>
    </div>
  );
}

function SectionRow({ section }: { section: ContentSectionDto }) {
  const [isOpen, setIsOpen] = useState(false);
  const [lessons, setLessons] = useState<LessonSummaryDto[] | null>(null);
  const [loading, setLoading] = useState(false);

  const toggleOpen = async () => {
    const nextState = !isOpen;
    setIsOpen(nextState);
    if (nextState && lessons === null) {
      try {
        setLoading(true);
        const res = await contentService.getLessons(section.id);
        const list = (res.data?.data ?? []) as LessonSummaryDto[];
        setLessons(list.sort((a, b) => a.order - b.order));
      } catch {
        toast.error('تعذر تحميل الدروس.');
      } finally {
        setLoading(false);
      }
    }
  };

  return (
    <div className="space-y-1">
      <div
        onClick={toggleOpen}
        className="flex items-center justify-between py-2 px-3 rounded-xl hover:bg-[var(--admin-card-soft)] transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-3 min-w-0">
          <ChevronLeft
            className={`h-4 w-4 text-[var(--admin-muted)] transition-transform duration-200 shrink-0 ${
              isOpen ? '-rotate-90' : ''
            }`}
          />
          <FolderOpen className="h-4 w-4 text-[var(--admin-primary)]/80 shrink-0" />
          <span className="text-xs font-bold text-[var(--admin-text)] truncate">{section.title}</span>
        </div>
        <Link
          href={`/admin/content/sections/${section.id}`}
          prefetch={false}
          onClick={(e) => e.stopPropagation()}
          className="p-1.5 rounded-lg text-[var(--admin-muted)] hover:bg-[var(--admin-primary-15)] hover:text-[var(--admin-primary)] transition"
          title="عرض القسم"
        >
          <Eye className="h-4 w-4" />
        </Link>
      </div>

      {isOpen && (
        <div className="mr-6 pr-3 border-r-2 border-dashed border-[var(--admin-primary-15)]/40 space-y-1 my-1">
          {loading ? (
            <div className="text-xs text-[var(--admin-muted)] py-2 px-3">جاري تحميل الدروس...</div>
          ) : lessons && lessons.length > 0 ? (
            lessons.map((lesson) => <LessonRow key={lesson.id} lesson={lesson} />)
          ) : (
            <div className="text-xs text-[var(--admin-muted)] py-2 px-3">لا توجد دروس في هذا القسم.</div>
          )}
        </div>
      )}
    </div>
  );
}

function TermRow({ term }: { term: TermDto }) {
  const [isOpen, setIsOpen] = useState(false);
  const [sections, setSections] = useState<ContentSectionDto[] | null>(null);
  const [loading, setLoading] = useState(false);

  const toggleOpen = async () => {
    const nextState = !isOpen;
    setIsOpen(nextState);
    if (nextState && sections === null) {
      try {
        setLoading(true);
        const res = await contentService.getSections(term.id);
        const list = (res.data?.data ?? []) as ContentSectionDto[];
        setSections(list.sort((a, b) => a.order - b.order));
      } catch {
        toast.error('تعذر تحميل الأقسام.');
      } finally {
        setLoading(false);
      }
    }
  };

  return (
    <div className="space-y-1">
      <div
        onClick={toggleOpen}
        className="flex items-center justify-between py-2 px-4 rounded-xl hover:bg-[var(--admin-card-strong)] transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-3 min-w-0">
          <ChevronLeft
            className={`h-4 w-4 text-[var(--admin-muted)] transition-transform duration-200 shrink-0 ${
              isOpen ? '-rotate-90' : ''
            }`}
          />
          <Folder className="h-4.5 w-4.5 text-[var(--admin-primary)] shrink-0" />
          <span className="text-xs font-black text-[var(--admin-text)] truncate">{term.title}</span>
        </div>
        <Link
          href={`/admin/content/terms/${term.id}`}
          prefetch={false}
          onClick={(e) => e.stopPropagation()}
          className="p-1.5 rounded-lg text-[var(--admin-muted)] hover:bg-[var(--admin-primary-15)] hover:text-[var(--admin-primary)] transition"
          title="عرض الترم"
        >
          <Eye className="h-4 w-4" />
        </Link>
      </div>

      {isOpen && (
        <div className="mr-6 pr-3 border-r-2 border-[var(--admin-primary-15)]/60 space-y-1 my-1">
          {loading ? (
            <div className="text-xs text-[var(--admin-muted)] py-2 px-4">جاري تحميل الأقسام...</div>
          ) : sections && sections.length > 0 ? (
            sections.map((section) => <SectionRow key={section.id} section={section} />)
          ) : (
            <div className="text-xs text-[var(--admin-muted)] py-2 px-4">لا توجد أقسام في هذا الترم.</div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Package Card ─────────────────────────────────────────────────────────────
function PackageCard({ pkg, onChanged }: { pkg: PackageDto; onChanged: () => void | Promise<void> }) {
  const [isOpen, setIsOpen] = useState(false);
  const [terms, setTerms] = useState<TermDto[] | null>(null);
  const [loading, setLoading] = useState(false);
  const contentMode = pkg.contentMode ?? 'TermWithSections';
  const contentRootLabel = getContentRootLabel(contentMode);
  const directSections = pkg.directSections ?? [];
  const directLessons = pkg.directLessons ?? [];

  const toggleOpen = async () => {
    const nextState = !isOpen;
    setIsOpen(nextState);
    if (nextState && contentMode === 'TermWithSections' && terms === null) {
      try {
        setLoading(true);
        const res = await contentService.getTerms(pkg.id);
        const list = (res.data?.data ?? []) as TermDto[];
        setTerms(list.sort((a, b) => a.order - b.order));
      } catch {
        toast.error('تعذر تحميل الأترم.');
      } finally {
        setLoading(false);
      }
    }
  };

  return (
    <div className="rounded-2xl border border-[var(--admin-border)] bg-[var(--admin-card-strong)] shadow-sm transition-[color,background-color,border-color,opacity,transform,box-shadow] hover:border-[var(--admin-primary)] hover:shadow-[0_0_0_1px_var(--admin-primary)] overflow-hidden">
      {/* Header card area */}
      <div
        onClick={toggleOpen}
        className="flex items-center gap-4 px-5 py-4 cursor-pointer hover:bg-[var(--admin-card)] transition-colors"
      >
        {/* Avatar */}
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--admin-primary-15)] text-lg font-black text-[var(--admin-primary)]">
          {pkg.name.trim()[0]}
        </div>

        {/* Info */}
        <div className="flex-1 min-w-0">
          <p className="font-black text-[var(--admin-text)] leading-tight truncate">{pkg.name}</p>
          <span className="mt-1 inline-flex rounded-full bg-[var(--admin-primary-15)] px-2 py-0.5 text-[11px] font-bold text-[var(--admin-primary)]">
            {contentRootLabel}
          </span>
          {pkg.description && (
            <p className="text-xs text-[var(--admin-muted)] mt-0.5 line-clamp-1">{pkg.description}</p>
          )}
          <p className="text-xs font-bold text-[var(--admin-primary)] mt-1">{pkg.price} جنيه</p>
        </div>

        {/* Action icons */}
        <div className="flex items-center gap-2 shrink-0">
          <ContentArchiveControl
            targetType="Package"
            targetId={pkg.id}
            title={pkg.name}
            archiveMode={pkg.archiveMode}
            onChanged={onChanged}
            compact
          />
          <Link
            href={`/admin/content/packages/${pkg.id}`}
            prefetch={false}
            onClick={(e) => e.stopPropagation()}
            className="p-2 rounded-xl text-[var(--admin-muted)] hover:bg-[var(--admin-primary-15)] hover:text-[var(--admin-primary)] transition"
            title="عرض تفاصيل الباقة"
          >
            <Eye className="h-5 w-5" />
          </Link>
          <ChevronLeft
            className={`h-5 w-5 text-[var(--admin-muted)] transition-transform duration-200 ${
              isOpen ? '-rotate-90' : ''
            }`}
          />
        </div>
      </div>

      {/* Expanded terms list */}
      {isOpen && (
        <div className="border-t border-[var(--admin-border)] bg-[var(--admin-bg)] p-4 space-y-2">
          {loading ? (
            <div className="text-sm text-[var(--admin-muted)] py-4 text-center">جاري تحميل أترم الباقة...</div>
          ) : contentMode === 'SectionWithLessons' && directSections.length > 0 ? (
            directSections.map((section) => <SectionRow key={section.id} section={section} />)
          ) : (contentMode === 'LessonsOnly' || contentMode === 'SingleLesson') && directLessons.length > 0 ? (
            directLessons.map((lesson) => <LessonRow key={lesson.id} lesson={lesson} />)
          ) : contentMode === 'TermWithSections' && terms && terms.length > 0 ? (
            terms.map((term) => <TermRow key={term.id} term={term} />)
          ) : (
            <div className="text-sm text-[var(--admin-muted)] py-4 text-center">
              {contentMode === 'SectionWithLessons'
                ? 'لا توجد أقسام داخل هذا الترم.'
                : contentMode === 'LessonsOnly' || contentMode === 'SingleLesson'
                  ? `لا توجد حصص داخل ${contentRootLabel}.`
                  : 'لا توجد أترم في هذه الباقة.'}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────
export default function AdminContentPageClient({ mode }: { mode?: 'admin' | 'assistant' }) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const user = useAuthStore((state) => state.user);
  const canManageUsers = Boolean(user?.roles.includes('Admin') || user?.permissions.includes('users.manage'));
  const [packages, setPackages] = useState<PackageDto[]>([]);
  const [organizationalCourses, setOrganizationalCourses] = useState<OrganizationalCourseDto[]>([]);
  const [subjects, setSubjects] = useState<SubjectDto[]>([]);
  const [teachers, setTeachers] = useState<ContentTeacher[]>([]);
  const [summaryTeachers, setSummaryTeachers] = useState<ContentSummaryTeacherDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const loadSequenceRef = useRef(0);
  const [search, setSearch] = useState('');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('All');
  const [contentView, setContentView] = useState<'current' | 'archived'>('current');
  const selectedTeacherId = 'All';
  const activeTab = searchParams.get('view') === 'content' ? 'content' : 'summary';
  const activeTeacherId = searchParams.get('teacher');

  function navigateContentState(tab: 'summary' | 'content', teacherId: string | null = activeTeacherId) {
    const nextParams = new URLSearchParams(searchParams.toString());
    if (tab === 'content') nextParams.set('view', 'content');
    else nextParams.delete('view');

    if (teacherId) nextParams.set('teacher', teacherId);
    else nextParams.delete('teacher');

    const query = nextParams.toString();
    const nextUrl = query ? `${pathname}?${query}` : pathname;
    const currentUrl = searchParams.size > 0 ? `${pathname}?${searchParams}` : pathname;
    if (nextUrl !== currentUrl) router.push(nextUrl, { scroll: false });
  }

  const loadPackages = useCallback(async () => {
    const loadSequence = ++loadSequenceRef.current;
    try {
      setLoading(true);
      setLoadError('');
      const [packagesRes, subjectsRes, summaryTeachersRes, teachersRes, organizationalCoursesRes] = await Promise.all([
        contentService.getPackages(),
        teacherService.getSubjects(),
        contentService.getContentSummaryTeachers(),
        canManageUsers ? teacherService.getTeachers().catch(() => null) : Promise.resolve(null),
        contentService.getOrganizationalCourses(),
      ]);
      if (loadSequence !== loadSequenceRef.current) return;
      setPackages(packagesRes.data?.data ?? []);
      setOrganizationalCourses(organizationalCoursesRes.data.data ?? []);
      setSubjects(subjectsRes.data ?? []);
      const contentTeachers = summaryTeachersRes.data?.data ?? [];
      setSummaryTeachers(contentTeachers);
      setTeachers(teachersRes?.data ?? contentTeachers.map((teacher) => ({
        id: teacher.id,
        fullName: teacher.fullName,
        phoneNumber: '',
        profileImageUrl: teacher.profileImageUrl,
        specialization: teacher.specialization,
        subjectIds: teacher.subjectIds,
        subjectNames: teacher.subjectNames,
      })));
    } catch {
      if (loadSequence !== loadSequenceRef.current) return;
      setLoadError('تعذر تحميل بيانات المحتوى والمدرسين. حاول مرة أخرى.');
    } finally {
      if (loadSequence === loadSequenceRef.current) setLoading(false);
    }
  }, [canManageUsers]);

  useEffect(() => {
    void loadPackages();
    const cleanupCacheStore = registerCacheStore(CONTENT_CACHE_KEYS.packages, () => {}, () => void loadPackages());
    return () => {
      cleanupCacheStore();
      loadSequenceRef.current += 1;
    };
  }, [loadPackages]);

  // Filter packages based on search, subject, and teacher
  const matchingCoursePackageIds = new Set(organizationalCourses
    .flatMap(course => {
      if (!search.trim()) return [];
      const courseMatches = course.name.toLowerCase().includes(search.trim().toLowerCase());
      return course.groups.filter(group => courseMatches || group.name.includes(search.trim()))
        .flatMap(group => group.packageIds);
    }));
  const filtered = packages.filter((p) => {
    const matchesSearch = !search.trim() || p.name.toLowerCase().includes(search.trim().toLowerCase()) || matchingCoursePackageIds.has(p.id);
    const matchesSubject = selectedSubjectId === 'All' || p.subjectId === selectedSubjectId;
    const matchesTeacher = activeTeacherId ? p.teacherId === activeTeacherId : (selectedTeacherId === 'All' || p.teacherId === selectedTeacherId);
    const isArchived = (p.archiveMode ?? 'None') !== 'None';
    const matchesArchive = contentView === 'archived' ? isArchived : !isArchived;
    return matchesSearch && matchesSubject && matchesTeacher && matchesArchive;
  });

  // Filter teachers for the grid view
  const filteredTeachers = teachers.filter((t) => {
    const matchesSearch = !search.trim() || t.fullName.toLowerCase().includes(search.toLowerCase());
    const matchesSubject = selectedSubjectId === 'All' || t.subjectIds?.includes(selectedSubjectId);
    return matchesSearch && matchesSubject;
  });

  const scopedPackages = activeTeacherId
    ? packages.filter((pkg) => pkg.teacherId === activeTeacherId)
    : packages;
  const currentPackageCount = scopedPackages.filter((pkg) => (pkg.archiveMode ?? 'None') === 'None').length;
  const archivedPackageCount = scopedPackages.length - currentPackageCount;
  const activeTeacher = teachers.find(t => t.id === activeTeacherId);
  const activeSummaryTeacher = summaryTeachers.find(teacher => teacher.id === activeTeacherId);
  const activeTeacherName = activeTeacher?.fullName ?? activeSummaryTeacher?.fullName;
  const teacherOrganizationalCourses = organizationalCourses.filter(course => course.teacherId === activeTeacherId);
  const organizedPackageIds = new Set(teacherOrganizationalCourses.flatMap(course => course.groups.flatMap(group => group.packageIds)));

  const Shell = mode === 'assistant' ? AssistantShellChrome : AdminPage;
  const shellActivePath = mode === 'assistant' ? '/assistant/content' : '/admin/content';
  const isAssistantWorkspace = mode === 'assistant';

  return (
    <Shell
      activePath={shellActivePath as any}
      sectionLabel="إدارة المحتوى"
      pageTitle={isAssistantWorkspace ? 'إدارة المحتوى التعليمي' : 'المناهج التعليمية'}
      subtitle={activeTeacherName
        ? activeTab === 'summary'
          ? `ملخص الشراء والهدايا للمعلم: ${activeTeacherName}`
          : `إدارة باقات ومحتوى المعلم: ${activeTeacherName}`
        : activeTab === 'summary'
          ? 'اختر المعلم لعرض ملخص الشراء والهدايا الخاص به'
          : 'اختر المعلم أولاً لتصفح المحتوى الدراسي الخاص به'}
    >
      {loading ? (
        <AdminPageSkeleton />
      ) : loadError ? (
        <section className="flex min-h-[40vh] items-center justify-center px-4 py-8" role="alert" aria-live="assertive">
          <div className="w-full max-w-md rounded-2xl border border-[var(--admin-border)] bg-[var(--admin-card)] p-6 text-center sm:p-8">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--admin-danger-10)] text-[var(--admin-danger)]">
              <AlertTriangle className="h-6 w-6" aria-hidden="true" />
            </div>
            <h2 className="text-xl font-black text-[var(--admin-text)]">تعذر تحميل صفحة المحتوى</h2>
            <p className="mt-2 text-sm font-medium leading-7 text-[var(--admin-muted)]">{loadError}</p>
            <button type="button" onClick={() => void loadPackages()} className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--admin-primary)] px-6 text-sm font-bold text-[var(--admin-primary-contrast)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-primary)] focus-visible:ring-offset-2">
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              إعادة المحاولة
            </button>
          </div>
        </section>
      ) : (
        <div className="space-y-8 animate-[fadeIn_0.3s_ease-out]">
          <AdminTabBar
            tabs={[
              { key: 'summary', label: 'الملخص', icon: BarChart3 },
              { key: 'content', label: 'المحتوى', icon: Layers3 },
            ]}
            activeTab={activeTab}
            onSelect={(tab) => navigateContentState(tab)}
          />

          {activeTab === 'summary' ? (
            <ContentSummaryPanel
              scope="admin"
              teacherOptions={summaryTeachers}
              selectedTeacherId={activeTeacherId}
              onSelectTeacher={(teacherId) => navigateContentState('summary', teacherId)}
              onClearTeacher={() => navigateContentState('summary', null)}
            />
          ) : (
            <>
          {mode !== 'assistant' && user?.roles.includes('Admin') && (
            <div className="flex justify-end">
              <Link
                href="/admin/content/video-types"
                className="inline-flex h-11 items-center gap-2 rounded-lg bg-[var(--admin-card)] px-4 text-sm font-bold text-[var(--admin-primary)] transition-colors duration-200 hover:bg-[var(--admin-primary-15)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-primary)]"
              >
                <Tags className="h-4 w-4" aria-hidden="true" />
                إدارة أنواع الفيديو
              </Link>
            </div>
          )}

          {activeTeacher ? (
            /* Scoped Teacher View */
            <div className="space-y-6">
              <div className="flex items-center justify-between border-b border-[var(--admin-border)]/40 pb-4">
                <NeumorphButton
                  intent="primary"
                  size="md"
                  pill
                  onClick={() => {
                    navigateContentState('content', null);
                    setSearch('');
                  }}
                  className="flex items-center gap-1.5"
                >
                  <ChevronLeft className="h-4 w-4 rotate-180" />
                  العودة لقائمة المعلمين
                </NeumorphButton>

                <div className="flex items-center gap-3">
                  {activeTeacher.profileImageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={resolveMediaUrl(activeTeacher.profileImageUrl)}
                      alt={activeTeacher.fullName}
                      className="w-10 h-10 rounded-xl object-cover border border-[var(--admin-border)]"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-xl bg-[var(--admin-primary-15)] flex items-center justify-center text-[var(--admin-primary)] font-black text-sm">
                      {activeTeacher.fullName[0]}
                    </div>
                  )}
                  <div className="text-right">
                    <p className="text-sm font-black text-[var(--admin-text)] leading-tight">{activeTeacher.fullName}</p>
                    <p className="text-xs text-[var(--admin-muted)] mt-0.5">{activeTeacher.phoneNumber}</p>
                  </div>
                </div>
              </div>

              {/* Stats for Teacher */}
              <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
                <AdminStatCard variant="accent" icon={BookOpenText} label="باقات المعلم" value={filtered.length} />
                <AdminStatCard variant="light" icon={Sparkles} label="إيرادات الباقات" value={`${filtered.reduce((s, p) => s + p.price, 0)} ج`} />
                <AdminStatCard variant="muted" icon={Video} label="الباقات النشطة" value={filtered.length} />
              </div>

              {/* Search & Subject filter */}
              <div className="grid grid-cols-2 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-card)] p-1" role="tablist" aria-label="حالة المحتوى">
                <button type="button" role="tab" aria-selected={contentView === 'current'} onClick={() => setContentView('current')} className={`min-h-11 rounded-lg px-4 text-sm font-black ${contentView === 'current' ? 'bg-[var(--admin-primary)] text-white' : 'text-[var(--admin-muted)]'}`}>
                  المحتوى الحالي ({currentPackageCount})
                </button>
                <button type="button" role="tab" aria-selected={contentView === 'archived'} onClick={() => setContentView('archived')} className={`min-h-11 rounded-lg px-4 text-sm font-black ${contentView === 'archived' ? 'bg-amber-700 text-white' : 'text-[var(--admin-muted)]'}`}>
                  المؤرشف ({archivedPackageCount})
                </button>
              </div>

              {/* Search & Subject filter */}
              <div className="flex flex-col gap-4 md:flex-row md:items-center">
                <div className="relative flex-1">
                  <Search className="absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--admin-muted)]" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="ابحث في الباقات..."
                    className="admin-input pr-11"
                  />
                </div>

                <div className="min-w-[200px]">
                  <Dropdown
                    value={selectedSubjectId}
                    onChange={(val) => {
                      const stringVal = Array.isArray(val) ? val[0] : val;
                      setSelectedSubjectId(stringVal);
                    }}
                    options={[
                      { value: 'All', label: 'كل المواد' },
                      ...subjects.filter(s => activeTeacher?.subjectIds?.includes(s.id)).map((sub) => ({
                        value: sub.id,
                        label: sub.name,
                      }))
                    ]}
                    className="w-full"
                  />
                </div>
              </div>

              {/* Package list */}
              <div className="space-y-4">
                {filtered.length > 0 ? (
                  <>
                    {teacherOrganizationalCourses.map(course => (
                      <OrganizationalCourseTree key={course.id} course={course} packages={filtered}
                        renderPackage={pkg => <PackageCard key={pkg.id} pkg={pkg} onChanged={loadPackages} />} />
                    ))}
                    {filtered.filter(pkg => !organizedPackageIds.has(pkg.id)).map(pkg => (
                      <PackageCard key={pkg.id} pkg={pkg} onChanged={loadPackages} />
                    ))}
                  </>
                ) : (
                  <div className="text-center py-10 rounded-2xl border border-dashed border-[var(--admin-border)] bg-[var(--admin-card-soft)] text-sm text-[var(--admin-muted)] font-bold">
                    لا توجد باقات مضافة لهذا المعلم تلتزم بشروط الفلترة.
                  </div>
                )}
                <CreatePackageRow
                  onSuccess={loadPackages}
                  teachers={teachers}
                  subjects={subjects}
                  activeTeacherId={activeTeacherId}
                />
              </div>
            </div>
          ) : (
            /* Grid View of all Teachers */
            <div className="space-y-6">
              {/* Stats for Content */}
              <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
                <AdminStatCard variant="accent" icon={BookOpenText} label="إجمالي الباقات" value={packages.length} />
                <AdminStatCard variant="light" icon={Sparkles} label="إجمالي المعلمين" value={teachers.length} />
                <AdminStatCard variant="muted" icon={Video} label="إجمالي المواد" value={subjects.length} />
              </div>

              {/* Search & Subject filter */}
              <div className="flex flex-col gap-4 md:flex-row md:items-center">
                <div className="relative flex-1">
                  <Search className="absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--admin-muted)]" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="ابحث عن معلم بالاسم..."
                    className="admin-input pr-11"
                  />
                </div>

                <div className="min-w-[200px]">
                  <Dropdown
                    value={selectedSubjectId}
                    onChange={(val) => {
                      const stringVal = Array.isArray(val) ? val[0] : val;
                      setSelectedSubjectId(stringVal);
                    }}
                    options={[
                      { value: 'All', label: 'كل المواد' },
                      ...subjects.map((sub) => ({
                        value: sub.id,
                        label: sub.name,
                      }))
                    ]}
                    className="w-full"
                  />
                </div>
              </div>

              {/* Teacher Cards Grid */}
              {filteredTeachers.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {filteredTeachers.map((teacher) => {
                    const teacherPackagesCount = packages.filter(p => p.teacherId === teacher.id).length;
                    const gradeList = teacher.specialization ? teacher.specialization.split(',') : [];
                    const teacherSubjects = subjects.filter(s => teacher.subjectIds?.includes(s.id));

                    return (
                      <div
                        key={teacher.id}
                        onClick={() => {
                          navigateContentState('content', teacher.id);
                          setSelectedSubjectId('All');
                          setSearch('');
                        }}
                        className="group relative overflow-hidden rounded-3xl border border-[var(--admin-border)] bg-[var(--admin-card-strong)] p-6 shadow-sm transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-300 hover:-translate-y-1 hover:border-[var(--admin-primary)] hover:shadow-md cursor-pointer flex flex-col justify-between min-h-[220px]"
                      >
                        <div>
                          <div className="flex items-center gap-4 mb-4">
                            {teacher.profileImageUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={resolveMediaUrl(teacher.profileImageUrl)}
                                alt={teacher.fullName}
                                className="w-14 h-14 rounded-2xl object-cover border border-[var(--admin-border)] shadow-sm"
                              />
                            ) : (
                              <div className="w-14 h-14 rounded-2xl bg-[var(--admin-primary-15)] flex items-center justify-center text-[var(--admin-primary)] font-black text-xl shadow-sm">
                                {teacher.fullName[0]}
                              </div>
                            )}
                            <div>
                              <h3 className="font-black text-[var(--admin-text)] text-base group-hover:text-[var(--admin-primary)] transition-colors">
                                {teacher.fullName}
                              </h3>
                              <p className="text-xs text-[var(--admin-muted)] font-mono mt-0.5">{teacher.phoneNumber}</p>
                            </div>
                          </div>

                          {/* Taught Grades */}
                          <div className="mb-3">
                            <p className="text-xs font-bold text-[var(--admin-muted)] mb-1">الصفوف الدراسية:</p>
                            <div className="flex flex-wrap gap-1">
                              {gradeList.length > 0 ? (
                                gradeList.map((val, idx) => (
                                  <span key={idx} className="inline-flex rounded-full bg-[var(--admin-primary-15)] px-2 py-0.5 text-xs font-bold text-[var(--admin-primary)] border border-[var(--admin-primary)]/10">
                                    {GRADE_NAMES[val] || val}
                                  </span>
                                ))
                              ) : (
                                <span className="text-xs text-red-500 font-bold">غير محدد</span>
                              )}
                            </div>
                          </div>

                          {/* Subjects */}
                          <div className="mb-4">
                            <p className="text-xs font-bold text-[var(--admin-muted)] mb-1">المواد الدراسية:</p>
                            <div className="flex flex-wrap gap-1">
                              {teacherSubjects.length > 0 ? (
                                teacherSubjects.map((sub) => (
                                  <span key={sub.id} className="inline-flex rounded-full bg-[var(--admin-primary-15)] px-2 py-0.5 text-xs font-bold text-[var(--admin-primary)] border border-[var(--admin-primary)]/10">
                                    {sub.name}
                                  </span>
                                ))
                              ) : (
                                <span className="text-xs text-[var(--admin-muted)]">—</span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="pt-4 border-t border-[var(--admin-border)] flex items-center justify-between mt-auto">
                          <span className="text-xs font-bold text-[var(--admin-muted)]">إجمالي الباقات:</span>
                          <span className="text-sm font-black text-[var(--admin-primary)] bg-[var(--admin-primary-15)] px-2.5 py-1 rounded-xl">
                            {teacherPackagesCount} باقات
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-center py-20 rounded-2xl border border-[var(--admin-border)] bg-[var(--admin-card)]/50 text-[var(--admin-muted)] font-bold text-sm">
                  لا توجد نتائج مطابقة لفلترة المعلمين.
                </div>
              )}
            </div>
          )}

            </>
          )}

        </div>
      )}
    </Shell>
  );
}
