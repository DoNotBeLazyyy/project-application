import { CommonBadgeStatus } from '@components/badge/CommonBadgeStatus';
import CommonButton from '@components/button/CommonButton';
import { ExamIcon } from '@phosphor-icons/react';
import { EnrollmentStudentRow, StudentStatus } from '@type/enrollment.type';
import { MobileCardColDef } from '@type/table.type';
import { useMemo } from 'react';

const STUDENT_STATUS_VARIANT_MAP: Record<StudentStatus, 'success' | 'error' | 'warning' | 'info'> = {
    Active: 'success',
    Inactive: 'warning',
    LOA: 'warning',
    Graduated: 'info',
    Expelled: 'error'
};

export function useEnrollmentStudentTableConfig(onViewGrades?: (row: EnrollmentStudentRow) => void) {
    const columnDefs = useMemo<MobileCardColDef[]>(function() {
        return [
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
                valueFormatter: (params) => `Year ${params.value}`
            },
            {
                field: 'enrolled_count',
                flex: 1,
                headerName: 'Subjects',
                sortable: true
            },
            {
                field: 'enrolled_units',
                flex: 1,
                headerName: 'Units',
                sortable: true,
                valueFormatter: (params) => Number(params.value)
                    .toFixed(1)
            },
            {
                field: 'enrollment_state',
                flex: 1,
                headerName: 'Enrollment',
                sortable: true,
                cellRenderer: (params: { data: EnrollmentStudentRow }) => (
                    <div className="flex h-full items-center">
                        <CommonBadgeStatus
                            label={params.data.enrollment_state}
                            variant={params.data.enrollment_state === 'Enrolled'
                                ? 'success'
                                : 'warning'}
                        />
                    </div>
                )
            },
            {
                field: 'status',
                flex: 1,
                headerName: 'Student Status',
                mobileCard: 'hidden',
                sortable: true,
                cellRenderer: (params: { data: EnrollmentStudentRow }) => (
                    <div className="flex h-full items-center">
                        <CommonBadgeStatus
                            label={params.data.status}
                            variant={STUDENT_STATUS_VARIANT_MAP[params.data.status]}
                        />
                    </div>
                )
            },
            ...(onViewGrades
                ? [{
                    colId: 'view_grades',
                    flex: 1,
                    headerName: 'Grades',
                    mobileCard: 'hidden' as const,
                    sortable: false,
                    cellRenderer: (params: { data: EnrollmentStudentRow }) => (
                        <div className="flex h-full items-center">
                            <CommonButton
                                size="small"
                                startIcon={<ExamIcon size={16} />}
                                variant="text"
                                onClick={(event) => {
                                    // Opening grades must not also open the enrollment workspace
                                    event.stopPropagation();
                                    onViewGrades(params.data);
                                }}
                            >
                                View
                            </CommonButton>
                        </div>
                    )
                }]
                : [])
        ];
    }, [onViewGrades]);

    return { columnDefs };
}