-- ====================================================================
-- Registrar curriculum view + anon lockdown of the course/program catalog
--
--   * The registrar's read-only "Program Curriculum" page reads fn_get_programs,
--     fn_get_program_by_id, fn_get_curriculum_map, fn_get_program_elective_tracks and the
--     school year / term type lists. None of them checks a role, so the Registrar can already
--     call them: no function body changes here.
--   * The course, course type, program and curriculum functions were granted to anon (signed-out
--     visitors), so the subject catalog could be read straight from the API without logging in.
--     Nothing before sign-in uses them (login, forgot-password and set-password only call auth).
--     Every overload of each name loses EXECUTE for PUBLIC and anon and keeps it for
--     authenticated and service_role. The write functions also check roles in their bodies;
--     they are included so a signed-out call is refused before it runs.
-- Idempotent: REVOKE/GRANT can run again; names that do not exist are skipped.
-- ====================================================================
BEGIN;

DO $$
DECLARE
    v_fn RECORD;
BEGIN
    FOR v_fn IN
        SELECT p.oid::regprocedure AS signature
        FROM pg_proc p
        INNER JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname = ANY (ARRAY[
              -- Course catalog reads
              'fn_list_courses_json',
              'fn_get_courses',
              'fn_get_course_by_id',
              'fn_get_course_types',
              'fn_list_course_types_json',
              'fn_get_course_type_by_id',
              -- Program and curriculum reads
              'fn_get_programs',
              'fn_get_program_by_id',
              'fn_list_programs_json',
              'fn_get_curriculum_map',
              'fn_get_program_elective_tracks',
              'fn_generate_program_code',
              -- Catalog writes (role-checked inside, but never for signed-out callers)
              'fn_create_course',
              'fn_update_course',
              'fn_delete_course',
              'fn_bulk_delete_courses',
              'fn_bulk_create_courses',
              'fn_create_course_type',
              'fn_update_course_type',
              'fn_delete_course_type',
              'fn_bulk_create_course_types',
              'fn_create_program',
              'fn_update_program',
              'fn_create_program_level',
              'fn_update_program_level',
              'fn_bulk_create_program_levels',
              'fn_create_curriculum_map_entry',
              'fn_update_curriculum_map_entry',
              'fn_delete_curriculum_map_entry',
              'fn_bulk_create_curriculum_map',
              'fn_set_program_elective_tracks'
          ])
    LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', v_fn.signature);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', v_fn.signature);
    END LOOP;
END;
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;
