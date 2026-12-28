import type { AssessmentParentNotificationSettings, ExamQuestionMix } from './assessment-revision-service';
import apiClient from './api-client';
import type { BunnyPlaybackMode } from '@/lib/bunny-playback-mode';
import { getSurfaceName } from '@/packages/surface-runtime/config';
import type {
  CodeAccountingTiming,
  CodeRevenueAllocationMode,
  CodeRevenueOwner,
  CodeType,
} from './code-service';
import type {
  AcademicScopePayload,
  AcademicScopeSummary,
} from '@/lib/academic-labels';
import type { AiOutputLanguage } from '@/lib/ai-output-language';
import type {
  PackageContentMode,
  PackageDirectLessonDto,
  PackageDirectSectionDto,
  TermDto,
} from './content-service';
import type { LessonMimGameStateDto } from '@/lib/mim-game-contract';

export interface TeacherProfileStatsDto {
  packagesCount: number;
  studentsCount: number;
  activeStudentsCount: number;
  totalEarnings: number;
  currentBalance: number;
  examsCount: number;
  essaysPendingCount: number;
  essaysGradedCount: number;
  codeGroupsCount: number;
  questionBankItemsCount: number;
  packageSales: Array<{
    packageId: string;
    packageName: string;
    packageBuyers: number;
    termBuyers: number;
    sectionBuyers: number;
    lessonBuyers: number;
    purchasedStudents: number;
    giftStudents: number;
  }>;
}

export type VideoProvider = 'YouTube' | 'youtube' | 'vk' | 'bunny' | 'vcdn';

export type ContentArchiveMode = 'None' | 'ActiveSubscribersOnly' | 'HiddenFromEveryone';
export type ContentArchiveTargetType =
  | 'Package'
  | 'Term'
  | 'Section'
  | 'Lesson'
  | 'Video'
  | 'Resource'
  | 'Exam'
  | 'Homework';

export interface VideoTypeDto {
  id: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  assignedVideoCount: number;
  createdAt: string;
  updatedAt?: string | null;
}

export interface CreateVideoTypePayload {
  name: string;
  sortOrder: number;
  isActive: boolean;
}

export interface UpdateVideoTypePayload {
  name: string;
  sortOrder: number;
}

export type CreateVideoPayload = {
  lessonId: string;
  title: string;
  provider: VideoProvider;
  urlOrEmbedCode: string;
  order: number;
  limit: number;
  videoTypeId: string;
  isActive?: boolean;
  bunnyStreamLibraryId?: string | null;
  bunnyPlaybackMode?: 0 | 1;
  youTubeQualityEnabled?: boolean;
  youTubeHlsEnabled?: boolean;
};

export type UpdateVideoPayload = Omit<
  CreateVideoPayload,
  'lessonId'
> & { preserveSourceDerivedData?: boolean };

export type BunnyTusUploadRequest = {
  teacherId?: string;
  packageId?: string;
  lessonId: string;
  title: string;
  order: number;
  maxWatchCount: number;
  videoTypeId: string;
  fileName?: string;
  fileSizeBytes?: number;
  bunnyStreamLibraryId: string;
  isActive: boolean;
  existingLessonVideoId?: string;
  bunnyPlaybackMode?: 0 | 1;
};

export type BunnyTusUploadSession = {
  lessonVideoId: string;
  bunnyVideoAssetId: string;
  bunnyVideoGuid: string;
  libraryId: number;
  tusEndpoint: string;
  authorizationSignature: string;
  authorizationExpire: number;
  uploadHeaders: Record<string, string>;
  status: string;
};

export type BunnyFetchVideoRequest = {
  teacherId?: string;
  packageId?: string;
  lessonId: string;
  title: string;
  order: number;
  maxWatchCount: number;
  videoTypeId: string;
  sourceUrl: string;
  bunnyStreamLibraryId: string;
  isActive: boolean;
  existingLessonVideoId?: string;
  bunnyPlaybackMode?: 0 | 1;
};

export interface BunnyLibraryReferenceDto {
  id: string;
  name: string;
  libraryId: string;
  isActive: boolean;
  apiKeyConfigured: boolean;
  hlsConfigured: boolean;
}

export interface BunnyLibraryDto extends BunnyLibraryReferenceDto {
  hlsCdnHostname?: string | null;
  assignedVideoCount: number;
  lastValidatedAtUtc?: string | null;
  createdAt: string;
  updatedAt?: string | null;
}

interface BunnyLibraryPayloadBase {
  name: string;
  libraryId: string;
  isActive: boolean;
  hlsCdnHostname?: string;
  hlsTokenKey?: string;
}

export interface CreateBunnyLibraryPayload extends BunnyLibraryPayloadBase {
  apiKey: string;
}

export interface UpdateBunnyLibraryPayload extends BunnyLibraryPayloadBase {
  apiKey?: string;
}

export type BunnyUploadStatus = {
  assetId: string;
  lessonVideoId: string;
  status: string;
  encodeProgress?: number;
  message?: string;
};

export type BunnyCostReport = {
  periodStart: string;
  periodEnd: string;
  platformTotalCostUsd: number;
  platformStorageBytes: number;
  platformBandwidthBytes: number;
  estimatedBandwidthCount: number;
  videos: Array<{
    lessonVideoId: string;
    bunnyVideoAssetId: string;
    title: string;
    teacherId: string;
    packageId: string;
    storageBytes: number;
    bandwidthBytes: number;
    storageCostUsd: number;
    bandwidthCostUsd: number;
    totalCostUsd: number;
    isBandwidthEstimated: boolean;
    bandwidthSource: string;
  }>;
  teachers: Array<{
    id: string;
    name: string;
    storageBytes: number;
    bandwidthBytes: number;
    totalCostUsd: number;
  }>;
  packages: Array<{
    id: string;
    name: string;
    storageBytes: number;
    bandwidthBytes: number;
    totalCostUsd: number;
  }>;
};

export interface ApiResponse<T = any> {
  data: T;
  success: boolean;
  message: string;
}

export interface WhatsAppTestMessagePayload {
  recipientPhoneNumber: string;
  messageType: 'template' | 'text';
  textBody?: string;
  templateName?: string;
  templateLanguage?: string;
  parentName?: string;
  studentName?: string;
  score?: string;
  totalScore?: string;
  subject?: string;
  lecture?: string;
}

export interface WhatsAppTestMessageResult {
  success: boolean;
  message: string;
  recipientPhoneNumber: string;
  metaMessageId?: string | null;
  statusCode: number;
  errorCode?: string | null;
}

export interface WhatsAppExamResultMessagePayload {
  attemptId: string;
  recipientPhoneNumber?: string;
}

export interface WhatsAppExamResultPreview {
  attemptId: string;
  recipientPhoneNumber: string;
  parentName: string;
  studentName: string;
  score: string;
  totalScore: string;
  subject: string;
  lecture: string;
  isResultReady: boolean;
}

export interface WhatsAppExamResultMessageResult extends WhatsAppTestMessageResult {
  preview?: WhatsAppExamResultPreview | null;
}

export interface ExamParentMessageState {
  attemptId: string;
  status: string;
  failureCode: string | null;
  canRetry: boolean;
}

export interface ExamParentMessageSummary {
  enabled: boolean;
  configurationError: string | null;
  retryableCount: number;
  pendingCount: number;
  deliveredCount: number;
  failedCount: number;
  notSentCount: number;
  awaitingDeliveryCount: number;
  uncertainCount: number;
  attempts: ExamParentMessageState[];
}

export interface ExamGradeMessageList {
  page: number;
  pageSize: number;
  totalCount: number;
  items: { examId: string; title: string; teacherName: string; createdAt: string; finalResultCount: number }[];
}

export interface AssessmentParentRecoveryPreview {
  eligibleCount: number;
  cohortFingerprint: string;
  excludedByReason: Record<string, number>;
  alreadyApplied: boolean;
}

export interface AssessmentParentRecoveryStatus {
  operationId: string;
  total: number;
  pending: number;
  sending: number;
  sent: number;
  failed: number;
  skipped: number;
  uncertain: number;
}

export type ContentImageType = 'package' | 'term' | 'section';

export interface AdminUserListDto {
  id: string;
  phoneNumber: string;
  status: string;
  fullName: string;
  grade: string;
  track: string;
  createdAt: string;
  roles: string[];
  studentCode?: string;
  parentTrackingCode?: string;
  dateOfBirth?: string;
  gender?: string;
  educationStage?: string;
  isFatherAlive?: boolean;
  isMotherAlive?: boolean;
  governorate?: string;
  district?: string; // NEW
  address?: string;
  secondaryPhone?: string; // NEW
  secondaryParentPhone?: string; // NEW
  parentPhone?: string;
  motherPhone?: string;
  schoolName?: string;
  schoolType?: string;
  nationality?: string;
  fatherDateOfBirth?: string;
  motherDateOfBirth?: string;
  suspensionReason?: string;
  avatarSlug?: string | null;
  currentBalance?: number;
  scopedBalances: Array<{
    teacherId?: string | null;
    teacherName: string;
    availableAmount: number;
  }>;
}

export interface AdminUserFilters {
  search?: string;
  educationStage?: string;
  gradeLevel?: string;
  studyTrack?: string;
  gender?: string;
  governorate?: string;
  role?: string;
  staffOnly?: boolean;
}

export interface PagedResult<T> {
  items: T[];
  totalCount: number;
  page: number;
  pageSize: number;
}

export interface DeviceDto {
  id: string;
  fingerprint: string;
  browser: string;
  os: string;
  lastUsedAt: string;
  isActive: boolean;
}

