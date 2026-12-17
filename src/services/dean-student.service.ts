import { callRpc } from '@services/supabase.wrapper';
import { DeanStudentRow } from '@type/dean-student.type';
import { CommonListResDto, SortStringDto } from '@type/http.type';
import { ServiceResult } from '@type/service.type';

/**
 * Lists the students a Dean manages: their department's students plus students with no program yet.
 */
export async function listDeanStudents(
    page: number,
    size: number,
    search: string,
    sort: SortStringDto[]
): Promise<ServiceResult<CommonListResDto<DeanStudentRow>>> {
    return callRpc<CommonListResDto<DeanStudentRow>>('fn_list_dean_students_json', {
        p_page: page,
        p_search: search || null,
        p_size: size,
        p_sort: sort.length > 0
            ? sort
            : null
    });
}