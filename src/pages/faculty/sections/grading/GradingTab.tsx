import CommonButton from '@components/button/CommonButton';
import CommonTabMenu from '@components/tab-menu/CommonTabMenu';
import GradeSheetPanel from '@pages/faculty/sections/grading/GradeSheetPanel';
import GradingComponentPanel from '@pages/faculty/sections/grading/GradingComponentPanel';
import SectionThresholdModal from '@pages/faculty/sections/grading/SectionThresholdModal';
import SpecialGradeFlagModal from '@pages/faculty/sections/grading/SpecialGradeFlagModal';
import { CheckCircleIcon, SlidersHorizontalIcon, WarningCircleIcon } from '@phosphor-icons/react';
import { listAssessments } from '@services/assessment.service';
import {
    applySpecialGradeFlag,
    calculateAllGradesForPeriod,
    createGradingComponent,
    deleteGradingComponent,
    dismissSpecialGradeFlag,
    getSectionSpecialGradeOverrides,
    isSectionGradingLocked,
    listGradeSheet,
    listGradingComponents,
    listGradingPeriodsBySection,
    listSpecialGradeFlags,
    reseedSectionGrading,
    setEnrollmentSpecialGrade,
    submitSectionGrades,
    updateGradingComponent
} from '@services/faculty.service';
import { getSectionById } from '@services/section.service';
import { useToastStore } from '@stores/toast.store';
import { AssessmentListRow } from '@type/assessment.type';
import {
    GradeCalculationFailure,
    GradeSheetRow,
    GradingComponent,
    GradingComponentFormValues,
    GradingPeriod
} from '@type/faculty.type';
import { SectionOverridableRule, SpecialGradeFlag } from '@type/grading-config.type';
import { toIsoDateKey } from '@utils/date.util';
import {
    SyntheticEvent, useEffect, useMemo, useRef, useState
} from 'react';

interface GradingTabProps {
    courseCode?: string;
    courseTitle?: string;
    sectionCode?: string;
    sectionId: string;
}

