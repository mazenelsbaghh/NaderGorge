import type { PartialAssessmentResultDto } from './assessment-result';
import apiClient from './api-client';
import { invalidateMany } from '@/lib/cache-invalidation';

export interface HomeworkQuestionDto {
    id: string;
    text: string;
    points: number;
    questionType: number; // 0 for MCQ, 1 for Essay
    options?: { id: string, text: string }[];
}

export interface HomeworkDto {
    id: string;
    title: string;
    description: string;
    questionsCount: number;
    questions?: HomeworkQuestionDto[]; // Optional full questions, if fetched by Details endpoint.
}

export interface AnswerSubmissionDto {
    questionId: string;
    providedAnswer: string;
    photoId?: string;
}

export interface StartHomeworkAttemptDto {
    revisionId?: string | null;
    allowEssayPhotos?: boolean;
    homeworkId: string;
    submissionId: string;
    title: string;
    instructions?: string;
    totalScore: number | null;
    passingScore?: number | null;
    alreadyCompleted: boolean;
    score?: number | null;
    evaluation?: string;
    startedAt: string;
    durationMinutes?: number;
    remainingSeconds?: number;
    questions: StartHomeworkQuestionDto[];
}

export interface StartHomeworkQuestionDto {
    id: string;
    order: number;
    questionType: number; // 0=MCQ, 1=Essay, 2=FindTheMistake
    text: string;
    maxPoints: number;
    possibleAnswers?: string[];
    audioUrl?: string;
    imageUrl?: string;
    hintText?: string;
    baseText?: string;
    mistakeStartIndex?: number;
    mistakeEndIndex?: number;
}

export interface HomeworkResultDto {
    homeworkId: string;
    submissionId: string;
    title: string;
    score: number | null;
    scoreVisible?: boolean;
    answersVisible?: boolean;
    allowRetake?: boolean;
    totalScore: number | null;
    passingScore?: number | null;
    isPassed: boolean;
    evaluation?: string;
    submittedAt?: string;
    gradedAt?: string;
    status: string;
    totalQuestions: number;
    correctAnswers: number;
    wrongAnswers: number;
    ungradedAnswers: number;
    questionReviews: HomeworkQuestionReviewDto[];
    partialResult?: PartialAssessmentResultDto | null;
}

export interface HomeworkQuestionReviewDto {
    questionId: string;
    order: number;
    questionType: number;
    text: string;
    providedAnswer?: string;
    photoId?: string | null;
    correctAnswer?: string;
    maxPoints: number;
    scoreReceived?: number | null;
    isCorrect?: boolean | null;
    writtenCorrection?: string;
    audioUrl?: string;
    imageUrl?: string;
    possibleAnswers?: string[];
    gradingFeedback?: string | null;
    isExcludedFromScore?: boolean;
}

export const homeworkService = {
    getPending: async () => {
        return apiClient.get<{ data: HomeworkDto[] }>('/homework/pending');
    },

    uploadPhoto: async (attempt: StartHomeworkAttemptDto, questionId: string, file: File) => {
        const body = new FormData();
        body.append('file', file);
        const response = await apiClient.post<{ data: string }>(
            `/homework/${attempt.homeworkId}/attempts/${attempt.submissionId}/questions/${questionId}/photo`, body,
            { params: { revisionId: attempt.revisionId }, suppressErrorToast: true, timeout: 35000 },
        );
        return response.data.data;
    },

    submitHomework: async (homeworkId: string, answers: AnswerSubmissionDto[], revisionId?: string | null) => {
        const response = await apiClient.post(`/homework/${homeworkId}/submit`, answers, { params: { revisionId } });
        invalidateMany(['student:homeworks', 'assessments']);
        return response;
    },

    startHomework: (homeworkId: string) =>
        apiClient.get<{ data: StartHomeworkAttemptDto }>(`/homework/${homeworkId}/start`),

    getHomeworkResult: (homeworkId: string, signal?: AbortSignal) =>
        apiClient.get<{ data: HomeworkResultDto }>(`/homework/${homeworkId}/result`, { signal }),
};
