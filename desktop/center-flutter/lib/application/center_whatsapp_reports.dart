import '../domain/homework_status.dart';
import '../domain/models.dart';
import '../shared/formatters.dart';
import 'center_reports.dart';
import 'center_store.dart';
import 'whatsapp_attendance.dart';

/// A single class snapshot, with each named assessment kept independent.
class CenterWhatsAppSelection {
  static const legacyHomeworkId = 'legacy-homework';

  const CenterWhatsAppSelection({
    required this.groupId,
    required this.sessionId,
    this.examId,
    this.homeworkId,
  });
  final String groupId, sessionId;
  final String? examId, homeworkId;
}

abstract final class CenterWhatsAppReports {
  static bool _isAttendanceMessage(String kind) =>
      kind == 'attendance' || kind == 'followup';

  static bool needsAttendanceCheck(Map<String, dynamic> row) =>
      row['attendance'] == attendanceLabel(AttendanceStatus.absent) ||
      row['attendance'] == 'لم يُسجل حضور';

  static Future<List<Map<String, dynamic>>> recipientsForPreview(
    CenterStore store,
    CenterReportData report,
  ) async {
    final rows = report.whatsAppRecords;
    if (!_isAttendanceMessage(report.whatsAppMessageKind)) return rows;
    final ids = rows
        .where(needsAttendanceCheck)
        .map((row) => row['studentId'] as String)
        .toSet()
        .toList();
    if (ids.isEmpty) return rows;
    final active = <String>{};
    // The authenticated host endpoint accepts up to 32 students per request.
    for (var offset = 0; offset < ids.length; offset += 32) {
      final batch = ids.skip(offset).take(32).toList();
      active.addAll(await store.activeAbsenceRecipients(batch));
    }
    return rows
        .where(
          (row) =>
              !needsAttendanceCheck(row) || active.contains(row['studentId']),
        )
        .toList();
  }

