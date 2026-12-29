import React, { useState, useEffect, useRef } from 'react';
import { StyleSheet, View, ScrollView, Alert } from 'react-native';
import {
  Text,
  ActivityIndicator,
} from 'react-native-paper';
import { useLocalSearchParams, Stack } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getClass } from '../../../../src/services/class.service';
import { getClassAttendanceBetween } from '../../../../src/services/attendance.service';
import { getClassHomeworkBetween } from '../../../../src/services/homework.service';
import { sharePdf } from '../../../../src/services/export.service';
import { getStudentsInClass } from '../../../../src/services/enrollment.service';
import { AppSnackbar, Note, Row, Rows, Section } from '../../../../src/components/common';
import { DateField } from '../../../../src/components/timekeeping/DateField';
import ReportModal, { ReportColumn, ReportRow } from '../../../../src/components/reports/ReportModal';
import { format, parseISO, startOfMonth, startOfDay, endOfDay } from 'date-fns';
import {
  Class,
  Student,
  Attendance,
  Homework,
} from '../../../../src/types';
import {
  computeStudentSummaries,
  generateSummaryHtml,
  buildAttendanceRows,
  generateAttendanceHtml,
  buildHomeworkRows,
  generateHomeworkHtml,
  reportDay,
} from '../../../../src/utils/reportUtils';
import { statusText } from '../../../../src/utils/statusText';
import { pdfFileName } from '../../../../src/utils/timesheetExport';
import { colors, spacing, typography } from '../../../../src/constants/theme';

const ATTENDANCE_COLUMNS: ReportColumn[] = [
  { key: 'date', label: 'Date', width: 100, align: 'left', show: reportDay },
  { key: 'student', label: 'Student', width: 130, align: 'left' },
  { key: 'status', label: 'Status', width: 80, show: statusText },
  { key: 'notes', label: 'Notes', width: 160, align: 'left' },
];

const HOMEWORK_COLUMNS: ReportColumn[] = [
  { key: 'date', label: 'Date', width: 100, align: 'left', show: reportDay },
  { key: 'student', label: 'Student', width: 120, align: 'left' },
  { key: 'title', label: 'Title', width: 120, align: 'left' },
  { key: 'status', label: 'Status', width: 85, show: statusText },
  { key: 'evaluation', label: 'Evaluation', width: 90 },
  { key: 'description', label: 'Description', width: 150, align: 'left' },
  { key: 'notes', label: 'Notes', width: 130, align: 'left' },
];

const SUMMARY_COLUMNS: ReportColumn[] = [
  { key: 'studentName', label: 'Student', width: 120, align: 'left' },
  { key: 'totalStars', label: 'Total Stars', width: 75 },
  { key: 'averageStars', label: 'Avg Stars', width: 75 },
  { key: 'totalPresent', label: 'Present', width: 65 },
  { key: 'totalAbsent', label: 'Absent', width: 65 },
  { key: 'totalHomework', label: 'Total HW', width: 70 },
  { key: 'completedHomework', label: 'Completed', width: 80 },
  { key: 'lateHomework', label: 'Late', width: 55 },
  { key: 'incompleteHomework', label: 'Incomplete', width: 85 },
  { key: 'assignedHomework', label: 'Assigned', width: 75 },
];

