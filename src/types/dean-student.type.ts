import { StudentStatus } from '@type/enrollment.type';

export type ProgramAssignmentState = 'Assigned' | 'Unassigned';

// One row of the Dean's student list (fn_list_dean_students_json)
export interface DeanStudentRow {
    id: string;
    student_number: string;
    student_name: string;
    email: string;
    year_level: number;
    year_level_overridden?: boolean;
    status: StudentStatus;
    program_id: string | null;
    program_code: string;
    program_name: string;
    assignment_state: ProgramAssignmentState;
    total_count: number;
}