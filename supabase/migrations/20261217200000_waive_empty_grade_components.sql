-- ====================================================================
-- Migration: 20261217200000_waive_empty_grade_components.sql
-- Empty grading components are waived instead of counting as 0%.
--   fn_calculate_final_grade: a component whose items have nothing counted yet (no graded work
--   and no missed item) no longer adds its weight to the total, so the remaining components'
--   weights are redistributed to 100%. Example: Quizzes 40% (empty) + Performance Tasks 60% at
--   100% now gives 100%, not 60%. A missed item (closed, never submitted) still counts as 0, so
--   skipping work never raises a grade. If every component is empty, no grade is calculated.
--   Only Draft grades are recalculated (unchanged), so Submitted/Approved/Released grades keep
--   their values.
-- The breakdown RPCs already return percentage = NULL for an empty component; the app now
-- leaves those components out of the total weight, matching this formula.
-- Body is the 20261104031000 definition with the weight rule changed. Same signature and grants.
-- ====================================================================
BEGIN;

CREATE OR REPLACE FUNCTION public.fn_calculate_final_grade(p_enrollment_id uuid, p_grading_period_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_section_id          UUID;
  v_component           RECORD;
  v_component_score     NUMERIC(8,2);
  v_component_max       NUMERIC(8,2);
  v_component_weighted  NUMERIC(8,2);
  v_total_weight        NUMERIC(8,2) := 0;
  v_total_weighted      NUMERIC(8,2) := 0;
  v_component_count     INTEGER := 0;
  v_raw_grade           NUMERIC(5,2);
  v_transmuted_grade    NUMERIC(5,2);
  v_existing_grade_id   UUID;
  v_existing_status     TEXT;
  v_program_id          UUID;
  v_school_year_id      UUID;
BEGIN
  SELECT s.id, t.school_year_id INTO v_section_id, v_school_year_id
  FROM public.enrollments e
  INNER JOIN public.sections s ON s.id = e.section_id
  LEFT JOIN public.terms t ON t.id = s.term_id
  WHERE e.id = p_enrollment_id AND e.deleted_at IS NULL;

  IF v_section_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Enrollment not found.');
  END IF;

  SELECT id, status::TEXT INTO v_existing_grade_id, v_existing_status
  FROM public.section_final_grades
  WHERE enrollment_id     = p_enrollment_id
    AND grading_period_id = p_grading_period_id
    AND deleted_at        IS NULL;

  -- A grade that has left Draft is locked; recalculating it would silently undo the submission
  IF v_existing_grade_id IS NOT NULL AND v_existing_status <> 'Draft' THEN
    RETURN jsonb_build_object(
      'success', false,
      'message', 'Grade is already ' || v_existing_status || ' and locked, so it was not recalculated.'
    );
  END IF;

  FOR v_component IN
    SELECT gc.id, gc.name, gc.weight
    FROM public.grading_components gc
    WHERE gc.section_id        = v_section_id
      AND gc.grading_period_id = p_grading_period_id
      AND gc.deleted_at        IS NULL
  LOOP
    -- Same counting rules as the grade breakdowns (see fn_component_item_scores)
    SELECT
      COALESCE(SUM(i.counted_points), 0),
      COALESCE(SUM(i.counted_max),    0)
    INTO v_component_score, v_component_max
    FROM public.fn_component_item_scores(p_enrollment_id, v_component.id) i;

    v_component_count := v_component_count + 1;

    -- An empty component (nothing graded or missed yet) is waived: its weight is left out of the
    -- total, so the other components' weights are redistributed to 100%
    IF v_component_max > 0 THEN
      v_component_weighted := (v_component_score / v_component_max) * v_component.weight;
      v_total_weight   := v_total_weight   + v_component.weight;
      v_total_weighted := v_total_weighted + v_component_weighted;
    END IF;
  END LOOP;

  IF v_component_count = 0 THEN
    RETURN jsonb_build_object('success', false, 'message', 'No grading components found for this period.');
  END IF;

  IF v_total_weight = 0 THEN
    RETURN jsonb_build_object('success', false, 'message', 'No graded work yet in any grading component for this period, so no grade was calculated.');
  END IF;

  -- Keep the result inside 0..100 even if a score is out of range
  v_raw_grade := LEAST(100, GREATEST(0, ROUND((v_total_weighted / v_total_weight) * 100, 2)));

  SELECT st.program_id INTO v_program_id
  FROM public.enrollments e
  INNER JOIN public.students st ON st.id = e.student_id
  WHERE e.id = p_enrollment_id AND e.deleted_at IS NULL;

  -- Pick numeric transmuted grade matching the score range
  -- Use the section's own academic-year scale (global rows only as a fallback) and
  -- never a special-grade row such as INC/DRP
  SELECT gtt.transmuted_grade INTO v_transmuted_grade
  FROM public.grade_transmutation_tables gtt
  WHERE (gtt.program_id = v_program_id OR gtt.program_id IS NULL)
    AND (gtt.school_year_id = v_school_year_id OR gtt.school_year_id IS NULL)
    AND gtt.special_code IS NULL
    AND v_raw_grade    >= gtt.min_percentage
    AND gtt.transmuted_grade IS NOT NULL
    AND gtt.deleted_at IS NULL
  ORDER BY (gtt.school_year_id IS NOT NULL) DESC, (gtt.program_id IS NOT NULL) DESC, gtt.min_percentage DESC
  LIMIT 1;

  IF v_existing_grade_id IS NOT NULL THEN
    UPDATE public.section_final_grades
    SET
      raw_grade        = v_raw_grade,
      final_grade      = v_raw_grade,
      transmuted_grade = v_transmuted_grade,
      remarks          = 'Auto-calculated via fn_calculate_final_grade'
    WHERE id = v_existing_grade_id
      AND status = 'Draft';
  ELSE
    INSERT INTO public.section_final_grades (
      enrollment_id,
      grading_period_id,
      raw_grade,
      final_grade,
      transmuted_grade,
      status,
      remarks
    ) VALUES (
      p_enrollment_id,
      p_grading_period_id,
      v_raw_grade,
      v_raw_grade,
      v_transmuted_grade,
      'Draft',
      'Auto-calculated via fn_calculate_final_grade'
    );
  END IF;

  RETURN jsonb_build_object(
    'success',          true,
    'enrollment_id',    p_enrollment_id,
    'grading_period_id', p_grading_period_id,
    'raw_grade',        v_raw_grade,
    'transmuted_grade', v_transmuted_grade,
    'total_weight_used', v_total_weight,
    'message',          'Grade calculated and saved successfully.'
  );

EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object(
    'success', false,
    'message', SQLERRM
  );
END;
$function$;

-- Internal helper: only called by other functions (same as 20261104031000)
REVOKE EXECUTE ON FUNCTION public.fn_calculate_final_grade(uuid, uuid) FROM PUBLIC, anon, authenticated;

COMMIT;