export interface UserAuditLogDto {
  id: string;
  action: string;
  entityType: string;
  entityId?: string;
  oldValues?: string;
  newValues?: string;
  ipAddress?: string;
  createdAt: string;
}

export interface CodeGroupDto {
  id: string;
  name: string;
  createdAt: string;
  codeType: CodeType;
  packageId?: string;
  termId?: string;
  contentSectionId?: string;
  lessonId?: string;
  examId?: string;
  publicExamProductId?: string;
  videoTypeId?: string;
  includeFutureVideos: boolean;
  balanceAmount?: number | null;
  expiresAt?: string | null;
  expireActivatedAccess: boolean;
  discountPercentage?: number | null;
  revenueOwner?: CodeRevenueOwner | null;
  revenueAllocationMode?: CodeRevenueAllocationMode | 'CommissionRate' | null;
  revenueAllocationValue?: number | null;
  accountingTiming: CodeAccountingTiming;
  accountingRecordedAt?: string | null;
  codeCount: number;
  usedCount: number;
  teacherId?: string | null;
  academicScopes?: AcademicScopeSummary[] | null;
}

export interface UpdateCodeGroupSettingsPayload {
  name?: string;
  teacherId?: string | null;
  expiresAt?: string | null;
  revenueOwner?: CodeRevenueOwner | null;
  revenueAllocationMode?: CodeRevenueAllocationMode | 'CommissionRate' | null;
  revenueAllocationValue?: number | null;
  accountingTiming?: CodeAccountingTiming;
}

export interface RemoveUnusedCodesResponse {
  removedCount: number;
  keptUsedCount: number;
  groupDeleted: boolean;
}

export interface CodeDetailDto {
  code: string;
  serialNumber: number;
  isUsed: boolean;
  usedAt?: string;
  usedByUserId?: string;
  usedByStudentName?: string | null;
  usedByStudentPhone?: string | null;
  redemptionSummary: string;
}

export interface QuestionOptionDto {
  id: string;
  text: string;
  isCorrect: boolean;
}

export interface QuestionBankItemDto {
  id: string;
  text: string;
  type: number;
  defaultPoints: number;
  tags: string;
  audioUrl?: string; // New: Optional audio
  imageUrl?: string;
  writtenCorrection?: string; // New: Text correction
  hintText?: string; // New: Hint text available during practice
  baseText?: string; // For FindTheMistake
  mistakeStartIndex?: number; // For FindTheMistake
  mistakeEndIndex?: number; // For FindTheMistake
  options: QuestionOptionDto[];
  createdByTeacherId: string;
  subjectId: string;
}

export interface StudentPackageDto {
  id: string;
  accessGrantId: string;
  name: string;
  enrolledAt: string;
  expiresAt?: string | null;
  progress: number;
  isActive: boolean;
  purchaseMethod: string;
  price: number;
  purchaseOperationId?: string | null;
  teacherId?: string | null;
  teacherName?: string | null;
  paidAmount: number;
  platformShareAmount: number;
  teacherShareAmount: number;
  grantType?: string;
  cancelledByName?: string | null;
  cancelledAt?: string | null;
  cancellationReason?: string | null;
}

export interface StudentDeviceProfileDto {
  id: string;
  deviceName: string;
  lastActiveAt: string;
  isActive: boolean;
}

export interface StudentVideoOverrideDto {
  id: string;
  videoId: string;
  videoTitle?: string;
  originalLimit?: number;
  newLimit?: number;
  currentViews?: number;
  overrideBy?: string;
  createdAt?: string;
  addedViews?: number;
  reason?: string;
}

export interface StudentAuditLogDto {
  id: string;
  adminName: string;
  action: string;
  date: string;
  details: string | Record<string, unknown>;
  entityType?: string;
  entityId?: string;
  oldValues?: string;
  newValues?: string;
  ipAddress?: string;
}

export interface BalanceTransactionDto {
  id: string;
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  balanceScope: string;
  contentName?: string | null;
  transactionType: string;
  description: string;
  createdAt: string;
  adminName: string;
}

export interface AdminWatchRequestDto {
  id: string;
  userId: string;
  studentName: string;
  studentPhone: string;
  lessonVideoId: string;
  videoTitle: string;
  teacherName: string;
  packageName: string;
  termTitle: string;
  sectionTitle: string;
  lessonTitle: string;
  studentReason: string;
  status: number;
  createdAt: string;
  resolvedAt?: string | null;
  reason?: string | null;
  currentWatchCount: number;
  maxWatchCount: number;
  reachedLimit: boolean;
  baseWatchCount: number;
  videoDurationSeconds?: number | null;
  hasPreviousRequest: boolean;
}

export interface StudentProfileExtendedDto {
  id: string;
  fullName: string;
  phone: string;
  parentPhone?: string;
  secondaryPhone?: string;
  secondaryParentPhone?: string;
  district?: string;
  grade?: string;
  schoolName?: string;
  isActive: boolean;
  createdAt: string;

  // Personal fields
  dateOfBirth?: string;
  gender?: string;
  governorate?: string;
  address?: string;
  studentCode?: string;
  parentTrackingCode?: string;
  isProfileComplete?: boolean;

  // Academic fields
  educationStage?: string;
  studyTrack?: string;

  // Parent/Family fields (V2)
  nationality?: string;
  motherPhone?: string;
  fatherDateOfBirth?: string;
  motherDateOfBirth?: string;
  schoolType?: string;
  isFatherAlive?: boolean;
  isMotherAlive?: boolean;

  gamification?: {
    totalPoints: number;
    globalRank: number;
    level: number;
    title: string;
    recentBadges: string[];
  };
  packages: StudentPackageDto[];
  devices: StudentDeviceProfileDto[];
  overrides: StudentVideoOverrideDto[];
  watchTracking: {
    totalWatchedSeconds: number;
    totalActualWatchedSeconds: number;
    averagePlaybackRate: number;
    watchedVideosCount: number;
    activities: Array<{
      learningWatchedSeconds?: number;
      durationSeconds?: number | null;
      isCompleted?: boolean;
      sessions?: Array<{ id: string; startedAt: string; actualWatchedSeconds: number; durationSeconds: number | null }>;
      lessonVideoId: string;
      videoTitle: string;
      videoOrder: number;
      lessonId: string;
      lessonTitle: string;
      packageName?: string;
      termTitle?: string;
      watchCount: number;
      maxWatchCount: number;
      watchedSeconds: number;
      actualWatchedSeconds: number;
      lastPlaybackRate: number;
      averagePlaybackRate: number;
      playbackRateSeconds?: Record<string, number>;
      isLocked: boolean;
      lastWatchedAt: string | null;
    }>;
  };
  examHistory: Array<{
    attemptId: string;
    examId: string;
    title: string;
    packageName?: string | null;
    lessonTitle?: string | null;
    score: number;
    totalScore: number;
    hasFinalGrade: boolean;
    isPassed: boolean;
    isTimeExpired: boolean;
    status: 'InProgress' | 'PendingReview' | 'Graded';
    evaluation?: string | null;
    attemptedAt: string;
  }>;
  homeworkHistory: Array<{
    submissionId: string;
    homeworkId: string;
    title: string;
    packageName?: string | null;
    lessonTitle?: string | null;
    score: number;
    totalScore: number;
    hasFinalGrade: boolean;
    status: 'InProgress' | 'PendingReview' | 'Graded' | 'Missed';
    evaluation?: string | null;
    attemptedAt: string;
  }>;
  currentBalance: number;
  promotionalBalances: Array<{
    teacherId?: string | null;
    teacherName: string;
    availableAmount: number;
    originalAmount: number;
    consumedAmount: number;
    nearestExpiresAt?: string | null;
  }>;
  balanceTransactions: BalanceTransactionDto[];
  rechargeRequests: Array<{
    id: string;
    amount: number;
    balanceScope: string;
    walletLabel: string;
    walletPhoneNumber: string;
    senderPhoneNumber: string;
    status: string;
    hasMatchedSms: boolean;
    createdAt: string;
    resolvedAt?: string | null;
    rejectionReason?: string | null;
  }>;
  auditTrail: StudentAuditLogDto[];
  notes: Array<{
    id: string;
    content: string;
    adminName: string;
    isPinned: boolean;
    createdAt: string;
  }>;
}

export interface AdminTeacherOptionDto {
  id: string;
  userId: string;
  fullName: string;
  phoneNumber: string;
}

export interface StudentExamResultSummaryDto {
  attemptId: string;
  studentId: string;
  studentName: string;
  studentPhone: string;
  startedAt?: string;
  submittedAt?: string;
  scoreAchieved: number;
  evaluation: string;
  isPassed: boolean;
  isTimeExpired: boolean;
  totalScore: number;
}

export interface ExamQuestionSummaryDto {
  examQuestionId: string;
  questionBankItemId: string;
  text: string;
  type: string;
  points: number;
  baseText?: string | null;
  totalAttempts?: number;
  correctCount?: number;
  wrongCount?: number;
  correctPercentage?: number;
  audioUrl?: string | null;
  imageUrl?: string | null;
  writtenCorrection?: string | null;
  hintText?: string | null;
  mistakeStartIndex?: number | null;
  mistakeEndIndex?: number | null;
  options?: { id: string; text: string; isCorrect: boolean }[] | null;
}

export interface ExamDashboardDto {
  showAnswersToStudents?: boolean;
  examId: string;
  internalCode: string;
  title: string;
  description: string;
  questionCount: number;
  totalScore: number;
  passingScore: number;
  durationMinutes?: number;
  isActive: boolean;
  timePerQuestionSeconds?: number;
  attempts: StudentExamResultSummaryDto[];
  questions: ExamQuestionSummaryDto[];
  archiveMode: ContentArchiveMode;
  archivedAt?: string | null;
}