export default function GradingTab({
    courseCode,
    courseTitle,
    sectionCode,
    sectionId
}: GradingTabProps) {
    const [periods, setPeriods] = useState<GradingPeriod[]>([]);
    // "No grading periods" is only true once the list has loaded; before that, or after a failed
    // call, the tab says so instead of claiming the term has none
    const [periodLoad, setPeriodLoad] = useState<'loading' | 'done' | 'failed'>('loading');
    const [periodReloadKey, setPeriodReloadKey] = useState(0);
    const [activePeriodId, setActivePeriodId] = useState('');
    const [components, setComponents] = useState<GradingComponent[]>([]);
    const [assessments, setAssessments] = useState<AssessmentListRow[]>([]);
    const [calculationFailures, setCalculationFailures] = useState<GradeCalculationFailure[]>([]);
    const [gradeSheet, setGradeSheet] = useState<GradeSheetRow[]>([]);
    const [isSheetLoading, setIsSheetLoading] = useState(false);
    const [sheetError, setSheetError] = useState<string | null>(null);
    const [isLocked, setIsLocked] = useState(false);
    const [specialGradeFlags, setSpecialGradeFlags] = useState<SpecialGradeFlag[]>([]);
    const [flagPendingDismissal, setFlagPendingDismissal] = useState<SpecialGradeFlag | null>(null);
    const [isFlagBusy, setIsFlagBusy] = useState(false);
    const [overridableRules, setOverridableRules] = useState<SectionOverridableRule[]>([]);
    const [isThresholdOpen, setIsThresholdOpen] = useState(false);
    const [isSubmittingGrades, setIsSubmittingGrades] = useState(false);
    const [isCalculating, setIsCalculating] = useState(false);
    const [mobileGradingView, setMobileGradingView] = useState<'sheet' | 'components'>('sheet');
    // Only the newest period load may update the screen
    const periodRequestRef = useRef(0);
    // Periods the teacher emptied during this visit; they are not re-seeded with defaults
    const clearedPeriodIdsRef = useRef<Set<string>>(new Set());

    useEffect(function() {
        let active = true;
        setPeriodLoad('loading');

        async function fetchPeriods() {
            const result = await listGradingPeriodsBySection(sectionId);

            if (!active) {
                return;
            }

            if (result.error) {
                setPeriodLoad('failed');
                return;
            }

            const loaded = result.data ?? [];
            setPeriods(loaded);
            setActivePeriodId(loaded[0]?.id ?? '');
            setPeriodLoad('done');
        }

        fetchPeriods();
        fetchOverridableRules();

        return function() {
            active = false;
        };
    }, [sectionId, periodReloadKey]);

    useEffect(function() {
        if (!activePeriodId) return;
        // Clear the previous period's sheet so it never shows under the new period's tab
        setComponents([]);
        setGradeSheet([]);
        setSpecialGradeFlags([]);
        setCalculationFailures([]);
        setIsLocked(false);
        fetchPeriodData(true);
    }, [sectionId, activePeriodId]);

    async function fetchOverridableRules() {
        const result = await getSectionSpecialGradeOverrides(sectionId);
        setOverridableRules(result.data ?? []);
    }

    /**
     * Loads the active period's components, grade sheet, lock and flags. Only the latest call
     * updates the screen, so a slow answer for a period the teacher already left is dropped.
     *
     * @param allowSeed - True when the period is opened: a period with no components gets the
     * default ones. After the teacher deletes components, nothing is re-created.
     */
    async function fetchPeriodData(allowSeed = false) {
        const requestId = periodRequestRef.current + 1;
        periodRequestRef.current = requestId;
        const periodId = activePeriodId;

        function isStale() {
            return periodRequestRef.current !== requestId;
        }

        setIsSheetLoading(true);
        setSheetError(null);

        const [componentsResult, gradeSheetResult, lockedResult, flagsResult, assessmentsResult] = await Promise.all([
            listGradingComponents(sectionId, periodId),
            listGradeSheet(sectionId, periodId),
            isSectionGradingLocked(sectionId, periodId),
            listSpecialGradeFlags(sectionId, periodId),
            listAssessments(sectionId)
        ]);

        if (isStale()) return;

        setIsSheetLoading(false);
        setSheetError(gradeSheetResult.error
            ? (gradeSheetResult.error.message || 'The grade sheet could not be loaded.')
            : null);

        if (assessmentsResult.data) setAssessments(assessmentsResult.data);

        let loadedComponents = componentsResult.data ?? [];

        // A period opened with no components shows the inherited defaults. A failed load, or a
        // period the teacher emptied on purpose, is left as it is.
        const canSeed = allowSeed
            && !componentsResult.error
            && !clearedPeriodIdsRef.current.has(periodId);

        if (loadedComponents.length === 0 && canSeed) {
            const silent = { silent: true };
            await reseedSectionGrading(sectionId, silent);
            const refetched = await listGradingComponents(sectionId, periodId);
            if (isStale()) return;

            if (refetched.data && refetched.data.length > 0) {
                loadedComponents = refetched.data;
            }
            else {
                const sectionRes = await getSectionById(sectionId);
                const currentPeriod = periods.find((p) => p.id === periodId);
                const periodSeq = currentPeriod?.sequence ?? 1;
                const periodName = currentPeriod?.name?.toLowerCase() ?? '';

                const matchingPeriod = sectionRes.data?.grading_periods?.find(
                    (gp) => gp.sequence === periodSeq || gp.name.toLowerCase() === periodName
                );

                const defaultsToSeed = matchingPeriod?.components?.length
                    ? matchingPeriod.components
                    : [
                        { name: 'Quizzes', weight: 30 },
                        { name: 'Class Standing', weight: 30 },
                        { name: 'Major Exam', weight: 40 }
                    ];

                for (const comp of defaultsToSeed) {
                    await createGradingComponent(sectionId, periodId, {
                        name: comp.name,
                        weight: String(comp.weight)
                    }, silent);
                }

                const finalComps = await listGradingComponents(sectionId, periodId);
                if (isStale()) return;

                if (finalComps.data && finalComps.data.length > 0) {
                    loadedComponents = finalComps.data;
                }
                else {
                    loadedComponents = defaultsToSeed.map((comp, idx) => ({
                        id: `default-${idx}`,
                        name: comp.name,
                        weight: Number(comp.weight)
                    }));
                }
            }
        }

        setComponents(loadedComponents);
        // A failed load clears the sheet instead of leaving the previous one on screen
        setGradeSheet(gradeSheetResult.data ?? []);
        setSpecialGradeFlags(flagsResult.data ?? []);
        setIsLocked(Boolean(lockedResult.data));
    }

    /**
     * Components with no work to count yet: no published item has submissions or has closed.
     * fn_calculate_final_grade waives these and redistributes their weight to the others. An
     * item that closed without a submission counts as missed (0), so it is not "empty".
     */
    const emptyComponentNames = useMemo(function() {
        const now = Date.now();

        return components
            .filter(function(component) {
                return !assessments.some(function(assessment) {
                    const closesAt = assessment.closes_at ?? assessment.due_at;
                    const hasClosed = Boolean(closesAt) && new Date(closesAt as string)
                        .getTime() < now;

                    return assessment.grading_component_id === component.id
                        && assessment.is_published
                        && (assessment.submission_count > 0 || hasClosed);
                });
            })
            .map((component) => component.name);
    }, [components, assessments]);

    function handleTabChange(_: SyntheticEvent, value: string) {
        setActivePeriodId(value);
    }

    async function handleCreate(values: GradingComponentFormValues): Promise<boolean> {
        const result = await createGradingComponent(sectionId, activePeriodId, values);
        if (result.error) return false;

        await fetchPeriodData();
        return true;
    }

    async function handleUpdate(componentId: string, values: GradingComponentFormValues) {
        const result = await updateGradingComponent(componentId, values);
        if (!result.error) await fetchPeriodData();
    }

    async function handleDelete(componentId: string) {
        const result = await deleteGradingComponent(componentId);
        if (result.error) return;

        // The teacher emptied this period on purpose, so opening it again keeps it empty
        if (components.every((c) => c.id === componentId)) {
            clearedPeriodIdsRef.current.add(activePeriodId);
        }
        await fetchPeriodData();
    }

    /**
     * Saves every component change in one go. Each call runs silently so the teacher sees one
     * toast at the end: success only when every change went through, otherwise the first failure.
     */
    async function handleBatchSave(
        updates: { id: string; name: string; weight: number }[],
        creates: { name: string; weight: number }[],
        deletes: string[]
    ) {
        const silent = { silent: true };
        const failures: string[] = [];

        // 1. Process deletes first
        if (deletes.length > 0) {
            const deleteResults = await Promise.all(deletes.map((id) => deleteGradingComponent(id, silent)));
            deleteResults.forEach((result) => {
                if (result.error) failures.push(result.error.message);
            });
        }

        // 2. Order updates so weight decreases run before weight increases
        const sortedUpdates = [...updates].sort((a, b) => {
            const origA = components.find((c) => c.id === a.id)?.weight ?? 0;
            const origB = components.find((c) => c.id === b.id)?.weight ?? 0;
            return (a.weight - origA) - (b.weight - origB);
        });

        for (const u of sortedUpdates) {
            const result = await updateGradingComponent(u.id, {
                name: u.name,
                weight: String(u.weight)
            }, silent);
            if (result.error) failures.push(`${u.name}: ${result.error.message}`);
        }

        // 3. Process creations
        for (const c of creates) {
            const result = await createGradingComponent(sectionId, activePeriodId, {
                name: c.name,
                weight: String(c.weight)
            }, silent);
            if (result.error) failures.push(`${c.name}: ${result.error.message}`);
        }

        if (failures.length > 0) {
            useToastStore.getState()
                .showToast(`Some component changes were not saved. ${failures[0]}`, 'error');
        }
        else {
            useToastStore.getState()
                .showToast('Grading components saved successfully.', 'success');
        }
        await fetchPeriodData();
    }

    async function handleCalculate() {
        if (isCalculating) return;

        setIsCalculating(true);
        try {
            const result = await calculateAllGradesForPeriod(sectionId, activePeriodId);
            if (result.error) return;

            setCalculationFailures(result.data?.failures ?? []);
            await fetchPeriodData();
        }
        finally {
            setIsCalculating(false);
        }
    }

    function handleDismissFailures() {
        setCalculationFailures([]);
    }

    async function handleApplyFlag(flag: SpecialGradeFlag) {
        setIsFlagBusy(true);
        const result = await applySpecialGradeFlag(flag.id);
        setIsFlagBusy(false);

        // callRpc already shows the server's success or error message
        if (result.error) return;

        await fetchPeriodData();
    }

    function handleRequestDismissFlag(flag: SpecialGradeFlag) {
        setFlagPendingDismissal(flag);
    }

    async function handleConfirmDismissFlag(reason: string) {
        if (!flagPendingDismissal) return;

        setIsFlagBusy(true);
        const result = await dismissSpecialGradeFlag(flagPendingDismissal.id, reason);
        setIsFlagBusy(false);

        // callRpc already shows the server's success or error message
        if (result.error) return;

        setFlagPendingDismissal(null);
        await fetchPeriodData();
    }

    async function handleUpdateSpecialGrade(enrollmentId: string, specialGrade: string | null) {
        setIsFlagBusy(true);
        const result = await setEnrollmentSpecialGrade(enrollmentId, activePeriodId, specialGrade);
        setIsFlagBusy(false);

        // callRpc already shows "Special grade set to X." or the error
        if (result.error) return;

        await fetchPeriodData();
    }

    async function handleReseed() {
        const result = await reseedSectionGrading(sectionId);
        if (!result.error) await fetchPeriodData();
    }

    async function handleSubmitGrades() {
        setIsSubmittingGrades(true);
        const result = await submitSectionGrades(sectionId, activePeriodId);
        setIsSubmittingGrades(false);

        // callRpc already shows the server's success or error message
        if (result.error) return;

        await fetchPeriodData();
    }

    const currentPeriod = useMemo(() => {
        return periods.find((p) => p.id === activePeriodId);
    }, [periods, activePeriodId]);

    const isEncodingOpen = useMemo(() => {
        if (!currentPeriod?.grade_encoding_start_date || !currentPeriod?.grade_encoding_end_date) return true;
        // Local calendar date - the encoding window is stored as a plain DATE
        const todayStr = toIsoDateKey(new Date());
        return todayStr >= currentPeriod.grade_encoding_start_date && todayStr <= currentPeriod.grade_encoding_end_date;
    }, [currentPeriod]);

    if (periodLoad !== 'done' || periods.length === 0) {
        return (
            <div className="flex flex-1 flex-col gap-3 items-center justify-center p-8">
                <p className="text-slate-500 text-sm">
                    {periodLoad === 'loading'
                        ? 'Loading grading periods…'
                        : periodLoad === 'failed'
                            ? 'The grading periods could not be loaded.'
                            : 'No grading periods found for this section’s term.'}
                </p>
                {periodLoad === 'failed' && (
                    <CommonButton
                        size="small"
                        variant="outlined"
                        onClick={() => setPeriodReloadKey((key) => key + 1)}
                    >
                        Try again
                    </CommonButton>
                )}
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-4 h-full min-h-0">
            {/* Periods Bar + Thresholds Button */}
            <div className="flex flex-wrap gap-2 items-center justify-between pb-1 border-b border-slate-200 dark:border-zinc-800">
                <div className="flex items-center gap-2 overflow-x-auto py-1">
                    <CommonTabMenu
                        menuStyle="outline"
                        size="small"
                        tabs={periods.map((p) => ({
                            label: p.weight
                                ? `${p.name} (${p.weight}%)`
                                : p.name,
                            value: p.id
                        }))}
                        value={activePeriodId}
                        onChange={handleTabChange}
                    />
                </div>

                <div className="flex items-center gap-2">
                    {/* Mobile View Switcher (Components vs Grade Sheet) */}
                    <div className="flex md:hidden items-center bg-slate-100 dark:bg-zinc-800 p-0.5 rounded-lg border border-slate-200 dark:border-zinc-700">
                        <button
                            className={`px-2.5 py-1 text-xs font-bold rounded-md transition-all ${
                                mobileGradingView === 'sheet'
                                    ? 'bg-white dark:bg-zinc-900 text-blue-600 shadow-xs'
                                    : 'text-slate-600 dark:text-slate-400'
                            }`}
                            type="button"
                            onClick={() => setMobileGradingView('sheet')}
                        >
                            Grade Sheet ({gradeSheet.length})
                        </button>
                        <button
                            className={`px-2.5 py-1 text-xs font-bold rounded-md transition-all ${
                                mobileGradingView === 'components'
                                    ? 'bg-white dark:bg-zinc-900 text-blue-600 shadow-xs'
                                    : 'text-slate-600 dark:text-slate-400'
                            }`}
                            type="button"
                            onClick={() => setMobileGradingView('components')}
                        >
                            Components ({components.length})
                        </button>
                    </div>

                    {overridableRules.length > 0 && (
                        <CommonButton
                            size="small"
                            startIcon={(
                                <SlidersHorizontalIcon
                                    size={14}
                                    weight="bold"
                                />
                            )}
                            variant="outlined"
                            onClick={() => setIsThresholdOpen(true)}
                        >
                            Thresholds
                        </CommonButton>
                    )}
                </div>
            </div>

            {/* Step 3 Period Schedule & Encoding Window Banner */}
            {currentPeriod && (currentPeriod.major_exam_start_date || currentPeriod.grade_encoding_start_date) && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-800/60 border border-slate-200 dark:border-zinc-700/60 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex flex-wrap items-center gap-4">
                        {currentPeriod.major_exam_start_date && (
                            <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                                <span className="font-semibold text-slate-900 dark:text-slate-100">Major Examination Window:</span>
                                <span>{currentPeriod.major_exam_start_date} {currentPeriod.major_exam_end_date
                                    ? `to ${currentPeriod.major_exam_end_date}`
                                    : ''}</span>
                            </div>
                        )}
                        {currentPeriod.grade_encoding_start_date && (
                            <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                                <span className="font-semibold text-slate-900 dark:text-slate-100">Grade Encoding Range:</span>
                                <span>{currentPeriod.grade_encoding_start_date} {currentPeriod.grade_encoding_end_date
                                    ? `to ${currentPeriod.grade_encoding_end_date}`
                                    : ''}</span>
                            </div>
                        )}
                    </div>

                    {currentPeriod.grade_encoding_start_date && (
                        <div className="flex items-center gap-1.5">
                            {isEncodingOpen
                                ? (
                                    <span className="px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-semibold text-[11px] flex items-center gap-1">
                                        <CheckCircleIcon className="w-3.5 h-3.5" /> Encoding Open
                                    </span>
                                )
                                : (
                                    <span className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 font-semibold text-[11px] flex items-center gap-1">
                                        <WarningCircleIcon className="w-3.5 h-3.5" /> Outside Encoding Window
                                    </span>
                                )}
                        </div>
                    )}
                </div>
            )}

            {/* Split layout: Components & Grade Sheet */}
            <div className="flex flex-col md:flex-row gap-4 flex-1 min-h-0">
                {/* Grading Components Panel */}
                <div
                    className={`h-full min-h-0 ${mobileGradingView === 'sheet'
                        ? 'hidden md:flex'
                        : 'flex'}`}
                >
                    <GradingComponentPanel
                        components={components}
                        // A new period gets a fresh panel, so edit mode never carries over
                        key={activePeriodId}
                        locked={isLocked || !isEncodingOpen}
                        lockMessage={isLocked
                            ? 'Locked: grades for this period were submitted, so components can no longer be edited.'
                            : 'Locked: grade encoding for this period is closed, so components can no longer be edited.'}
                        periodName={periods.find((p) => p.id === activePeriodId)?.name}
                        periodWeight={periods.find((p) => p.id === activePeriodId)?.weight}
                        onBatchSave={handleBatchSave}
                        onCreate={handleCreate}
                        onDelete={handleDelete}
                        onReseed={handleReseed}
                        onUpdate={handleUpdate}
                    />
                </div>

                {/* Grade Sheet Panel */}
                <div
                    className={`flex-1 h-full min-h-0 ${mobileGradingView === 'components'
                        ? 'hidden md:flex'
                        : 'flex'}`}
                >
                    <GradeSheetPanel
                        calculationFailures={calculationFailures}
                        components={components}
                        courseCode={courseCode}
                        courseTitle={courseTitle}
                        emptyComponentNames={emptyComponentNames}
                        gradeSheet={gradeSheet}
                        gradingPeriodId={activePeriodId}
                        isCalculating={isCalculating}
                        isEncodingOpen={isEncodingOpen}
                        isFlagBusy={isFlagBusy}
                        isLoading={isSheetLoading}
                        isSubmittingGrades={isSubmittingGrades}
                        loadError={sheetError}
                        periodName={periods.find((p) => p.id === activePeriodId)?.name}
                        sectionCode={sectionCode}
                        specialGradeFlags={specialGradeFlags}
                        onApplyFlag={handleApplyFlag}
                        onCalculate={handleCalculate}
                        onDismissFailures={handleDismissFailures}
                        onDismissFlag={handleRequestDismissFlag}
                        onRetry={() => fetchPeriodData()}
                        onSubmitGrades={handleSubmitGrades}
                        onUpdateSpecialGrade={handleUpdateSpecialGrade}
                    />
                </div>
            </div>

            <SectionThresholdModal
                open={isThresholdOpen}
                rules={overridableRules}
                sectionId={sectionId}
                onClose={() => setIsThresholdOpen(false)}
                onSaved={fetchOverridableRules}
            />

            <SpecialGradeFlagModal
                flag={flagPendingDismissal}
                isBusy={isFlagBusy}
                open={Boolean(flagPendingDismissal)}
                onClose={() => setFlagPendingDismissal(null)}
                onConfirm={handleConfirmDismissFlag}
            />

        </div>
    );
}