export default function ReportsScreen() {
  const { classId } = useLocalSearchParams<{ classId: string }>();
  const [classData, setClassData] = useState<Class | null>(null);
  const [startDate, setStartDate] = useState(startOfMonth(new Date()));
  const [endDate, setEndDate] = useState(new Date());
  const [exporting, setExporting] = useState(false);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Report modal state
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportTitle, setReportTitle] = useState('');
  const [reportColumns, setReportColumns] = useState<ReportColumn[]>([]);
  const [reportRows, setReportRows] = useState<ReportRow[]>([]);
  const htmlGeneratorRef = useRef<((filteredRows: ReportRow[]) => string) | null>(null);
  // In the PDF's file name.
  const reportKindRef = useRef('report');

  useEffect(() => {
    if (classId) {
      getClass(classId).then(setClassData);
    }
  }, [classId]);

  const day = (date: Date) => format(date, 'yyyy-MM-dd');
  // A start after the end moves the end along.
  const setStart = (value: string) => {
    const date = parseISO(value);
    setStartDate(date);
    if (date > endDate) setEndDate(date);
  };

  const dateRangeLabel = `${format(startDate, 'MMM d, yyyy')} - ${format(endDate, 'MMM d, yyyy')}`;

  // The class's roster, as the Classes screen shows it. Asking students by
  // classId would miss someone filed under another class they're also in.
  const fetchStudents = (): Promise<Student[]> => (classId ? getStudentsInClass(classId) : Promise.resolve([]));

  // The class's records for the dates chosen, for the students still in it.
  const fetchAttendance = async (studentIds: string[]): Promise<Attendance[]> => {
    if (studentIds.length === 0) return [];
    const inClass = new Set(studentIds);
    const records = await getClassAttendanceBetween(classId, startOfDay(startDate), endOfDay(endDate));
    return records.filter((a) => inClass.has(a.studentId));
  };

  const fetchHomework = async (studentIds: string[]): Promise<Homework[]> => {
    if (studentIds.length === 0) return [];
    const inClass = new Set(studentIds);
    const records = await getClassHomeworkBetween(classId, startOfDay(startDate), endOfDay(endDate));
    return records.filter((h) => inClass.has(h.studentId));
  };

  const openReportModal = (
    kind: string,
    title: string,
    columns: ReportColumn[],
    rows: ReportRow[],
    htmlGenerator: (filteredRows: ReportRow[]) => string
  ) => {
    setReportTitle(title);
    setReportColumns(columns);
    setReportRows(rows);
    htmlGeneratorRef.current = htmlGenerator;
    reportKindRef.current = kind;
    setShowReportModal(true);
  };

  const handleExportPdf = async (filteredRows: ReportRow[]) => {
    if (!htmlGeneratorRef.current) return;
    setPdfLoading(true);
    try {
      const html = htmlGeneratorRef.current(filteredRows);
      const range = { from: day(startDate), to: day(endDate) };
      await sharePdf(pdfFileName(classData?.name ?? '', range, reportKindRef.current), html, 'Export report', {
        landscape: true,
        onReady: () => setPdfLoading(false),
      });
    } catch (error) {
      console.error('Error exporting PDF:', error);
      // Not the snackbar: it would be behind the preview.
      Alert.alert("Couldn't export the report", 'Please try again.');
    } finally {
      setPdfLoading(false);
    }
  };

  const handleAttendanceReport = async () => {
    setExporting(true);
    try {
      const students = await fetchStudents();
      const attendance = await fetchAttendance(students.map((s) => s.id));
      const studentMap = new Map(students.map((s) => [s.id, `${s.firstName} ${s.lastName}`]));
      const rows = buildAttendanceRows(attendance, studentMap);
      const className = classData?.name || 'Class';

      openReportModal(
        'attendance-report',
        'Attendance Report',
        ATTENDANCE_COLUMNS,
        rows,
        (filtered) => generateAttendanceHtml(filtered, className, startDate, endDate)
      );
    } catch (error) {
      console.error('Error generating attendance report:', error);
      setError("Couldn't make the attendance report. Please try again.");
    } finally {
      setExporting(false);
    }
  };

  const handleHomeworkReport = async () => {
    setExporting(true);
    try {
      const students = await fetchStudents();
      const homework = await fetchHomework(students.map((s) => s.id));
      const studentMap = new Map(students.map((s) => [s.id, `${s.firstName} ${s.lastName}`]));
      const rows = buildHomeworkRows(homework, studentMap);
      const className = classData?.name || 'Class';

      openReportModal(
        'homework-report',
        'Homework Report',
        HOMEWORK_COLUMNS,
        rows,
        (filtered) => generateHomeworkHtml(filtered, className, startDate, endDate)
      );
    } catch (error) {
      console.error('Error generating homework report:', error);
      setError("Couldn't make the homework report. Please try again.");
    } finally {
      setExporting(false);
    }
  };

  const handleSummaryReport = async () => {
    setExporting(true);
    try {
      const students = await fetchStudents();
      const studentIds = students.map((s) => s.id);
      const [attendance, homework] = await Promise.all([
        fetchAttendance(studentIds),
        fetchHomework(studentIds),
      ]);
      const summaries = computeStudentSummaries(students, attendance, homework);
      const className = classData?.name || 'Class';

      openReportModal(
        'class-summary',
        'Class Summary',
        SUMMARY_COLUMNS,
        summaries,
        (filtered) => {
          const names = new Set(filtered.map((r) => r.studentName));
          return generateSummaryHtml(
            summaries.filter((s) => names.has(s.studentName)),
            className,
            startDate,
            endDate
          );
        }
      );
    } catch (error) {
      console.error('Error generating summary:', error);
      setError("Couldn't make the class summary. Please try again.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Reports',
        }}
      />
      <SafeAreaView style={styles.container} edges={[]}>
        <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.scrollContent}>
          <Section title="Dates">
            <View style={styles.dateRow}>
              <Text variant={typography.bodyLarge}>From</Text>
              <DateField value={day(startDate)} onChange={setStart} />
            </View>
            <View style={styles.dateRow}>
              <Text variant={typography.bodyLarge}>To</Text>
              <DateField value={day(endDate)} onChange={(v) => setEndDate(parseISO(v))} minimumDate={day(startDate)} />
            </View>
          </Section>

          <Section title="Reports">
            <Note>Preview a report for these dates, then export it as a PDF.</Note>
            <Rows>
              <Row
                wrap
                icon="calendar-check"
                title="Attendance Report"
                detail="Every attendance record"
                onPress={handleAttendanceReport}
                disabled={exporting}
              />
              <Row
                wrap
                icon="book-open-variant"
                title="Homework Report"
                detail="Every homework, with evaluations"
                onPress={handleHomeworkReport}
                disabled={exporting}
              />
              <Row
                wrap
                icon="clipboard-text-outline"
                title="Class Summary"
                detail="Per student: stars, attendance, homework"
                onPress={handleSummaryReport}
                disabled={exporting}
              />
            </Rows>
          </Section>

          {exporting && (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="small" />
              <Text variant={typography.caption} style={styles.loadingText}>
                Preparing report...
              </Text>
            </View>
          )}
        </ScrollView>
        <AppSnackbar message={error} onDismiss={() => setError(null)} wrapInPortal={false} />
      </SafeAreaView>

      {/* Report Modal (used for all three reports) */}
      <ReportModal
        visible={showReportModal}
        onClose={() => setShowReportModal(false)}
        onExportPdf={handleExportPdf}
        title={reportTitle}
        name={classData?.name || 'Class'}
        dateRange={dateRangeLabel}
        columns={reportColumns}
        rows={reportRows}
        pdfLoading={pdfLoading}
      />
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    padding: spacing.lg,
    gap: spacing.lg,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
  },
  loadingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  loadingText: {
    color: colors.textSecondary,
  },
});