export interface StudentHomeworkResultSummaryDto {
  submissionId: string;
  studentId: string;
  studentName: string;
  studentPhone: string;
  startedAt: string;
  submittedAt?: string;
  scoreAchieved: number;
  status: string;
  evaluation: string;
}

export interface HomeworkQuestionSummaryDto {
  homeworkQuestionId: string;
  text: string;
  type: 'MCQ' | 'Essay' | 'FindTheMistake';
  points: number;
  baseText?: string | null;
  possibleAnswers?: string[] | null;
  correctAnswerKey?: string | null;
  audioUrl?: string | null;
  imageUrl?: string | null;
  writtenCorrection?: string | null;
  hintText?: string | null;
  mistakeStartIndex?: number | null;
  mistakeEndIndex?: number | null;
}

export interface HomeworkDashboardDto {
  homeworkId: string;
  lessonId: string;
  title: string;
  description?: string;
  questionCount: number;
  totalScore: number;
  passingScore: number;
  isMandatory: boolean;
  isActive: boolean;
  isRandomized: boolean;
  submissions: StudentHomeworkResultSummaryDto[];
  questions: HomeworkQuestionSummaryDto[];
  archiveMode: ContentArchiveMode;
  archivedAt?: string | null;
}

export interface AssessmentOcrQuestionDto {
  text: string;
  type: 'MCQ' | 'Essay' | 'FindTheMistake';
  points: number;
  order: number;
  options: { text: string; isCorrect: boolean }[];
  confidence: number;
}

export interface ModerationLessonCommentDto {
  parentCommentId?: string | null;
  parentBody?: string | null;
  id: string;
  lessonId: string;
  lessonTitle: string;
  teacherName: string;
  packageName: string;
  termTitle: string;
  sectionTitle: string;
  studentId: string;
  studentName: string;
  body: string;
  status: string;
  createdAt: string;
  reviewedAt?: string | null;
  reviewedByName?: string | null;
}

export interface ModerateLessonCommentResponse {
  id: string;
  status: string;
  reviewedAt?: string | null;
  reviewedByUserId?: string | null;
}

export interface ModerationCommunityPostDto {
  id: string;
  studentId: string;
  studentName: string;
  body: string;
  status: string;
  createdAt: string;
  reviewedAt?: string | null;
  reviewedByName?: string | null;
  commentCount: number;
  likeCount: number;
}

export interface ModerateCommunityPostResponse {
  id: string;
  status: string;
  reviewedAt?: string | null;
  reviewedByUserId?: string | null;
}

export interface ModerationCommunityCommentDto {
  id: string;
  postId: string;
  studentId: string;
  studentName: string;
  body: string;
  status: string;
  createdAt: string;
  reviewedAt?: string | null;
  reviewedByName?: string | null;
  rejectionReason?: string | null;
}

export interface ModerateCommunityCommentResponse {
  commentId: string;
  status: string;
  rejectionReason?: string | null;
}

export interface EssaySubmissionDto {
  id: string;
  studentId: string;
  questionId: string;
  answerText: string;
  audioUrl?: string;
  aiInitialScore?: number;
  aiFeedback?: string;
  status: string;
}

export interface LessonCockpitCommentSummaryDto {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
}

export interface LessonCockpitVideoTypeDto {
  id: string;
  name: string;
  isActive: boolean;
}

export interface LessonCockpitVideoChapterDto {
  id: string;
  title: string;
  startTime: number;
  endTime: number;
  summaryText: string;
  mindmapImageUrl?: string | null;
  isRegeneratingMindmap: boolean;
  order: number;
}

export interface MindmapStyleSelection {
  visualStyles: string[];
  teacherStyles: string[];
}

export interface LessonCockpitVideoDto {
  id: string;
  internalCode: string;
  title: string;
  provider: string;
  url: string;
  order: number;
  maxWatchCount: number;
  isProcessingAI: boolean;
  isProcessingMindmaps: boolean;
  isActive: boolean;
  hasCompletedAiAnalysis: boolean;
  bunnyPlaybackMode?: BunnyPlaybackMode;
  youTubeQualityEnabled?: boolean;
  youTubeHlsEnabled?: boolean;
  bunnyLibrary?: BunnyLibraryReferenceDto | null;
  bunnyStatus?: string | null;
  bunnyEncodeProgress?: number | null;
  pendingBunnyReplacement?: {
    assetId: string;
    status: string;
    encodeProgress?: number | null;
  } | null;
  lastBunnyReplacementOutcome?: {
    assetId: string;
    status: string;
    errorMessage?: string | null;
    retiredAtUtc?: string | null;
  } | null;
  videoType: LessonCockpitVideoTypeDto;
  examId?: string | null;
  exams?: { examId: string; title: string; archiveMode: ContentArchiveMode; archivedAt?: string | null }[] | null;
  chapters?: LessonCockpitVideoChapterDto[] | null;
  archiveMode: ContentArchiveMode;
  archivedAt?: string | null;
}

export interface LessonCockpitResourceDto {
  id: string;
  title: string;
  fileUrl: string;
  resourceType: string;
  archiveMode: ContentArchiveMode;
  archivedAt?: string | null;
}

export interface LessonCockpitHomeworkDto {
  id: string;
  title: string;
  isMandatory: boolean;
  isActive: boolean;
  questionCount: number;
  passingScoreThreshold?: number | null;
  archiveMode: ContentArchiveMode;
  archivedAt?: string | null;
}

export interface LessonCockpitDto {
  lessonId: string;
  internalCode: string;
  title: string;
  summary: string;
  examId?: string | null;
  price: number;
  order: number;
  archiveMode: ContentArchiveMode;
  archivedAt?: string | null;
  examArchiveMode: ContentArchiveMode;
  examArchivedAt?: string | null;
  videos: LessonCockpitVideoDto[];
  resources: LessonCockpitResourceDto[];
  homework: LessonCockpitHomeworkDto[];
  commentsSummary: LessonCockpitCommentSummaryDto;
  homeworkComingSoonOn?: string | null;
  subscriberCutoffUtc?: string | null;
}

export type PackageCodeProfileStatus = 'Draft' | 'Published' | 'Fallback';

export interface PackageCodeProfileDto {
  packageId: string;
  packageName: string;
  status: PackageCodeProfileStatus;
  isUsingFallback: boolean;
  heroEyebrow: string;
  heroTitle: string;
  heroDescription: string;
  offerTitle: string;
  offerDescription: string;
  activationTitle: string;
  activationDescription: string;
  supportTitle: string;
  supportDescription: string;
  themeAccentKey: string;
  publishedAt?: string | null;
  lastUpdatedAt?: string | null;
}

export interface PackageCodeProfilePayload {
  status: PackageCodeProfileStatus;
  heroEyebrow?: string;
  heroTitle?: string;
  heroDescription?: string;
  offerTitle?: string;
  offerDescription?: string;
  activationTitle?: string;
  activationDescription?: string;
  supportTitle?: string;
  supportDescription?: string;
  themeAccentKey?: string;
}

export interface AdminCreateUserPayload {
  fullName: string;
  phoneNumber: string;
  password: string;
  role: string;
  packageIds?: string[];
}

export interface AdminCreateUserResult {
  id: string;
  fullName: string;
  phoneNumber: string;
  role: string;
  authorizationVersion?: number;
  employeeUpdatedAt?: string | null;
}

export interface AdminPackageListItemDto {
  id: string;
  name: string;
  teacherId: string;
  subjectId: string;
}

export interface AdminPackageDetailDto {
  showWhenUnavailable?: boolean;
  id: string;
  name: string;
  description: string;
  price: number;
  programId: string;
  isActive: boolean;
  imageUrl?: string | null;
  targetGrade: string;
  academicScopes: AcademicScopeSummary[];
  terms: TermDto[];
  contentMode: PackageContentMode;
  rootTermId?: string | null;
  rootSectionId?: string | null;
  directSections: PackageDirectSectionDto[];
  directLessons: PackageDirectLessonDto[];
  archiveMode?: ContentArchiveMode;
  archivedAt?: string | null;
  aiOutputLanguage: AiOutputLanguage;
  allowFullPackagePurchase: boolean;
}

export interface CreatePackagePayload {
  name: string;
  description: string;
  price: number;
  subjectId: string;
  targetGrade: string;
  teacherId?: string;
  academicScopes?: AcademicScopePayload[];
  contentMode?: PackageContentMode;
  aiOutputLanguage: AiOutputLanguage;
  allowFullPackagePurchase?: boolean;
}

export interface UpdatePackagePayload {
  showWhenUnavailable?: boolean;
  name: string;
  description: string;
  price: number;
  isActive: boolean;
  academicScopes?: AcademicScopePayload[];
  aiOutputLanguage?: AiOutputLanguage;
  allowFullPackagePurchase?: boolean;
}