  static CenterReportData build(
    CenterStore store,
    CenterWhatsAppSelection selection, {
    String messageKind = 'followup',
  }) {
    if (store.currentUser == null) {
      throw const CenterException('سجل الدخول لعرض رسائل الطلاب.');
    }
    final group = store.groupById(selection.groupId);
    final session = store.sessionById(selection.sessionId);
    if (group == null ||
        session == null ||
        session.groupId != group.id ||
        session.status == SessionStatus.canceled) {
      throw const CenterException('الحصة لم تعد تطابق المجموعة. أعد اختيارها.');
    }
    final exam = _activity(
      store,
      session,
      selection.examId,
      AcademicActivityKind.exam,
    );
    final legacyHomework =
        selection.homeworkId == CenterWhatsAppSelection.legacyHomeworkId;
    final homework = _activity(
      store,
      session,
      legacyHomework ? null : selection.homeworkId,
      AcademicActivityKind.homework,
    );
    final attendance = {
      for (final entry in store.academicAttendanceForSession(session.id))
        entry.studentId: entry,
    };
    final makeups = AttendanceMakeups(store.sessionById, store.attendances);
    final academics = store.academicRecordsForSession(session.id);
    final historicalIds = {
      ...attendance.keys,
      ...academics.map((entry) => entry.studentId),
    };
    final roster =
        store.students
            .where(
              (student) =>
                  historicalIds.contains(student.id) ||
                  CenterReports.wasEnrolledForSession(store, student, session),
            )
            .toList()
          ..sort((first, second) => first.name.compareTo(second.name));
    final exams = {
      for (final record in academics.where(
        (record) => exam != null && record.activityId == exam.id,
      ))
        record.studentId: record,
    };
    final homeworkRecords = {
      for (final record in academics.where(
        (record) =>
            (legacyHomework || homework != null) &&
            record.activityId == homework?.id,
      ))
        record.studentId: record,
    };
    final center =
        store.catalogs
            .where((entry) => entry.id == group.centerId)
            .firstOrNull
            ?.name ??
        'غير معروف';
    final month = session.preparedLessonId == null
        ? 'الشهر ${session.monthNumber}'
        : store.studyMonthForLesson(session.preparedLessonId!)?.name ??
              'الشهر ${session.monthNumber}';
    final messageStatuses = {
      for (final student in roster)
        student.id: makeups.statusFor(
          student.id,
          session,
          attendance[student.id],
        ),
    };
    final messages = roster
        .where(
          (student) =>
              !student.isSuspended ||
              !_isAttendanceMessage(messageKind) ||
              messageStatuses[student.id] == AttendanceStatus.present ||
              messageStatuses[student.id] == AttendanceStatus.makeup,
        )
        .map((student) {
          final examRecord = exams[student.id];
          final presence = attendance[student.id]?.status;
          final messagePresence = messageStatuses[student.id];
          final localTime = session.startsAt.toLocal();
          return <String, dynamic>{
            'id':
                '${student.id}:${session.id}:${exam?.id ?? "none"}:${homework?.id ?? "none"}',
            'studentId': student.id,
            'sessionId': session.id,
            if (exam != null) 'activityId': exam.id,
            'name': student.name,
            'code': student.code,
            'phone': student.phone,
            'guardianPhone': student.guardianPhone,
            'group': group.name,
            'center': center,
            'lesson': session.name.isEmpty
                ? 'الحصة ${session.number}'
                : session.name,
            'month': month,
            'time': session.startsAtKnown
                ? '${localTime.hour.toString().padLeft(2, '0')}:${localTime.minute.toString().padLeft(2, '0')}'
                : 'غير معروف',
            'exam': exam?.name ?? 'لم يحدد امتحان',
            'score': examRecord?.examAbsent == true ? null : examRecord?.score,
            'maximum': examRecord?.maxScoreKnown == true
                ? examRecord!.maxScore
                : null,
            'homework': homeworkLabel(
              effectiveHomeworkStatus(
                homeworkRecords[student.id]?.homework,
                attended:
                    presence == AttendanceStatus.present ||
                    presence == AttendanceStatus.makeup,
              ),
            ),
            'attendance': messagePresence == null
                ? 'لم يُسجل حضور'
                : attendanceLabel(messagePresence),
          };
        })
        .toList();
    return CenterReportData(
      title: '${group.name} · ${sessionLabel(session)}',
      columns: const [
        'الكود',
        'الطالب',
        'الحضور',
        'الواجب',
        'الدرجة',
        'رقم الطالب',
        'رقم ولي الأمر',
      ],
      rows: messages.map(displayRow).toList(),
      whatsAppRecords: messages,
      whatsAppMessageKind: messageKind,
      summary: {
        'الطلاب': '${messages.length}',
        'حاضر ومعوّض':
            '${messageStatuses.values.where((status) => status == AttendanceStatus.present || status == AttendanceStatus.makeup).length}',
        'درجات مرصودة':
            '${messages.where((row) => row['score'] != null).length}',
      },
      caption:
          'الحاضر والمعوّض يُعتبر عامل الواجب تلقائيًا ما لم تُسجل له حالة أخرى. عدم تسجيل الحضور لا يعني الغياب، والدرجة الفارغة لا تعني صفرًا.',
    );
  }

  static List<Object?> displayRow(Map<String, dynamic> message) => [
    message['code'],
    message['name'],
    message['attendance'],
    message['homework'],
    message['score'] == null
        ? 'لم تُرصد'
        : '${message['score']} من ${message['maximum'] ?? 'غير معروفة'}',
    message['phone'],
    message['guardianPhone'],
  ];

  static AcademicActivity? _activity(
    CenterStore store,
    LessonSession session,
    String? id,
    AcademicActivityKind kind,
  ) {
    if (id == null) return null;
    final selected = store.academicActivities
        .where((activity) => activity.id == id)
        .firstOrNull;
    if (selected == null ||
        selected.kind != kind ||
        !selected.appliesToSession(session)) {
      throw const CenterException(
        'الامتحان أو الواجب لم يعد يطابق الحصة. أعد الاختيار.',
      );
    }
    return selected;
  }
}
