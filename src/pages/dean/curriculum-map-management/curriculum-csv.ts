import { CurriculumMapEntry, CurriculumMapGrouped } from '@type/curriculum-map.type';
import { escapeCsvField } from '@utils/grading.util';

const CSV_HEADERS = [
    'Year Level',
    'Term',
    'Course Code',
    'Descriptive Title',
    'Lec Units',
    'Lab Units',
    'Total Units',
    'Prerequisites'
];

// Same source order as the printed sheet: the entry's per-type units first, then the course's
function getUnits(entry: CurriculumMapEntry, typeCodes: string[], fallback: number): number {
    const typeCode = typeCodes.find((code) => entry.type_units?.[code] !== undefined);
    const value = Number(typeCode
        ? entry.type_units?.[typeCode]
        : fallback);

    return Number.isFinite(value)
        ? value
        : 0;
}

function formatPrerequisites(entry: CurriculumMapEntry): string {
    const codes = (entry.prerequisites ?? [])
        .map((prerequisite) => prerequisite.code)
        .filter(Boolean);

    return codes.length > 0
        ? codes.join(', ')
        : 'None';
}

/**
 * Builds the curriculum as CSV: one row per subject, in the same year and term order as the screen.
 *
 * @param grouped - The curriculum grouped by year level and term.
 * @param programLabel - The program shown in the header lines.
 * @param schoolYearLabel - The revision shown in the header lines.
 * @returns The CSV text.
 */
export function generateCurriculumCsv(
    grouped: CurriculumMapGrouped[],
    programLabel?: string,
    schoolYearLabel?: string
): string {
    const lines: string[] = [];

    lines.push(`${escapeCsvField('Program')},${escapeCsvField(programLabel ?? '')}`);
    lines.push(`${escapeCsvField('Curriculum Revision')},${escapeCsvField(schoolYearLabel ?? 'Baseline')}`);
    lines.push(`${escapeCsvField('Export Date')},${escapeCsvField(new Date()
        .toLocaleDateString('en-PH'))}`);
    lines.push('');
    lines.push(CSV_HEADERS.map(escapeCsvField)
        .join(','));

    for (const group of grouped) {
        for (const term of group.terms) {
            for (const entry of term.entries) {
                lines.push([
                    escapeCsvField(`Year ${group.yearLevel}`),
                    escapeCsvField(term.termTypeLabel),
                    escapeCsvField(entry.course_code),
                    escapeCsvField(entry.course_title),
                    escapeCsvField(getUnits(entry, ['LEC', 'LECTURE'], entry.lecture_units)),
                    escapeCsvField(getUnits(entry, ['LAB', 'LABORATORY'], entry.laboratory_units)),
                    escapeCsvField(Number(entry.total_units ?? 0)),
                    escapeCsvField(formatPrerequisites(entry))
                ].join(','));
            }
        }
    }

    return lines.join('\r\n');
}

/**
 * Names the export file, e.g. "BSIT_curriculum_2026-2027.csv".
 */
export function getCurriculumCsvFilename(programCode?: string, schoolYearLabel?: string): string {
    const code = (programCode || 'program').replace(/[^\w-]+/g, '_');
    const year = schoolYearLabel?.match(/\d{4}\s*[-–]\s*\d{4}/)?.[0]?.replace(/\s|–/g, (c) => (c === '–'
        ? '-'
        : '')) ?? 'baseline';

    return `${code}_curriculum_${year}.csv`;
}