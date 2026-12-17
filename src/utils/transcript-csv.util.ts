import { StudentTranscript, TranscriptCourse } from '@type/records.type';
import { formatGrade, formatGwa } from '@utils/grade-display.util';
import { escapeCsvField } from '@utils/grading.util';

function formatNumber(value: number | null | undefined): string {
    return value !== null && value !== undefined
        ? String(Number(value))
        : '';
}

function getRemarks(course: TranscriptCourse): string {
    if (course.is_passing === null) return '';

    return course.is_passing
        ? 'Passed'
        : 'Failed';
}

function toCsvRow(values: (string | number | null | undefined)[]): string {
    return values.map(escapeCsvField)
        .join(',');
}

/**
 * Builds a grade report as CSV: a short header block, then one row per subject with its term,
 * a Term GWA row after each term, and the cumulative summary at the end.
 *
 * @param transcript - The student's transcript, as fn_get_student_transcript returns it.
 * @returns The CSV text.
 */
export function buildTranscriptCsv(transcript: StudentTranscript): string {
    const lines: string[] = [
        toCsvRow([transcript.is_official
            ? 'Official Transcript of Records'
            : 'Grade Report']),
        toCsvRow(['Student No.', transcript.student.student_number]),
        toCsvRow(['Student Name', transcript.student.full_name]),
        toCsvRow(['Program', transcript.program
            ? `${transcript.program.code} - ${transcript.program.name}`
            : '']),
        toCsvRow(['Year Level', transcript.student.year_level]),
        toCsvRow(['Generated', new Date()
            .toLocaleString('en-PH')]),
        '',
        toCsvRow(['School Year', 'Term', 'Course Code', 'Descriptive Title', 'Units', 'Final Grade', 'Remarks'])
    ];

    for (const term of transcript.terms) {
        for (const course of term.courses) {
            lines.push(toCsvRow([
                term.school_year_label,
                term.term_label,
                course.course_code,
                course.course_title,
                formatNumber(course.units),
                formatGrade(course.grade, course.special_grade),
                getRemarks(course)
            ]));
        }
        lines.push(toCsvRow([term.school_year_label, term.term_label, '', 'Term GWA', formatNumber(term.earned_units), formatGwa(term.term_gwa), '']));
    }

    lines.push('');
    lines.push(toCsvRow(['Total Units Earned', formatNumber(transcript.summary.total_units_earned)]));
    lines.push(toCsvRow(['Cumulative GWA', formatGwa(transcript.summary.cumulative_gwa)]));

    return lines.join('\r\n');
}