"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, BookOpenText, PlaySquare, FileText, ClipboardList, BookCheck, MessageSquareText, Users } from "lucide-react";
import { AdminStatCard, AdminTabBar, AdminTab, LessonVideoList, AddResourceForm, LessonResourceList, UnifiedAssessmentBuilder, HomeworkComingSoonSettings, AdminPageSkeleton, LessonCommentsModerationTab, EntityOverviewDashboard, AttachedExamViewer, AttachedHomeworkViewer, ContentSubscribersTab } from "@/components/admin";
import { TeacherPage } from "@/components/teacher/TeacherShellChrome";
import { TeacherVideoExamsTab } from "@/components/teacher/TeacherVideoExamsTab";
import type { LessonCockpitDto } from "@/services/admin-service";
import { ContentTitleEditor } from "@/components/content/ContentTitleEditor";
import { ContentArchiveControl } from "@/components/admin/ContentArchiveControl";
import { teacherService } from "@/services/teacher-service";
import toast from "react-hot-toast";

type ActiveTab = "overview" | "videos" | "video-exams" | "resources" | "homework" | "exam" | "comments" | "subscribers";

const TAB_OPTIONS: AdminTab<ActiveTab>[] = [
  { key: "overview", label: "نظرة عامة", icon: BookOpenText },
  { key: "videos", label: "الفيديوهات", icon: PlaySquare },
  { key: "video-exams", label: "امتحانات البارتات", icon: BookCheck },
  { key: "comments", label: "التعليقات", icon: MessageSquareText },
  { key: "subscribers", label: "الطلاب المشتركون", icon: Users },
  { key: "resources", label: "المذكرات والملفات", icon: FileText },
  { key: "homework", label: "الواجبات", icon: ClipboardList },
  { key: "exam", label: "الامتحان المرفق", icon: BookCheck },
];