export const adminService = {
  setContentArchiveState: async (
    targetType: ContentArchiveTargetType,
    id: string,
    archiveMode: ContentArchiveMode,
    options: { freezeExistingSubscribers?: boolean } = {}
  ) => {
    const res = await apiClient.put<ApiResponse<{
      targetType: ContentArchiveTargetType;
      targetId: string;
      archiveMode: ContentArchiveMode;
      archivedAt?: string | null;
      subscriberCutoffUtc?: string | null;
    }>>(`/admin/content/${targetType}/${id}/archive`, { archiveMode, ...options });
    if (!res.data?.success || !res.data.data) throw new Error(res.data?.message || 'تعذر تحديث حالة الأرشفة');
    return res.data.data;
  },
  sendWhatsAppTestMessage: async (payload: WhatsAppTestMessagePayload) => {
    const res = await apiClient.post<WhatsAppTestMessageResult>(
      '/whatsapp/admin/test-message',
      payload
    );
    return res.data;
  },
  sendWhatsAppExamResultMessage: async (
    payload: WhatsAppExamResultMessagePayload
  ) => {
    const res = await apiClient.post<WhatsAppExamResultMessageResult>(
      '/whatsapp/admin/exam-result-message',
      payload
    );
    return res.data;
  },
  listExamGradeMessages: async (search: string, page: number, signal?: AbortSignal) => {
    const response = await apiClient.get<ExamGradeMessageList>('/whatsapp/admin/exams/parent-messages', {
      params: { search, page }, signal, suppressErrorToast: true
    });
    return response.data;
  },
  getExamParentMessages: async (examId: string, signal?: AbortSignal) => {
    const response = await apiClient.get<ExamParentMessageSummary>(
      `/whatsapp/admin/exams/${examId}/parent-messages`, { signal, suppressErrorToast: true }
    );
    return response.data;
  },
  retryExamParentMessages: async (examId: string, operationId: string, attemptId?: string, failedOnly = false) => {
    const response = await apiClient.post<{ operationId: string; queuedCount: number; alreadyQueued: boolean }>(
      `/whatsapp/admin/exams/${examId}/parent-messages/retry`, { operationId, attemptId, failedOnly }
    );
    return response.data;
  },
  previewAssessmentParentRecovery: async (maxBatchSize = 10) => {
    const res = await apiClient.get<AssessmentParentRecoveryPreview>(
      '/whatsapp/admin/assessment-parent-recovery/preview',
      { params: { maxBatchSize } }
    );
    return res.data;
  },
  applyAssessmentParentRecovery: async (payload: {
    operationId: string;
    expectedCohortFingerprint: string;
    maxBatchSize: number;
  }) => {
    const res = await apiClient.post<AssessmentParentRecoveryPreview>(
      '/whatsapp/admin/assessment-parent-recovery/apply',
      payload
    );
    return res.data;
  },
  getAssessmentParentRecoveryStatus: async (operationId: string) => {
    const res = await apiClient.get<AssessmentParentRecoveryStatus>(
      `/whatsapp/admin/assessment-parent-recovery/status/${encodeURIComponent(operationId)}`
    );
    return res.data;
  },

  // Users
  listUsers: async (
    page = 1,
    pageSize = 20,
    search = '',
    educationStage?: string,
    gradeLevel?: string,
    studyTrack?: string,
    gender?: string,
    governorate?: string,
    role?: string,
    signal?: AbortSignal,
    staffOnly?: boolean
  ) => {
    const res = await apiClient.get<ApiResponse<PagedResult<AdminUserListDto>>>(
      '/admin/users',
      {
        signal,
        params: {
          page,
          pageSize,
          ...(search ? { search } : {}),
          ...(educationStage ? { educationStage } : {}),
          ...(gradeLevel ? { gradeLevel } : {}),
          ...(studyTrack ? { studyTrack } : {}),
          ...(gender ? { gender } : {}),
          ...(governorate ? { governorate } : {}),
          ...(role ? { role } : {}),
          ...(staffOnly ? { staffOnly: true } : {}),
        },
      }
    );
    return res.data?.data;
  },

  listAllUsers: async (
    filters: AdminUserFilters = {},
    signal?: AbortSignal
  ) => {
    const pageSize = 100;
    const matchingUsers: AdminUserListDto[] = [];
    let page = 1;

    while (true) {
      const usersPage = await adminService.listUsers(
        page,
        pageSize,
        filters.search ?? '',
        filters.educationStage,
        filters.gradeLevel,
        filters.studyTrack,
        filters.gender,
        filters.governorate,
        filters.role,
        signal,
        filters.staffOnly
      );
      matchingUsers.push(...usersPage.items);

      if (
        matchingUsers.length >= usersPage.totalCount ||
        usersPage.items.length === 0
      ) {
        return matchingUsers;
      }

      page += 1;
    }
  },

  exportUsers: async (filters: AdminUserFilters, signal?: AbortSignal) =>
    adminService.listAllUsers(filters, signal),

  createUser: async (payload: AdminCreateUserPayload) => {
    const res = await apiClient.post<ApiResponse<AdminCreateUserResult>>(
      '/admin/users',
      {
        ...payload,
        packageIds: payload.packageIds ?? [],
      }
    );
    return res.data;
  },

  listAllPackages: async (): Promise<AdminPackageListItemDto[]> => {
    const res = await apiClient.get<ApiResponse<AdminPackageListItemDto[]>>(
      '/admin/packages/list'
    );
    return res.data?.data ?? [];
  },

  updateUserStatus: async (id: string, status: string) => {
    const res = await apiClient.put(`/admin/users/${id}/status`, { status });
    return res.data?.data;
  },

  updateUserRoles: async (id: string, roles: string[]) => {
    const res = await apiClient.put(`/admin/users/${id}/roles`, { roles });
    return res.data?.data;
  },

  uploadTeacherPhoto: async (
    teacherId: string,
    base64Image: string,
    fileName: string
  ) => {
    const res = await apiClient.post<ApiResponse>(
      '/admin/teacher-photos/upload',
      {
        teacherId,
        base64Image,
        fileName,
      }
    );
    return res.data;
  },

  getActiveTeacherPhoto: async (teacherId: string) => {
    const res = await apiClient.get<ApiResponse<{ url: string | null }>>(
      `/admin/teachers/${teacherId}/active-photo`
    );
    return res;
  },

  getTeachers: async (): Promise<AdminTeacherOptionDto[]> => {
    const res =
      await apiClient.get<ApiResponse<AdminTeacherOptionDto[]>>(
        '/admin/teachers'
      );
    return res.data?.data ?? [];
  },

  getTeacherPhotos: async (teacherId: string) => {
    const res = await apiClient.get<
      ApiResponse<
        { id: string; url: string; isActive: boolean; uploadedAt: string }[]
      >
    >(`/admin/teachers/${teacherId}/photos`);
    return res.data;
  },

  setTeacherPhotoActive: async (teacherId: string, photoId: string) => {
    const res = await apiClient.post<ApiResponse>(
      `/admin/teachers/${teacherId}/photos/${photoId}/active`
    );
    return res.data;
  },

  deleteTeacherPhoto: async (teacherId: string, photoId: string) => {
    const res = await apiClient.delete<ApiResponse>(
      `/admin/teachers/${teacherId}/photos/${photoId}`
    );
    return res.data;
  },

  uploadTeacherProfileImage: async (
    teacherId: string,
    base64Image: string,
    fileName: string
  ) => {
    const res = await apiClient.post<ApiResponse<string>>(
      '/admin/teachers/upload-profile-image',
      {
        teacherId,
        base64Image,
        fileName,
      }
    );
    return res.data;
  },

  uploadFormCoverImage: async (base64Image: string, fileName: string) => {
    const res = await apiClient.post<{
      success: boolean;
      data: string;
      message?: string;
    }>('/admin/forms/cover/upload', {
      base64Image,
      fileName,
    });
    return res.data;
  },

  getStudentProfile: async (id: string) => {
    const res = await apiClient.get(`/admin/users/students/${id}/profile`);
    return res.data?.data !== undefined ? res.data?.data : res.data;
  },

  getUserDevices: async (id: string) => {
    const res = await apiClient.get<ApiResponse<DeviceDto[]>>(
      `/admin/users/${id}/devices`
    );
    return res.data?.data;
  },

  getUserAuditLogs: async (id: string) => {
    const res = await apiClient.get<ApiResponse<UserAuditLogDto[]>>(
      `/admin/users/${id}/audit-logs`
    );
    return res.data?.data;
  },

  disconnectDevice: async (userId: string, deviceId: string) => {
    const res = await apiClient.delete(
      `/admin/users/students/${userId}/devices/${deviceId}`
    );
    return res;
  },

  disconnectAllDevices: async (userId: string) => {
    const res = await apiClient.delete(
      `/admin/users/students/${userId}/devices`
    );
    return res;
  },

  removeDevice: async (id: string) => {
    const res = await apiClient.delete(`/admin/devices/${id}`);
    return res.data?.data;
  },

  toggleStudentStatus: async (
    userId: string,
    isActive: boolean,
    reason: string
  ) => {
    const res = await apiClient.patch(
      `/admin/users/students/${userId}/status`,
      { isActive, reason }
    );
    return res;
  },

  overrideVideoLimit: async (
    userId: string,
    videoId: string,
    addedViews: number,
    reason: string
  ) => {
    const res = await apiClient.post(
      `/admin/users/students/${userId}/overrides`,
      { videoId, addedViews, reason }
    );
    return res;
  },

  adjustGamification: async (
    userId: string,
    points: number,
    reason: string
  ) => {
    const res = await apiClient.post(
      `/admin/users/students/${userId}/gamification/adjust`,
      { points, reason }
    );
    return res;
  },

  // Codes
  bulkGenerateCodes: async (payload: {
    packageId?: string;
    lessonId?: string;
    count: number;
    codeLength: number;
  }) => {
    const isTeacher = getSurfaceName() === 'teacher';
    const path = isTeacher
      ? '/teacher/codes/bulk-generate'
      : '/admin/codes/bulk-generate';
    const res = await apiClient.post(path, payload);
    return res.data?.data;
  },

  listCodeGroups: async (...options: [{ force?: boolean; search?: string }?]) => {
    const isTeacher = getSurfaceName() === 'teacher';
    const requestOptions = { params: { search: options[0]?.search } };
    const res = isTeacher
      ? await apiClient.get<ApiResponse<CodeGroupDto[]>>('/teacher/codes/groups', requestOptions)
      : await apiClient.get<ApiResponse<CodeGroupDto[]>>('/admin/codes/groups', requestOptions);
    return res.data?.data;
  },

  getCodeGroupDetails: async (id: string) => {
    const isTeacher = getSurfaceName() === 'teacher';
    const res = isTeacher
      ? await apiClient.get<ApiResponse<CodeDetailDto[]>>(`/teacher/codes/groups/${id}/details`)
      : await apiClient.get<ApiResponse<CodeDetailDto[]>>(`/admin/codes/groups/${id}/details`);
    return res.data?.data;
  },

  updateCodeGroupSettings: async (
    id: string,
    payload: UpdateCodeGroupSettingsPayload
  ) => {
    const res = await apiClient.put<ApiResponse>(
      `/admin/codes/groups/${id}/settings`,
      payload
    );
    return res.data;
  },

  removeUnusedCodes: async (id: string, keepEmptyGroup = true) => {
    const res = await apiClient.delete<ApiResponse<RemoveUnusedCodesResponse>>(
      `/admin/codes/groups/${id}/unused`,
      {
        data: { keepEmptyGroup },
      }
    );
    return res.data;
  },

  // Questions
  listQuestions: async (page = 1, pageSize = 20, search = '') => {
    const res = await apiClient.get<
      ApiResponse<PagedResult<QuestionBankItemDto>>
    >('/admin/questions', {
      params: { page, pageSize, search },
    });
    return res.data?.data;
  },

  createQuestion: async (payload: {
    text: string;
    type?: number;
    defaultPoints: number;
    tags: string;
    imageUrl?: string;
    hintText?: string;
    writtenCorrection?: string;
    baseText?: string;
    mistakeStartIndex?: number;
    mistakeEndIndex?: number;
    options: { text: string; isCorrect: boolean }[];
    subjectId: string;
    teacherId?: string;
  }) => {
    const res = await apiClient.post<ApiResponse<{ id: string }>>(
      '/admin/questions',
      {
        ...payload,
        type: payload.type || 0, // Default to MCQ if omitted
      }
    );
    return res.data?.data;
  },

  uploadQuestionExplanationAudio: async (file: File): Promise<string> => {
    const formData = new FormData();
    formData.append('audio', file);
    const res = await apiClient.post<ApiResponse<string>>('/admin/questions/explanation-audio', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return res.data.data;
  },

  uploadQuestionAudio: async (questionId: string, file: File) => {
    const formData = new FormData();
    formData.append('audio', file);
    const res = await apiClient.post<ApiResponse<string>>(
      `/admin/questions/${questionId}/audio`,
      formData,
      {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      }
    );
    return res.data?.data;
  },

  getPendingEssays: async () => {
    const res = await apiClient.get<ApiResponse<EssaySubmissionDto[]>>(
      '/admin/essays/pending'
    );
    return res.data?.data;
  },

  gradeEssay: async (
    essaySubmissionId: string,
    teacherScore: number,
    teacherFeedback?: string
  ) => {
    const res = await apiClient.post<ApiResponse<boolean>>(
      `/admin/essays/${essaySubmissionId}/grade`,
      {
        essaySubmissionId,
        teacherScore,
        teacherFeedback,
      }
    );
    return res.data?.data;
  },

  // Content Creators (Simplified)
  createPackage: async (payload: CreatePackagePayload) => {
    const res = await apiClient.post<ApiResponse<{ id: string }>>(
      '/admin/packages',
      payload
    );
    return res.data?.data;
  },
  uploadContentImage: async (
    contentType: ContentImageType,
    id: string,
    image: File,
    onProgress?: (percent: number) => void
  ) => {
    const formData = new FormData();
    formData.append('image', image);
    const res = await apiClient.post<ApiResponse<string>>(
      `/admin/content/${contentType}/${id}/image`,
      formData,
      {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (progressEvent) => {
          if (progressEvent.total && onProgress) {
            const percent = Math.round(
              (progressEvent.loaded * 100) / progressEvent.total
            );
            onProgress(percent);
          }
        },
      }
    );
    return res.data.data;
  },
  getPackageById: async (id: string) => {
    const res = await apiClient.get<ApiResponse<AdminPackageDetailDto>>(`/admin/packages/${id}`);
    return res.data?.data;
  },
  updatePackage: async (id: string, payload: UpdatePackagePayload) => {
    const res = await apiClient.put<ApiResponse<any>>(
      `/admin/packages/${id}`,
      payload
    );
    return res.data?.data;
  },
  getPackageCodeProfile: async (id: string) => {
    const res = await apiClient.get<ApiResponse<PackageCodeProfileDto>>(
      `/admin/packages/${id}/code-profile`
    );
    return res.data?.data;
  },
  upsertPackageCodeProfile: async (
    id: string,
    payload: PackageCodeProfilePayload
  ) => {
    const res = await apiClient.put<ApiResponse<any>>(
      `/admin/packages/${id}/code-profile`,
      payload
    );
    return res.data?.data;
  },
  resetPackageCodeProfile: async (id: string) => {
    const res = await apiClient.delete<ApiResponse>(
      `/admin/packages/${id}/code-profile`
    );
    return res.data;
  },
  createTerm: async (payload: {
    packageId: string;
    title: string;
    order: number;
    price: number;
  }) => {
    const res = await apiClient.post<ApiResponse<string>>(
      '/admin/terms',
      payload
    );
    return res.data?.data;
  },
  updateTerm: async (
    id: string,
    payload: { title: string; order: number; price: number }
  ) => {
    const res = await apiClient.put<ApiResponse>(`/admin/terms/${id}`, payload);
    return res.data;
  },
  deleteTerm: async (id: string) => {
    const res = await apiClient.delete<ApiResponse>(`/admin/terms/${id}`);
    return res.data;
  },
  getTermById: async (id: string) => {
    const res = await apiClient.get<ApiResponse<any>>(`/admin/terms/${id}`);
    return res.data?.data;
  },
  getSectionById: async (id: string) => {
    const res = await apiClient.get<ApiResponse<any>>(`/admin/sections/${id}`);
    return res.data?.data;
  },
  createSection: async (payload: any) => {
    const res = await apiClient.post<ApiResponse<string>>(
      '/admin/sections',
      payload
    );
    return res.data?.data;
  },
  updateSection: async (
    id: string,
    payload: { title: string; order: number; price: number }
  ) => {
    const res = await apiClient.put<ApiResponse>(
      `/admin/sections/${id}`,
      payload
    );
    return res.data;
  },
  createLesson: async (payload: any) => {
    const res = await apiClient.post<ApiResponse<string>>(
      '/admin/lessons',
      payload
    );
    return res.data?.data;
  },
  updateLesson: async (
    id: string,
    payload: { title: string; summary: string; order: number; price: number }
  ) => {
    const res = await apiClient.put<ApiResponse>(
      `/admin/lessons/${id}`,
      payload
    );
    return res.data;
  },
  setLessonHomeworkComingSoon: async (
    lessonId: string,
    expectedOn: string | null
  ) => {
    const res = await apiClient.put<ApiResponse>(
      `/admin/lessons/${lessonId}/homework-coming-soon`,
      { expectedOn },
      { suppressErrorToast: true }
    );
    return res.data;
  },
  getLessonCockpit: async (id: string) => {
    const res = await apiClient.get<ApiResponse<LessonCockpitDto>>(
      `/admin/lessons/${id}/cockpit`
    );
    return res;
  },
  getLessonMimGame: async (lessonId: string, signal?: AbortSignal) => {
    const res = await apiClient.get<ApiResponse<LessonMimGameStateDto | null>>(
      `/admin/lessons/${lessonId}/mim-game`,
      { signal, suppressErrorToast: true }
    );
    return res.data?.data ?? null;
  },
  generateLessonMimGame: async (lessonId: string, sourceVideoId: string) => {
    const res = await apiClient.post<ApiResponse<string>>(
      `/admin/lessons/${lessonId}/mim-game/generate`,
      { sourceVideoId },
      { suppressErrorToast: true }
    );
    return res.data;
  },
  publishEnableLessonMimGame: async (lessonId: string) => {
    const res = await apiClient.post<ApiResponse>(
      `/admin/lessons/${lessonId}/mim-game/publish-enable`,
      undefined,
      { suppressErrorToast: true }
    );
    return res.data;
  },
  disableLessonMimGame: async (lessonId: string) => {
    const res = await apiClient.post<ApiResponse>(
      `/admin/lessons/${lessonId}/mim-game/disable`,
      undefined,
      { suppressErrorToast: true }
    );
    return res.data;
  },
  listVideoTypes: async (includeInactive = false) => {
    const res = await apiClient.get<ApiResponse<VideoTypeDto[]>>(
      '/admin/video-types',
      {
        params: { includeInactive },
      }
    );
    return res.data?.data ?? [];
  },
  createVideoType: async (payload: CreateVideoTypePayload) => {
    const res = await apiClient.post<ApiResponse<VideoTypeDto>>(
      '/admin/video-types',
      payload
    );
    return res.data?.data;
  },
  updateVideoType: async (id: string, payload: UpdateVideoTypePayload) => {
    const res = await apiClient.put<ApiResponse<VideoTypeDto>>(
      `/admin/video-types/${id}`,
      payload
    );
    return res.data?.data;
  },
  setVideoTypeStatus: async (id: string, isActive: boolean) => {
    const res = await apiClient.patch<ApiResponse<VideoTypeDto>>(
      `/admin/video-types/${id}/status`,
      { isActive }
    );
    return res.data?.data;
  },
  deleteVideoType: async (id: string) => {
    await apiClient.delete(`/admin/video-types/${id}`);
  },
  getCommunityPostsForModeration: async (status?: string) => {
    const res = await apiClient.get<ApiResponse<ModerationCommunityPostDto[]>>(
      '/admin/community/posts',
      {
        params: status && status !== 'All' ? { status } : undefined,
      }
    );
    return res.data?.data ?? [];
  },
  approveCommunityPost: async (postId: string) => {
    const res = await apiClient.post<
      ApiResponse<ModerateCommunityPostResponse>
    >(`/admin/community/posts/${postId}/approve`, {});
    return res.data?.data;
  },
  rejectCommunityPost: async (postId: string) => {
    const res = await apiClient.post<
      ApiResponse<ModerateCommunityPostResponse>
    >(`/admin/community/posts/${postId}/reject`, {});
    return res.data?.data;
  },
  getPendingCommunityComments: async () => {
    const res = await apiClient.get<
      ApiResponse<ModerationCommunityCommentDto[]>
    >('/admin/community/comments/pending');
    return res.data?.data ?? [];
  },
  approveCommunityComment: async (commentId: string) => {
    const res = await apiClient.post<
      ApiResponse<ModerateCommunityCommentResponse>
    >(`/admin/community/comments/${commentId}/approve`, {});
    return res.data?.data;
  },
  rejectCommunityComment: async (commentId: string, reason: string) => {
    const res = await apiClient.post<
      ApiResponse<ModerateCommunityCommentResponse>
    >(`/admin/community/comments/${commentId}/reject`, { reason });
    return res.data?.data;
  },
  getLessonCommentsForModeration: async (lessonId: string, status?: string) => {
    const res = await apiClient.get<ApiResponse<ModerationLessonCommentDto[]>>(
      `/admin/lessons/${lessonId}/comments`,
      {
        params: status && status !== 'All' ? { status } : undefined,
      }
    );
    return res.data?.data ?? [];
  },
  getAllLessonComments: async (teacherId?: string, status?: string) => {
    const res = await apiClient.get<ApiResponse<ModerationLessonCommentDto[]>>(
      '/admin/comments',
      {
        params: {
          ...(teacherId ? { teacherId } : {}),
          ...(status && status !== 'All' ? { status } : {}),
        },
      }
    );
    return res.data?.data ?? [];
  },
  approveLessonComment: async (commentId: string) => {
    const res = await apiClient.post<
      ApiResponse<ModerateLessonCommentResponse>
    >(`/admin/comments/${commentId}/approve`, {});
    return res.data?.data;
  },
  replyToLessonComment: async (commentId: string, body: string) => {
    const response = await apiClient.post<ApiResponse<ModerationLessonCommentDto>>(`/admin/comments/${commentId}/reply`, { body });
    return response.data.data;
  },
  rejectLessonComment: async (commentId: string) => {
    const res = await apiClient.post<
      ApiResponse<ModerateLessonCommentResponse>
    >(`/admin/comments/${commentId}/reject`, {});
    return res.data?.data;
  },
  createVideo: async (payload: CreateVideoPayload) => {
    const res = await apiClient.post<ApiResponse<{ id: string }>>(
      '/admin/videos',
      payload
    );
    return res.data?.data;
  },
  updateVideo: async (videoId: string, payload: UpdateVideoPayload) => {
    const res = await apiClient.put<ApiResponse>(
      `/admin/videos/${videoId}`,
      payload
    );
    return res.data;
  },
  toggleVideoActive: async (videoId: string) => {
    const res = await apiClient.patch<
      ApiResponse<{ videoId: string; isActive: boolean }>
    >(`/admin/videos/${videoId}/toggle-active`);
    return res.data?.data;
  },
  deleteVideo: async (videoId: string) => {
    const res = await apiClient.delete<ApiResponse>(`/admin/videos/${videoId}`);
    return res.data;
  },
  triggerVideoAiAnalysis: async (videoId: string) => {
    const res = await apiClient.post<ApiResponse>(
      `/admin/videos/${videoId}/analyze-ai`
    );
    return res.data;
  },
  generateVideoMindmaps: async (
    videoId: string,
    styles?: MindmapStyleSelection
  ) => {
    const res = await apiClient.post<ApiResponse>(
      `/admin/videos/${videoId}/generate-mindmaps`,
      styles ?? {}
    );
    return res.data;
  },
  cancelVideoAiAnalysis: async (videoId: string) => {
    const res = await apiClient.post<ApiResponse>(
      `/admin/videos/${videoId}/cancel-ai`
    );
    return res.data;
  },
  cancelMindmapGeneration: async (videoId: string) => {
    const res = await apiClient.post<ApiResponse>(
      `/admin/videos/${videoId}/cancel-mindmap`
    );
    return res.data;
  },
  listBunnyLibraries: async () => {
    const res = await apiClient.get<ApiResponse<BunnyLibraryDto[]>>(
      '/admin/bunny/libraries',
      { suppressErrorToast: true }
    );
    return res.data?.data ?? [];
  },
  listAvailableBunnyLibraries: async () => {
    const res = await apiClient.get<ApiResponse<BunnyLibraryReferenceDto[]>>(
      '/admin/bunny/libraries/available',
      { suppressErrorToast: true }
    );
    return res.data?.data ?? [];
  },
  createBunnyLibrary: async (payload: CreateBunnyLibraryPayload) => {
    const res = await apiClient.post<ApiResponse<BunnyLibraryDto>>(
      '/admin/bunny/libraries',
      payload,
      { suppressErrorToast: true }
    );
    return res.data?.data;
  },
  updateBunnyLibrary: async (
    libraryRecordId: string,
    payload: UpdateBunnyLibraryPayload
  ) => {
    const res = await apiClient.put<ApiResponse<BunnyLibraryDto>>(
      `/admin/bunny/libraries/${encodeURIComponent(libraryRecordId)}`,
      payload,
      { suppressErrorToast: true }
    );
    return res.data?.data;
  },
  setBunnyLibraryStatus: async (libraryRecordId: string, isActive: boolean) => {
    const res = await apiClient.patch<ApiResponse<BunnyLibraryDto>>(
      `/admin/bunny/libraries/${encodeURIComponent(libraryRecordId)}/status`,
      { isActive },
      { suppressErrorToast: true }
    );
    return res.data?.data;
  },
  deleteBunnyLibrary: async (libraryRecordId: string) => {
    const res = await apiClient.delete<ApiResponse>(
      `/admin/bunny/libraries/${encodeURIComponent(libraryRecordId)}`,
      { suppressErrorToast: true }
    );
    return res.data;
  },
  createBunnyTusUpload: async (payload: BunnyTusUploadRequest) => {
    const res = await apiClient.post<ApiResponse<BunnyTusUploadSession>>(
      '/admin/bunny/uploads/tus',
      payload
    );
    return res.data?.data;
  },
  completeBunnyUpload: async (assetId: string) => {
    const res = await apiClient.post<ApiResponse<BunnyUploadStatus>>(
      `/admin/bunny/uploads/${assetId}/complete`
    );
    return res.data?.data;
  },
  cancelBunnyVideoReplacement: async (assetId: string) => {
    const res = await apiClient.post<ApiResponse<BunnyUploadStatus>>(
      `/admin/bunny/uploads/${assetId}/cancel-replacement`,
      undefined,
      { suppressErrorToast: true }
    );
    return res.data?.data;
  },
  fetchBunnyVideo: async (payload: BunnyFetchVideoRequest) => {
    const res = await apiClient.post<ApiResponse<BunnyUploadStatus>>(
      '/admin/bunny/uploads/fetch',
      payload
    );
    return res.data?.data;
  },
  refreshBunnyVideoStatus: async (assetId: string) => {
    const res = await apiClient.post<ApiResponse<BunnyUploadStatus>>(
      `/admin/bunny/videos/${assetId}/refresh-status`
    );
    return res.data?.data;
  },
  syncBunnyUsage: async (payload: {
    periodStart: string;
    periodEnd: string;
    teacherId?: string;
    packageId?: string;
    forceRefresh?: boolean;
  }) => {
    const res = await apiClient.post<ApiResponse>('/admin/bunny/usage/sync', {
      ...payload,
      forceRefresh: payload.forceRefresh ?? false,
    });
    return res.data;
  },
  getBunnyCostReport: async (params: {
    month: string;
    teacherId?: string;
    packageId?: string;
  }) => {
    const res = await apiClient.get<ApiResponse<BunnyCostReport>>(
      '/admin/bunny/reports/costs',
      { params }
    );
    return res.data?.data;
  },
  regenerateChapterMindmap: async (
    chapterId: string,
    styles?: MindmapStyleSelection
  ) => {
    const res = await apiClient.post<ApiResponse>(
      `/admin/chapters/${chapterId}/regenerate-mindmap`,
      styles ?? {}
    );
    return res.data;
  },
  createResource: async (payload: {
    lessonId: string;
    title: string;
    fileUrl: string;
    resourceType: string;
  }) => {
    const res = await apiClient.post<ApiResponse<{ id: string }>>(
      '/admin/resources',
      payload,
      { suppressErrorToast: true }
    );
    return res.data?.data;
  },
  uploadResourceFile: async (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await apiClient.post<ApiResponse<{ url: string }>>(
      '/admin/resources/upload',
      formData,
      {
        // A 10 MB upload can legitimately exceed the normal API read timeout.
        timeout: 180_000,
        suppressErrorToast: true,
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      }
    );
    return res.data?.data;
  },
  attachHomework: async (
    lessonId: string,
    payload: {
      title: string;
      instructions: string;
      isMandatory: boolean;
      isRandomized: boolean;
      totalScore: number;
      requiredPointsToPass: number;
      homeworkComingSoonOn?: string | null;
      showResultsWhileEssayPending?: boolean;
      singleAttemptOnly?: boolean;
      essayGradingMode?: import('./exam-service').ExamEssayGradingMode;
      showScoreToStudents?: boolean;
      showAnswersToStudents?: boolean;
      parentNotification?: AssessmentParentNotificationSettings;
      questions: {
        text: string;
        type: string;
        points: number;
        order: number;
        options: { text: string; isCorrect: boolean }[];
        audioUrl?: string;
        imageUrl?: string;
        writtenCorrection?: string;
        hintText?: string;
        baseText?: string;
        mistakeStartIndex?: number | null;
        mistakeEndIndex?: number | null;
      }[];
    }
  ) => {
    const res = await apiClient.post<ApiResponse<{ id: string }>>(
      `/admin/content/lessons/${lessonId}/homework`,
      payload
    );
    return res.data?.data;
  },
  uploadQuestionImage: async (
    image: File,
    onProgress?: (percent: number) => void
  ) => {
    const formData = new FormData();
    formData.append('image', image);
    const res = await apiClient.post<ApiResponse<string>>(
      '/admin/questions/image',
      formData,
      {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (progressEvent) => {
          if (progressEvent.total && onProgress) {
            const percent = Math.round(
              (progressEvent.loaded * 100) / progressEvent.total
            );
            onProgress(percent);
          }
        },
      }
    );
    return res.data.data;
  },
  uploadPlatformPopupImage: async (
    image: File,
    onProgress?: (percent: number) => void
  ) => {
    const formData = new FormData();
    formData.append('image', image);
    const res = await apiClient.post<ApiResponse<string>>(
      '/admin/popup/image',
      formData,
      {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (progressEvent) => {
          if (progressEvent.total && onProgress) {
            onProgress(
              Math.round((progressEvent.loaded * 100) / progressEvent.total)
            );
          }
        },
      }
    );
    return res.data.data;
  },
  linkLessonExam: async (lessonId: string, examId: string | null) => {
    const res = await apiClient.put<ApiResponse>(
      `/admin/lessons/${lessonId}/exam`,
      { examId }
    );
    return res.data;
  },
  linkVideoExam: async (videoId: string, examId: string | null) => {
    const res = await apiClient.put<ApiResponse>(
      `/admin/videos/${videoId}/exam`,
      { examId }
    );
    return res.data;
  },
  unlinkVideoExam: async (videoId: string, examId: string) => {
    const res = await apiClient.delete<ApiResponse>(
      `/admin/videos/${videoId}/exams/${examId}`
    );
    return res.data;
  },
  setExamStatus: async (examId: string, isActive: boolean) => {
    const res = await apiClient.put<ApiResponse>(
      `/admin/exams/${examId}/status`,
      { isActive }
    );
    return res.data;
  },
  setHomeworkStatus: async (homeworkId: string, isActive: boolean) => {
    const res = await apiClient.put<ApiResponse>(
      `/admin/homework/${homeworkId}/status`,
      { isActive }
    );
    return res.data;
  },
  createInlineExam: async (payload: {
    singleAttemptOnly?: boolean;
    showResultsWhileEssayPending?: boolean;
    essayGradingMode?: import('@/services/exam-service').ExamEssayGradingMode;
    showScoreToStudents?: boolean;
    showAnswersToStudents?: boolean;
    parentNotification?: AssessmentParentNotificationSettings;
    title: string;
    description: string;
    passingScore: number;
    totalScore: number;
    isMandatory?: boolean;
    isRandomized?: boolean;
    durationMinutes?: number;
    timePerQuestionSeconds?: number;
    displayQuestionCount?: number;
    questionMix?: ExamQuestionMix | null;
    target: { type: string; id: string };
    questions: {
      text: string;
      type: string;
      points: number;
      order: number;
      options: { text: string; isCorrect: boolean }[];
      audioUrl?: string;
      imageUrl?: string;
      writtenCorrection?: string;
      hintText?: string;
      baseText?: string;
      mistakeStartIndex?: number | null;
      mistakeEndIndex?: number | null;
    }[];
  }) => {
    const res = await apiClient.post<ApiResponse<{ id: string }>>(
      '/admin/exams/inline',
      payload
    );
    return res.data?.data;
  },
  addQuestionsToExam: async (
    examId: string,
    payload: {
      questions: {
        text: string;
        type: string;
        points: number;
        order: number;
        options: { text: string; isCorrect: boolean }[];
        audioUrl?: string;
        imageUrl?: string;
        writtenCorrection?: string;
        hintText?: string;
        baseText?: string;
        mistakeStartIndex?: number | null;
        mistakeEndIndex?: number | null;
      }[];
    }
  ) => {
    const res = await apiClient.post<ApiResponse>(
      `/admin/exams/${examId}/questions`,
      payload
    );
    return res.data;
  },

  getExamDashboard: async (examId: string) => {
    const res = await apiClient.get<ApiResponse<ExamDashboardDto>>(
      `/admin/exams/${examId}/dashboard`
    );
    return res.data?.data;
  },
  setExamAnswerVisibility: async (examId: string, showAnswers: boolean) => {
    const response = await apiClient.put<ApiResponse<{ showAnswersToStudents: boolean; notifiedStudents: number }>>(
      `/admin/exams/${examId}/answer-visibility`, { showAnswers }
    );
    return response.data;
  },
  getHomeworkDashboard: async (homeworkId: string) => {
    const res = await apiClient.get<ApiResponse<HomeworkDashboardDto>>(
      `/admin/homework/${homeworkId}/dashboard`
    );
    return res.data?.data;
  },
  extractAssessmentQuestionsFromImages: async (files: File[]) => {
    const formData = new FormData();
    files.forEach((file) => formData.append('files', file));
    const res = await apiClient.post<ApiResponse<AssessmentOcrQuestionDto[]>>(
      '/admin/assessments/ocr/questions',
      formData,
      {
        headers: { 'Content-Type': 'multipart/form-data' },
      }
    );
    return res.data?.data ?? [];
  },

  deleteExamQuestion: async (examId: string, examQuestionId: string) => {
    const res = await apiClient.delete<ApiResponse>(
      `/admin/exams/${examId}/questions/${examQuestionId}`
    );
    return res.data;
  },
  deleteExamAttempt: async (examId: string, attemptId: string, reason?: string) => {
    const res = await apiClient.delete<ApiResponse>(
      `/admin/exams/${examId}/attempts/${attemptId}`, { params: { reason } }
    );
    return res.data;
  },
  deleteHomeworkAttempt: async (homeworkId: string, submissionId: string) => {
    const res = await apiClient.delete<ApiResponse>(
      `/admin/homework/${homeworkId}/submissions/${submissionId}`
    );
    return res.data;
  },

  updateExamQuestion: async (
    examId: string,
    examQuestionId: string,
    payload: any
  ) => {
    const res = await apiClient.put<ApiResponse>(
      `/admin/exams/${examId}/questions/${examQuestionId}`,
      payload
    );
    return res.data;
  },

  // Overrides
  manualUnlockLesson: async (lessonId: string, studentId: string) => {
    const res = await apiClient.post(
      `/exams/admin/lessons/${lessonId}/students/${studentId}/unlock`
    );
    return res.data?.data;
  },

  resetWatchLimit: async (lessonVideoId: string, studentId: string) => {
    const res = await apiClient.post('/admin/overrides/reset-watch', {
      lessonVideoId,
      studentId,
    });
    return res.data?.data;
  },

  setWatchCount: async (
    lessonVideoId: string,
    studentId: string,
    newWatchCount: number
  ) => {
    const res = await apiClient.put('/admin/overrides/set-watch-count', {
      lessonVideoId,
      studentId,
      newWatchCount,
    });
    return res.data?.data;
  },

  adjustBalance: async (
    studentId: string,
    payload: {
      amount: number;
      reason: string;
      scope?: 'general' | 'teacher';
      operation?: 'credit' | 'debit';
      teacherId?: string | null;
    }
  ) => {
    const res = await apiClient.post(
      `/admin/users/students/${studentId}/balance/adjust`,
      payload
    );
    return res.data?.data;
  },

  updateStudentProfile: async (
    studentId: string,
    data: Record<string, unknown>
  ) => {
    const res = await apiClient.put(
      `/admin/users/students/${studentId}/profile`,
      data
    );
    return res.data?.data;
  },

  updateStaffProfile: async (
    staffId: string,
    data: { fullName: string; phoneNumber: string }
  ) => {
    const res = await apiClient.put(
      `/admin/users/staff/${staffId}/profile`,
      data
    );
    return res.data?.data;
  },

  adminResetPassword: async (studentId: string, newPassword: string) => {
    const res = await apiClient.post(
      `/admin/users/students/${studentId}/reset-password`,
      { newPassword }
    );
    return res.data?.data;
  },

  resetAdminPassword: async (adminId: string, newPassword: string) => {
    await apiClient.post(`/admin/users/admins/${adminId}/reset-password`, { newPassword });
  },

  archiveStaff: async (staffId: string) => {
    await apiClient.post(`/admin/users/staff/${staffId}/archive`);
  },

  addStudentNote: async (
    studentId: string,
    content: string,
    isPinned: boolean
  ) => {
    const res = await apiClient.post(
      `/admin/users/students/${studentId}/notes`,
      { content, isPinned }
    );
    return res.data?.data;
  },

  deleteStudentNote: async (studentId: string, noteId: string) => {
    const res = await apiClient.delete(
      `/admin/users/students/${studentId}/notes/${noteId}`
    );
    return res.data?.data;
  },

  getWatchRequests: async () => {
    const res = await apiClient.get<ApiResponse<AdminWatchRequestDto[]>>(
      '/admin/watch-requests'
    );
    return res.data;
  },

  getPendingWatchRequestCount: async ({ signal }: { signal: AbortSignal }) => {
    const { data } = await apiClient.get<ApiResponse<number>>('/admin/watch-requests/pending-count', { signal });
    if (!data.success || typeof data.data !== 'number') {
      throw new Error('Unable to load the pending watch request count.');
    }
    return data.data;
  },

  approveWatchRequest: async (
    id: string,
    reason?: string,
    addedViews?: number
  ) => {
    const res = await apiClient.post<ApiResponse<boolean>>(
      `/admin/watch-requests/${id}/approve`,
      { reason, addedViews }
    );
    return res.data;
  },

  rejectWatchRequest: async (id: string, reason?: string) => {
    const res = await apiClient.post<ApiResponse<boolean>>(
      `/admin/watch-requests/${id}/reject`,
      { reason }
    );
    return res.data;
  },

  cancelStudentPackage: async (
    userId: string,
    accessGrantId: string,
    refundBalance: boolean,
    reason?: string
  ) => {
    const res = await apiClient.post<ApiResponse>(
      `/admin/users/students/${userId}/packages/${accessGrantId}/cancel`,
      { refundBalance, reason }
    );
    return res.data;
  },

  getPlatformSettings: async () => {
    const res = await apiClient.get<ApiResponse<any[]>>('/admin/settings');
    return res.data?.data;
  },

  updatePlatformSettings: async (settings: Record<string, string>) => {
    const res = await apiClient.put<ApiResponse<boolean>>('/admin/settings', {
      settings,
    });
    return res.data;
  },

  listRoles: async () => {
    const res = await apiClient.get<ApiResponse<any[]>>('/admin/roles');
    return res.data?.data;
  },

  createRole: async (payload: {
    name: string;
    permissions: string[];
    allowedDomain: string;
    allowedNavbarItems: string[];
  }) => {
    const res = await apiClient.post<ApiResponse<any>>('/admin/roles', payload);
    return res.data;
  },

  updateRole: async (
    id: string,
    payload: {
      name: string;
      permissions: string[];
      allowedDomain: string;
      allowedNavbarItems: string[];
    }
  ) => {
    const res = await apiClient.put<ApiResponse<any>>(
      `/admin/roles/${id}`,
      payload
    );
    return res.data;
  },

  deleteRole: async (id: string) => {
    const res = await apiClient.delete<ApiResponse<any>>(`/admin/roles/${id}`);
    return res.data;
  },

  // ── Teacher Profile Page endpoints ──────────────────────────────
  getTeacherStats: async (teacherId: string): Promise<TeacherProfileStatsDto> => {
    const res = await apiClient.get<ApiResponse<TeacherProfileStatsDto>>(
      `/admin/teachers/${teacherId}/stats`
    );
    if (!res.data.success || !res.data.data) {
      throw new Error(res.data.message || 'تعذر تحميل إحصائيات المدرس');
    }
    return res.data.data;
  },

  getTeacherStudents: async (teacherId: string) => {
    try {
      const pageSize = 100;
      const students: any[] = [];
      for (let page = 1; ; page += 1) {
        const res = await apiClient.get<ApiResponse<any>>(
          `/admin/teachers/${teacherId}/students`,
          { params: { page, pageSize } }
        );
        const payload = res.data?.data;
        if (Array.isArray(payload)) return payload;
        const items = Array.isArray(payload?.items) ? payload.items : [];
        students.push(...items);
        const totalCount = typeof payload?.totalCount === 'number' ? payload.totalCount : students.length;
        if (items.length < pageSize || students.length >= totalCount) break;
      }
      return students;
    } catch {
      return [];
    }
  },

  getTeacherEssays: async (teacherId: string) => {
    try {
      const res = await apiClient.get<ApiResponse<any[]>>(
        `/admin/teachers/${teacherId}/essays`
      );
      return res.data?.data ?? [];
    } catch {
      return [];
    }
  },

  getTeacherActivations: async (teacherId: string) => {
    try {
      const res = await apiClient.get<ApiResponse<any[]>>(
        `/admin/teachers/${teacherId}/activations`
      );
      return res.data?.data ?? [];
    } catch {
      return [];
    }
  },

  getFinancePayouts: async (teacherId?: string) => {
    try {
      const res = await apiClient.get<ApiResponse<any[]>>(
        '/admin/finance/payouts',
        {
          params: teacherId ? { teacherId } : {},
        }
      );
      return res.data?.data ?? [];
    } catch {
      return [];
    }
  },

  // ── Assistant Profile Page endpoints ──────────────────────────────
  getAssistantStats: async (assistantId: string) => {
    try {
      const res = await apiClient.get<ApiResponse<any>>(
        `/admin/assistants/${assistantId}/stats`
      );
      return res.data?.data ?? null;
    } catch {
      return null;
    }
  },

  getAssistantTasks: async (assistantId: string) => {
    try {
      const res = await apiClient.get<ApiResponse<any[]>>(
        `/admin/assistants/${assistantId}/tasks`
      );
      return res.data?.data ?? [];
    } catch {
      return [];
    }
  },

  getAssistantHomeworkReviews: async (assistantId: string) => {
    try {
      const res = await apiClient.get<ApiResponse<any[]>>(
        `/admin/assistants/${assistantId}/homework-reviews`
      );
      return res.data?.data ?? [];
    } catch {
      return [];
    }
  },

  getAssistantWarnings: async (assistantId: string) => {
    try {
      const res = await apiClient.get<ApiResponse<any[]>>(
        `/admin/assistants/${assistantId}/warnings`
      );
      return res.data?.data ?? [];
    } catch {
      return [];
    }
  },

  // ── Content Stats endpoints ───────────────────────────────────────
  getPackageStats: async (id: string) => {
    try {
      const res = await apiClient.get<ApiResponse<any>>(
        `/admin/packages/${id}/stats`
      );
      return res.data?.data ?? null;
    } catch {
      return null;
    }
  },

  getTermStats: async (id: string) => {
    try {
      const res = await apiClient.get<ApiResponse<any>>(
        `/admin/terms/${id}/stats`
      );
      return res.data?.data ?? null;
    } catch {
      return null;
    }
  },

  getSectionStats: async (id: string) => {
    try {
      const res = await apiClient.get<ApiResponse<any>>(
        `/admin/sections/${id}/stats`
      );
      return res.data?.data ?? null;
    } catch {
      return null;
    }
  },

  // ── Content Subscribers ────────────────────────────────────────────
  getContentSubscribers: async (
    contentType: 'package' | 'term' | 'section' | 'lesson',
    id: string,
    page = 1,
    pageSize = 20,
    search = ''
  ) => {
    const options = { params: { page, pageSize, ...(search ? { search } : {}) } };
    switch (contentType) {
      case 'package': return (await apiClient.get<ApiResponse<ContentSubscribersPagedResult>>(`/admin/packages/${id}/subscribers`, options)).data?.data;
      case 'term': return (await apiClient.get<ApiResponse<ContentSubscribersPagedResult>>(`/admin/terms/${id}/subscribers`, options)).data?.data;
      case 'section': return (await apiClient.get<ApiResponse<ContentSubscribersPagedResult>>(`/admin/sections/${id}/subscribers`, options)).data?.data;
      case 'lesson': return (await apiClient.get<ApiResponse<ContentSubscribersPagedResult>>(`/admin/lessons/${id}/subscribers`, options)).data?.data;
    }
  },

  exportContentSubscribersCsv: async (
    contentType: 'package' | 'term' | 'section' | 'lesson',
    id: string,
    contentName: string
  ) => {
    const options = { responseType: 'blob' as const };
    const res = contentType === 'package'
      ? await apiClient.get(`/admin/packages/${id}/subscribers/export`, options)
      : contentType === 'term'
        ? await apiClient.get(`/admin/terms/${id}/subscribers/export`, options)
        : contentType === 'section'
          ? await apiClient.get(`/admin/sections/${id}/subscribers/export`, options)
          : await apiClient.get(`/admin/lessons/${id}/subscribers/export`, options);
    const blob = new Blob([res.data], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const date = new Date().toISOString().split('T')[0];
    link.href = url;
    link.download = `subscribers_${contentName}_${date}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  },
};

// ── Content Subscribers Types ────────────────────────────────────────
export interface ContentSubscriberDto {
  studentId: string;
  fullName: string;
  phone: string;
  governorate: string;
  district?: string;
  educationStage: string;
  gradeLevel: string;
  schoolName?: string;
  parentPhone?: string;
  motherPhone?: string;
  enrolledAt: string;
  isActive: boolean;
  avatarSlug?: string;
  purchaseType: string;
  purchaseMethod: 'Code' | 'Gift' | 'Balance' | 'Direct';
}

export interface ContentSubscribersPagedResult {
  items: ContentSubscriberDto[];
  totalCount: number;
  page: number;
  pageSize: number;
}
