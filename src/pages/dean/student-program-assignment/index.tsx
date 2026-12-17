import { CommonBadgeStatus } from '@components/badge/CommonBadgeStatus';
import { SortColumn } from '@components/modal/sort-modal/SortColumnItem';
import CommonTableCard from '@components/table-card/CommonTableCard';
import AssignProgramModal from '@pages/shared/records/AssignProgramModal';
import { listDeanStudents } from '@services/dean-student.service';
import { DeanStudentRow } from '@type/dean-student.type';
import { SortStringDto } from '@type/http.type';
import { MobileCardColDef } from '@type/table.type';
import { useMemo, useRef, useState } from 'react';

const SORT_COLUMNS: SortColumn[] = [
    { field: 'student_number', label: 'Student No.' },
    { field: 'student_name', label: 'Student Name' },
    { field: 'program_code', label: 'Program' },
    { field: 'year_level', label: 'Year Level' },
    { field: 'assignment_state', label: 'Assignment' }
];

/**
 * The Dean assigns each student's program and year level: their department's students, plus
 * students who have no program yet. Clicking a row opens the assignment form.
 */
export default function StudentProgramAssignment() {
    const [selectedStudent, setSelectedStudent] = useState<DeanStudentRow | null>(null);
    const [refreshKey, setRefreshKey] = useState(0);
    // Rows of the latest page, so a row click can find the full student record
    const rowsRef = useRef<Map<string, DeanStudentRow>>(new Map());

    const columnDefs = useMemo<MobileCardColDef[]>(() => [
        {
            field: 'student_number',
            flex: 1,
            headerName: 'Student No.',
            mobileCard: 'subtitle',
            sortable: true
        },
        {
            field: 'student_name',
            flex: 2,
            headerName: 'Student Name',
            mobileCard: 'title',
            sortable: true
        },
        {
            field: 'program_code',
            flex: 1,
            headerName: 'Program',
            sortable: true
        },
        {
            field: 'year_level',
            flex: 1,
            headerName: 'Year',
            sortable: true,
            valueFormatter: (params) => (params.data?.program_id
                ? `Year ${params.value}`
                : '—')
        },
        {
            field: 'assignment_state',
            flex: 1,
            headerName: 'Assignment',
            sortable: true,
            cellRenderer: (params: { data: DeanStudentRow }) => (
                <div className="flex h-full items-center">
                    <CommonBadgeStatus
                        label={params.data.assignment_state === 'Assigned'
                            ? 'Assigned'
                            : 'Needs program'}
                        variant={params.data.assignment_state === 'Assigned'
                            ? 'success'
                            : 'warning'}
                    />
                </div>
            )
        }
    ], []);

    async function fetchStudents(page: number, size: number, search: string, sort: SortStringDto[]) {
        const result = await listDeanStudents(page, size, search, sort);
        for (const row of result.data?.content ?? []) {
            rowsRef.current.set(row.id, row);
        }
        return result;
    }

    function handleRowClick(id: string) {
        const row = rowsRef.current.get(id);
        if (row) setSelectedStudent(row);
    }

    return (
        <div className="flex flex-col gap-4 h-full">
            <CommonTableCard<DeanStudentRow>
                cardHeaderProps={{
                    subheader: 'Assign or correct each student\'s program and year level. Click a student to manage.',
                    title: 'Student Program & Year Level'
                }}
                dependencies={[refreshKey]}
                showSubheader={true}
                sortColumns={SORT_COLUMNS}
                tableProps={{
                    leadingColumnDefs: columnDefs
                }}
                uniqueIdKey="id"
                onFetch={fetchStudents}
                onRowClick={handleRowClick}
            />
            {selectedStudent && (
                <AssignProgramModal
                    currentProgramId={selectedStudent.program_id}
                    currentProgramName={selectedStudent.program_id
                        ? `${selectedStudent.program_code} · ${selectedStudent.program_name}`
                        : null}
                    currentYearLevel={selectedStudent.year_level}
                    currentYearLevelOverridden={Boolean(selectedStudent.year_level_overridden)}
                    open={Boolean(selectedStudent)}
                    studentId={selectedStudent.id}
                    title={`Program & Year Level · ${selectedStudent.student_name}`}
                    onClose={() => setSelectedStudent(null)}
                    onSuccess={() => {
                        setSelectedStudent(null);
                        setRefreshKey((previous) => previous + 1);
                    }}
                />
            )}
        </div>
    );
}