export default function TeacherLessonProfilePageClient(props: { params: { id: string } }) {
  const params = props.params;
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<ActiveTab>("overview");
  const [lesson, setLesson] = useState<LessonCockpitDto | null>(null);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const res = await teacherService.getLessonCockpit(params.id);
      setLesson(res.data ?? null);
    } catch {
      toast.error("تعذر تحميل بيانات الحصة");
    } finally {
      setLoading(false);
    }
  }, [params.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  if (loading) {
    return (
      <TeacherPage
        activePath="/teacher/packages"
        sectionLabel="إدارة المحتوى"
        pageTitle="جاري التحميل..."
        subtitle="الرجاء الانتظار"
      >
        <AdminPageSkeleton />
      </TeacherPage>
    );
  }

  if (!lesson) {
     return (
        <TeacherPage
            activePath="/teacher/packages"
            sectionLabel="إدارة المحتوى"
            pageTitle="خطأ"
            subtitle="الحصة غير موجودة"
        >
            <div className="p-8 text-center text-[var(--admin-muted)]">
                لا يمكن العثور على الحصة المطلوبة
            </div>
        </TeacherPage>
     )
  }

  const primaryHomework = lesson.homework?.[0];
  const homeworkIsStillDraft = Boolean(
    primaryHomework && (!primaryHomework.isActive || primaryHomework.questionCount === 0)
  );

  return (
    <TeacherPage
      activePath="/teacher/packages"
      sectionLabel="إدارة المحتوى ▸ الحصص"
      pageTitle={lesson.title}
      subtitle={lesson.summary || "إدارة محتويات وإعدادات الحصة"}
      action={
        <div className="flex w-full flex-wrap items-center gap-3">
        <ContentArchiveControl
          targetType="Lesson"
          targetId={lesson.lessonId}
          title={lesson.title}
          archiveMode={lesson.archiveMode}
          subscriberCutoffUtc={lesson.subscriberCutoffUtc}
          onArchive={(mode, options) => teacherService.setLessonArchiveState(lesson.lessonId, mode, options)}
          onChanged={loadData}
        />
        <ContentTitleEditor title={lesson.title} label="اسم الحصة" onSave={async (title) => {
          await teacherService.renameLesson(lesson.lessonId, title);
          setLesson((current) => current ? { ...current, title } : current);
          toast.success("تم حفظ اسم الحصة");
        }} />
        <button
          onClick={() => router.back()}
          className="inline-flex w-fit items-center gap-2 rounded-full bg-[var(--admin-card-strong)] px-6 py-3 text-sm font-bold text-[var(--admin-text)] shadow-sm border border-[var(--admin-border)] transition hover:bg-[var(--admin-hover)]"
        >
          <ArrowRight className="h-4 w-4" /> عودة للقائمة
        </button>
        </div>
      }
    >
      <section className="mb-12 grid grid-cols-1 gap-6 md:grid-cols-4">
        <AdminStatCard variant="accent" icon={BookOpenText} label="معرف الحصة" value={lesson.lessonId.split("-")[0]} />
        <AdminStatCard variant="light" icon={PlaySquare} label="الفيديوهات" value={`${lesson.videos?.length || 0}`} />
        <AdminStatCard variant="muted" icon={MessageSquareText} label="تعليقات قيد المراجعة" value={`${lesson.commentsSummary?.pending || 0}`} />
        <AdminStatCard variant="accent" icon={ClipboardList} label="الواجبات" value={`${lesson.homework?.length || 0}`} />
      </section>

      <div className="mb-8">
        <AdminTabBar tabs={TAB_OPTIONS} activeTab={activeTab} onSelect={setActiveTab} />
      </div>

      {activeTab === "overview" && (
        <EntityOverviewDashboard 
          entityType="حصة" 
          details={{ title: lesson.title, description: lesson.summary }} 
        />
      )}
      
      {activeTab === "videos" && (
        <div className="space-y-6">
          <div className="rounded-3xl border border-[var(--admin-border)] bg-[var(--admin-card)] p-6 shadow-sm">
            <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-xl font-bold text-[var(--admin-text)]">فيديوهات الحصة ({lesson.videos?.length || 0})</h3>
                <p className="mt-1 text-sm font-medium text-[var(--admin-muted)]">
                  يمكنك تعديل اسم الفيديو ومعاينته هنا.
                </p>
              </div>
            </div>
            <LessonVideoList
              videos={lesson.videos || []}
              lessonId={lesson.lessonId}
              onRefresh={loadData}
              readOnly
              showProviderDetails={false}
              onRenameTitle={async (videoId, title) => {
                await teacherService.renameVideo(videoId, title);
                setLesson((current) => current ? {
                  ...current, videos: current.videos.map((video) => video.id === videoId ? { ...video, title } : video),
                } : current);
                toast.success("تم حفظ اسم الفيديو");
              }}
            />
          </div>
        </div>
      )}

      {activeTab === "video-exams" && (
        <TeacherVideoExamsTab lessonId={lesson.lessonId} videos={lesson.videos || []} onRefresh={loadData} />
      )}

      {activeTab === "comments" && (
        <LessonCommentsModerationTab
          lessonId={lesson.lessonId}
          pendingCount={lesson.commentsSummary?.pending || 0}
          onRefresh={loadData}
          moderationApi={teacherService}
        />
      )}

      {activeTab === "subscribers" && (
        <ContentSubscribersTab contentType="lesson" contentId={lesson.lessonId} contentName={lesson.title} surface="teacher" />
      )}

      {activeTab === "resources" && (
        <div className="space-y-6">
          <div className="rounded-3xl border border-[var(--admin-border)] bg-[var(--admin-card)] p-6 shadow-sm">
            <h3 className="mb-4 text-xl font-bold text-[var(--admin-text)]">إضافة ملف أو مذكرة</h3>
            <AddResourceForm lessonId={lesson.lessonId} onSuccess={loadData} />
          </div>
          
          <div className="rounded-3xl border border-[var(--admin-border)] bg-[var(--admin-card)] p-6 shadow-sm">
            <h3 className="mb-6 text-xl font-bold text-[var(--admin-text)]">الملفات المرفقة ({lesson.resources?.length || 0})</h3>
            <LessonResourceList resources={lesson.resources || []} />
          </div>
        </div>
      )}

      {activeTab === "homework" && (
        <div className="space-y-6">
          {homeworkIsStillDraft && (
            <HomeworkComingSoonSettings
              lessonId={lesson.lessonId}
              expectedOn={lesson.homeworkComingSoonOn}
              onSaved={loadData}
            />
          )}
          {primaryHomework ? (
            <AttachedHomeworkViewer
              homeworkId={primaryHomework.id}
              surface="teacher"
              onStatusChanged={loadData}
            />
          ) : (
            <div className="rounded-3xl border border-[var(--admin-border)] bg-[var(--admin-card)] p-6 shadow-sm">
              <h3 className="mb-4 text-xl font-bold text-[var(--admin-text)]">إضافة واجب جديد</h3>
              <UnifiedAssessmentBuilder
                type="homework"
                lessonId={lesson.lessonId}
                initialHomeworkComingSoonOn={lesson.homeworkComingSoonOn}
                onSuccess={loadData}
                surface="teacher"
              />
            </div>
          )}
        </div>
      )}

      {activeTab === "exam" && (
        <div className="space-y-6 animate-in slide-in-from-bottom-2 fade-in">
          {lesson.examId ? (
            <AttachedExamViewer 
              examId={lesson.examId} 
              surface="teacher"
            />
          ) : (
            <>
              <div className="rounded-3xl border border-[var(--admin-border)] bg-[var(--admin-card)] p-8 shadow-sm">
                <h3 className="mb-6 text-xl font-bold text-[var(--admin-text)] flex items-center gap-3">
                  <BookCheck className="h-6 w-6 text-[var(--admin-primary)]" />
                  إنشاء امتحان للحصة
                </h3>
                <UnifiedAssessmentBuilder type="exam" lessonId={lesson.lessonId} videos={lesson.videos || []} onSuccess={loadData} forceTargetType="Lesson" surface="teacher" />
              </div>
            </>
          )}
        </div>
      )}
    </TeacherPage>
  );
}
