import CommonButton from '@components/button/CommonButton';
import CommonCard from '@components/card/CommonCard';
import BulkImportModal from '@components/modal/BulkImportModal';
import CommonModal from '@components/modal/CommonModal';
import DiscardChangesPromptModal from '@components/modal/DiscardChangesPromptModal';
import DraftRecoveryPromptModal from '@components/modal/DraftRecoveryPromptModal';
import CommonSelect from '@components/select/CommonSelect';
import { useFormDraft } from '@hooks/use-form-draft';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import { useSchoolYearOptions } from '@pages/admin/school-year-management/use-school-year-options';
import { useTermTypeOptions } from '@pages/admin/term-management/type/use-term-type-options';
import DeanNoDepartmentBanner from '@pages/dean/components/DeanNoDepartmentBanner';
import { generateCurriculumCsv, getCurriculumCsvFilename } from '@pages/dean/curriculum-map-management/curriculum-csv';
import CurriculumMapForm from '@pages/dean/curriculum-map-management/CurriculumMapForm';
import CurriculumPrintSheet from '@pages/dean/curriculum-map-management/CurriculumPrintSheet';
import CurriculumTermTable from '@pages/dean/curriculum-map-management/CurriculumTermTable';
import ElectiveTracksModal from '@pages/dean/curriculum-map-management/ElectiveTracksModal';
import { useActiveTermOptions } from '@pages/dean/curriculum-map-management/use-active-term-options';
import { useCurriculumMapGrouped } from '@pages/dean/curriculum-map-management/use-curriculum-map-grouped';
import { useElectiveTracks } from '@pages/dean/curriculum-map-management/use-elective-tracks';
import { useProgramOptions } from '@pages/dean/program-management/use-program-options';
import {
    DotsThreeVerticalIcon, FileCsvIcon, ListBulletsIcon, PlusIcon, PrinterIcon, TrashIcon, UploadSimpleIcon
} from '@phosphor-icons/react';
import { getCourses, listCourses } from '@services/course/course.service';
import { createCurriculumMapEntry, deleteCurriculumMapEntry, getCurriculumMap, updateCurriculumMapEntry } from '@services/curriculum-map.service';
import { getProgramById } from '@services/program/program.service';
import { useToastStore } from '@stores/toast.store';
import { BulkImportResult, CsvTemplateColumn } from '@type/bulk-import.type';
import { CurriculumMapEntry, CurriculumMapFormValues } from '@type/curriculum-map.type';
import { exportCsvFile } from '@utils/file.util';
import { DEFAULT_FORM_OPTIONS, formErrors } from '@utils/form.util';
import {
    useCallback, useEffect, useMemo, useRef, useState
} from 'react';
import { FieldErrors, useForm } from 'react-hook-form';

const CREATE_FORM_ID = 'create-curriculum-map-form';
const UPDATE_FORM_ID = 'update-curriculum-map-form';

// Rows are staged into the program's curriculum (validated by handleBulkImportCurriculum) and
// saved through fn_bulk_create_curriculum_map. Courses may come from any department (e.g. General Education).
const CURRICULUM_MAP_CSV_COLUMNS: CsvTemplateColumn[] = [
    {
        key: 'course_code', label: 'Course Code', hint: 'Existing course code from the program department, e.g. COCS101', sample: 'COCS101', aliases: ['course', 'code']
    },
    {
        key: 'year_level', label: 'Year Level', hint: 'Whole number from 1 to 6, e.g. 1', sample: '1', aliases: ['year', 'level']
    },
    {
        key: 'term_type_code', label: 'Term Type Code', hint: 'Optional - 1ST_SEM, 2ND_SEM or SUMMER (or the term type name); defaults to the selected term', sample: '1ST_SEM', required: false, aliases: ['term_type', 'semester_type']
    },
    {
        key: 'lecture_units', label: 'Lecture Units', hint: 'Optional override, number of 0 or more; defaults to the course units', sample: '3', required: false, aliases: ['lec_units', 'lecture']
    },
    {
        key: 'laboratory_units', label: 'Laboratory Units', hint: 'Optional override, number of 0 or more; defaults to the course units', sample: '0', required: false, aliases: ['lab_units', 'lab']
    },
    {
        key: 'sequence', label: 'Sequence', hint: 'Optional whole number of 1 or more, defaults to 1', sample: '1', required: false, aliases: ['order', 'seq']
    },
    {
        key: 'is_elective', label: 'Is Elective', hint: 'Optional - true or false, defaults to false', sample: 'false', required: false, aliases: ['elective']
    }
];

interface CurriculumMapCsvRow {
    course_code: string;
    year_level: string;
    term_type_code?: string;
    lecture_units?: string;
    laboratory_units?: string;
    sequence?: string;
    is_elective?: string;
}

const defaultFormValues: CurriculumMapFormValues = {
    course_id: '',
    year_level: '',
    term_type_id: '',
    sequence: '1',
    is_elective: false,
    lecture_units: '',
    laboratory_units: '',
    units: '',
    type_units: {}
};

interface CurriculumMapManagementProps {
    programId?: string;
    departmentId?: string;
    schoolYearId?: string;
    readOnly?: boolean;
    hideProgramSelect?: boolean;
    initialEntries?: CurriculumMapEntry[];
    // isPristineLoad: the entries are exactly what was just loaded, with nothing staged or edited
    onChangeEntries?: (entries: CurriculumMapEntry[], pendingDeletedIds?: string[], isPristineLoad?: boolean) => void;
}

export default function CurriculumMapManagement({
    programId = '',
    departmentId = '',
    schoolYearId = '',
    readOnly = false,
    hideProgramSelect = false,
    initialEntries = [],
    onChangeEntries
}: CurriculumMapManagementProps = {}) {
    const showToast = useToastStore((state) => state.showToast);
    const [selectedProgramId, setSelectedProgramId] = useState(programId);
    const [selectedSchoolYearId, setSelectedSchoolYearId] = useState(schoolYearId);
    const [selectedTermTypeId, setSelectedTermTypeId] = useState('');
    const [entries, setEntries] = useState<CurriculumMapEntry[]>(initialEntries);
    const [isLoading, setIsLoading] = useState(false);
    const [isCreateOpen, setIsCreateOpen] = useState(false);
    const [isUpdateOpen, setIsUpdateOpen] = useState(false);
    const [isViewOpen, setIsViewOpen] = useState(false);
    const [isBulkImportOpen, setIsBulkImportOpen] = useState(false);
    const [isElectiveTracksOpen, setIsElectiveTracksOpen] = useState(false);
    const [isClearModalOpen, setIsClearModalOpen] = useState(false);
    const [isDeleteSingleModalOpen, setIsDeleteSingleModalOpen] = useState(false);
    const [deleteTargetEntry, setDeleteTargetEntry] = useState<CurriculumMapEntry | null>(null);
    const [pendingDeletedIds, setPendingDeletedIds] = useState<string[]>([]);
    // Read by fetchCurriculum, so a reload (e.g. a revision change) keeps staged deletes and edits
    const pendingDeletedIdsRef = useRef<string[]>([]);
    pendingDeletedIdsRef.current = pendingDeletedIds;
    const editedEntryIdsRef = useRef<Set<string>>(new Set());
    const [selectedEntry, setSelectedEntry] = useState<CurriculumMapEntry | null>(null);
    const [menuAnchorEl, setMenuAnchorEl] = useState<null | HTMLElement>(null);

    function handleOpenMenu(event: React.MouseEvent<HTMLElement>) {
        setMenuAnchorEl(event.currentTarget);
    }

    function handleCloseMenu() {
        setMenuAnchorEl(null);
    }

    function updateEntriesState(newEntries: CurriculumMapEntry[], nextPending?: string[]) {
        setEntries(newEntries);
        const pendingToPass = nextPending ?? pendingDeletedIds;
        onChangeEntriesRef.current?.(newEntries, pendingToPass);
    }

    function handleConfirmClear() {
        const realIds = entries.filter((e) => !e.id.startsWith('temp-'))
            .map((e) => e.id);
        const nextPending = Array.from(new Set([...pendingDeletedIds, ...realIds]));
        setPendingDeletedIds(nextPending);
        updateEntriesState([], nextPending);
        setIsClearModalOpen(false);
    }

    function handleOpenDeleteSingle(entryId: string) {
        const target = entries.find((e) => e.id === entryId);
        if (target) {
            setDeleteTargetEntry(target);
            setIsDeleteSingleModalOpen(true);
        }
    }

    async function handleConfirmDeleteSingle() {
        if (!deleteTargetEntry) return;
        const targetId = deleteTargetEntry.id;
        let nextPending = pendingDeletedIds;
        if (!targetId.startsWith('temp-')) {
            nextPending = Array.from(new Set([...pendingDeletedIds, targetId]));
            setPendingDeletedIds(nextPending);
            if (!onChangeEntries) {
                await deleteCurriculumMapEntry(targetId);
            }
        }
        const nextEntries = entries.filter((e) => e.id !== targetId);
        updateEntriesState(nextEntries, nextPending);
        setIsDeleteSingleModalOpen(false);
        setDeleteTargetEntry(null);
    }

    const { programOptions, programs } = useProgramOptions();
    const { activeSchoolYearId, schoolYearOptions } = useSchoolYearOptions();
    const targetSyForTerms = hideProgramSelect
        ? (schoolYearId || activeSchoolYearId || selectedSchoolYearId)
        : (selectedSchoolYearId || activeSchoolYearId);
    const { termOptions: activeTermOptions, allTermTypes } = useActiveTermOptions(targetSyForTerms);
    const { termTypeOptions } = useTermTypeOptions();

    useEffect(() => {
        if (selectedTermTypeId && activeTermOptions.length > 0) {
            const exists = activeTermOptions.some((opt) => String(opt.value) === String(selectedTermTypeId));
            if (!exists) {
                setSelectedTermTypeId('');
            }
        }
    }, [activeTermOptions, selectedTermTypeId]);

    const [programDeptId, setProgramDeptId] = useState<string>('');

    useEffect(() => {
        const currentProgId = selectedProgramId || programId;
        if (!currentProgId) {
            setProgramDeptId('');
            return;
        }
        const match = programs.find((p) => p.id === currentProgId) || programOptions.find((p) => p.value === currentProgId);
        if (match?.department_id) {
            setProgramDeptId(match.department_id);
        }
        else {
            getProgramById(currentProgId)
                .then((res) => {
                    if (res.data?.department_id) {
                        setProgramDeptId(res.data.department_id);
                    }
                });
        }
    }, [selectedProgramId, programId, programs, programOptions]);

    const effectiveDepartmentId = departmentId || programDeptId;

    const filteredEntries = useMemo(() => {
        if (!selectedTermTypeId) return entries;
        return entries.filter((entry) => entry.term_type_id === selectedTermTypeId);
    }, [entries, selectedTermTypeId]);

    const grouped = useCurriculumMapGrouped(filteredEntries);

    const onChangeEntriesRef = useRef(onChangeEntries);
    useEffect(() => {
        onChangeEntriesRef.current = onChangeEntries;
    }, [onChangeEntries]);

    useEffect(() => {
        if (programId) {
            setSelectedProgramId(programId);
        }
    }, [programId]);

    useEffect(() => {
        if (schoolYearId) {
            setSelectedSchoolYearId(schoolYearId);
        }
        else if (activeSchoolYearId && !selectedSchoolYearId) {
            setSelectedSchoolYearId(activeSchoolYearId);
        }
    }, [schoolYearId, activeSchoolYearId]);

    const createMethods = useForm<CurriculumMapFormValues>({
        ...DEFAULT_FORM_OPTIONS,
        defaultValues: defaultFormValues
    });

    const updateMethods = useForm<CurriculumMapFormValues>({
        ...DEFAULT_FORM_OPTIONS,
        defaultValues: defaultFormValues
    });

    const updateDefaultValues = useMemo<CurriculumMapFormValues>(() => {
        if (!selectedEntry) return defaultFormValues;
        return {
            course_id: selectedEntry.course_id,
            year_level: String(selectedEntry.year_level),
            term_type_id: selectedEntry.term_type_id,
            sequence: String(selectedEntry.sequence),
            is_elective: selectedEntry.is_elective,
            lecture_units: String(selectedEntry.lecture_units ?? 0),
            laboratory_units: String(selectedEntry.laboratory_units ?? 0),
            units: String(selectedEntry.units ?? selectedEntry.total_units ?? 0),
            type_units: selectedEntry.type_units ?? {}
        };
    }, [selectedEntry]);

    const createDraft = useFormDraft<CurriculumMapFormValues>({
        formId: CREATE_FORM_ID,
        control: createMethods.control,
        onRestore: (restoredValues) => {
            createMethods.reset({ ...defaultFormValues, ...restoredValues }, { keepDefaultValues: true });
        },
        enabled: isCreateOpen
    });

    const updateDraft = useFormDraft<CurriculumMapFormValues>({
        formId: selectedEntry?.id
            ? `${UPDATE_FORM_ID}-${selectedEntry.id}`
            : UPDATE_FORM_ID,
        control: updateMethods.control,
        onRestore: (restoredValues) => {
            updateMethods.reset({ ...updateDefaultValues, ...restoredValues }, { keepDefaultValues: true });
        },
        enabled: isUpdateOpen
    });

    const [isDiscardCreateOpen, setIsDiscardCreateOpen] = useState(false);
    const [isDiscardUpdateOpen, setIsDiscardUpdateOpen] = useState(false);

    useEffect(() => {
        if (initialEntries && initialEntries.length > 0 && entries.length === 0) {
            setEntries(initialEntries);
        }
    }, [initialEntries]);

    const fetchCurriculum = useCallback(async function() {
        if (!selectedProgramId) {
            return;
        }

        setIsLoading(true);
        const result = await getCurriculumMap(
            selectedProgramId,
            selectedSchoolYearId || undefined
        );

        if (result.data) {
            setEntries((prevEntries) => {
                const pendingDeleted = new Set(pendingDeletedIdsRef.current);
                const editedIds = editedEntryIdsRef.current;
                const prevById = new Map(prevEntries.map((e) => [e.id, e]));
                const stagedTempEntries = prevEntries.filter((e) => e.id?.startsWith('temp-'));
                // Entries staged for deletion stay hidden, and unsaved edits win over the loaded copy
                const merged = (result.data ?? [])
                    .filter((m) => !pendingDeleted.has(m.id))
                    .map((m) => (editedIds.has(m.id) && prevById.get(m.id)) || m);
                for (const edited of prevEntries) {
                    if (editedIds.has(edited.id) && !merged.some((m) => m.id === edited.id)) {
                        merged.push(edited);
                    }
                }
                for (const temp of stagedTempEntries) {
                    const exists = merged.some(
                        (m) => (m.course_id && m.course_id === temp.course_id)
                               || (m.course_code && temp.course_code && m.course_code === temp.course_code)
                    );
                    if (!exists) {
                        merged.push(temp);
                    }
                }
                const isPristineLoad = stagedTempEntries.length === 0 && editedIds.size === 0 && pendingDeleted.size === 0;
                onChangeEntriesRef.current?.(merged, undefined, isPristineLoad);
                return merged;
            });
        }

        setIsLoading(false);
    }, [selectedProgramId, selectedSchoolYearId]);

    useEffect(function() {
        if (selectedProgramId) {
            fetchCurriculum();
        }
    }, [fetchCurriculum, selectedProgramId]);

    function handleOpenCreate() {
        if (!selectedProgramId && !programId && !departmentId) {
            showToast('Please select a program first', 'error');
            return;
        }
        createMethods.reset(defaultFormValues);
        setIsCreateOpen(true);
    }

    function handleRequestCloseCreate() {
        if (createDraft.hasRealChanges) {
            setIsDiscardCreateOpen(true);
            return;
        }
        createDraft.clearDraft();
        setIsCreateOpen(false);
        createMethods.reset(defaultFormValues);
    }

    function handleConfirmDiscardCreate() {
        createDraft.clearDraft();
        setIsDiscardCreateOpen(false);
        setIsCreateOpen(false);
        createMethods.reset(defaultFormValues);
    }

    function handleOpenView(entry: CurriculumMapEntry) {
        setSelectedEntry(entry);
        updateMethods.reset({
            course_id: entry.course_id,
            year_level: String(entry.year_level),
            term_type_id: entry.term_type_id,
            sequence: String(entry.sequence),
            is_elective: entry.is_elective,
            lecture_units: String(entry.lecture_units ?? 0),
            laboratory_units: String(entry.laboratory_units ?? 0),
            units: String(entry.units ?? entry.total_units ?? 0),
            type_units: entry.type_units ?? {}
        });
        setIsViewOpen(true);
    }

    function handleCloseUpdate() {
        updateDraft.clearDraft();
        setIsDiscardUpdateOpen(false);
        setIsUpdateOpen(false);
        setSelectedEntry(null);
        updateMethods.reset(defaultFormValues);
    }

    function handleRequestCloseUpdate() {
        if (updateDraft.hasRealChanges) {
            setIsDiscardUpdateOpen(true);
            return;
        }
        handleCloseUpdate();
    }

    function handleCloseView() {
        setIsViewOpen(false);
        setSelectedEntry(null);
        updateMethods.reset(defaultFormValues);
    }

    async function handleCreateSubmit(values: CurriculumMapFormValues) {
        const [listRes, optRes] = await Promise.all([
            listCourses(1, 1000, '', [], effectiveDepartmentId
                ? {
                    department_ids: [effectiveDepartmentId], course_type_ids: [], is_active: 'All'
                }
                : null),
            getCourses(undefined, effectiveDepartmentId || undefined)
        ]);
        const courses = listRes.data?.content ?? [];
        let course: {
            id: string;
            code: string;
            title?: string;
            base_code?: string;
            course_type_id?: string;
            course_type_code?: string;
            course_type_label?: string;
            lecture_units?: number;
            laboratory_units?: number;
            total_units?: number;
        } | undefined = courses.find((c) => c.id === values.course_id);
        if (!course && optRes.data) {
            const opt = optRes.data.find((c) => c.id === values.course_id);
            if (opt) {
                course = {
                    id: opt.id,
                    code: opt.code,
                    title: opt.label,
                    base_code: opt.base_code,
                    course_type_id: opt.course_type_id,
                    course_type_code: opt.course_type_code,
                    course_type_label: opt.course_type_label,
                    lecture_units: opt.lecture_units ?? 0,
                    laboratory_units: opt.laboratory_units ?? 0,
                    total_units: opt.total_units ?? 0
                };
            }
        }
        if (!course) {
            const allCoursesRes = await getCourses();
            const opt = allCoursesRes.data?.find((c) => c.id === values.course_id);
            if (opt) {
                course = {
                    id: opt.id,
                    code: opt.code,
                    title: opt.label,
                    base_code: opt.base_code,
                    course_type_id: opt.course_type_id,
                    course_type_code: opt.course_type_code,
                    course_type_label: opt.course_type_label,
                    lecture_units: opt.lecture_units ?? 0,
                    laboratory_units: opt.laboratory_units ?? 0,
                    total_units: opt.total_units ?? 0
                };
            }
        }
        const termTypeObj = activeTermOptions.find((t) => t.value === values.term_type_id) || allTermTypes.find((t) => t.value === values.term_type_id) || termTypeOptions.find((t) => t.value === values.term_type_id);

        const lecUnits = values.lecture_units !== undefined && values.lecture_units !== ''
            ? Number(values.lecture_units)
            : (course?.lecture_units ?? 0);
        const labUnits = values.laboratory_units !== undefined && values.laboratory_units !== ''
            ? Number(values.laboratory_units)
            : (course?.laboratory_units ?? 0);
        const customUnits = values.units !== undefined && values.units !== ''
            ? Number(values.units)
            : (course?.total_units ?? (lecUnits + labUnits));

        const isCustomType = course?.course_type_code
            && !['LECTURE', 'LEC', 'LABORATORY', 'LAB'].includes(course.course_type_code.toUpperCase()
                .trim());

        const totalCalculated = isCustomType
            ? customUnits
            : (lecUnits + labUnits);

        const typeUnits: Record<string, number> = {
            ...(values.type_units || {})
        };
        if (lecUnits > 0) typeUnits['LEC'] = lecUnits;
        if (labUnits > 0) typeUnits['LAB'] = labUnits;
        if (isCustomType && course?.course_type_code && customUnits > 0) {
            typeUnits[course.course_type_code.toUpperCase()
                .trim()] = customUnits;
        }

        const existingIndex = entries.findIndex(
            (e) => (e.course_id && e.course_id === values.course_id)
                || (e.course_code && course?.code && e.course_code.trim()
                    .toLowerCase() === course.code.trim()
                    .toLowerCase())
        );

        if (existingIndex >= 0) {
            const nextEntries = [...entries];
            nextEntries[existingIndex] = {
                ...nextEntries[existingIndex],
                year_level: Number(values.year_level),
                term_type_id: values.term_type_id,
                term_type_label: termTypeObj?.label ?? nextEntries[existingIndex].term_type_label,
                term_type_code: (termTypeObj as { code?: string })?.code ?? termTypeObj?.label ?? nextEntries[existingIndex].term_type_code,
                lecture_units: lecUnits,
                laboratory_units: labUnits,
                // Lecture/lab courses save lec + lab, so a changed unit count sticks after reload
                units: totalCalculated,
                type_units: typeUnits,
                total_units: totalCalculated,
                sequence: Number(values.sequence),
                is_elective: values.is_elective
            };
            if (onChangeEntries && !nextEntries[existingIndex].id.startsWith('temp-')) {
                editedEntryIdsRef.current.add(nextEntries[existingIndex].id);
            }
            updateEntriesState(nextEntries);
            if (!onChangeEntries && selectedProgramId && nextEntries[existingIndex].id && !nextEntries[existingIndex].id.startsWith('temp-')) {
                await updateCurriculumMapEntry(
                    nextEntries[existingIndex].id,
                    {
                        ...values,
                        lecture_units: String(lecUnits),
                        laboratory_units: String(labUnits),
                        units: String(totalCalculated),
                        type_units: typeUnits
                    },
                    selectedSchoolYearId
                );
            }
        }
        else {
            const newEntry: CurriculumMapEntry = {
                id: `temp-${Date.now()}-${Math.random()}`,
                course_id: values.course_id,
                course_code: course?.code ?? '',
                course_title: course?.title ?? '',
                base_code: course?.base_code || course?.code || '',
                course_type_id: course?.course_type_id,
                course_type_code: course?.course_type_code || '',
                course_type_label: course?.course_type_label || '',
                lecture_units: lecUnits,
                laboratory_units: labUnits,
                // Lecture/lab courses save lec + lab, so a changed unit count sticks after reload
                units: totalCalculated,
                type_units: typeUnits,
                total_units: totalCalculated,
                year_level: Number(values.year_level),
                term_type_id: values.term_type_id,
                term_type_label: termTypeObj?.label ?? '',
                term_type_code: (termTypeObj as { code?: string })?.code ?? termTypeObj?.label ?? '',
                term_type_sequence: 1,
                school_year_id: selectedSchoolYearId || null,
                sequence: Number(values.sequence),
                is_elective: values.is_elective,
                prerequisites: []
            };
            updateEntriesState([...entries, newEntry]);

            if (!onChangeEntries && selectedProgramId) {
                await createCurriculumMapEntry(
                    selectedProgramId,
                    {
                        ...values,
                        lecture_units: String(lecUnits),
                        laboratory_units: String(labUnits),
                        units: String(totalCalculated),
                        type_units: typeUnits
                    },
                    selectedSchoolYearId
                );
                fetchCurriculum();
            }
        }

        createDraft.clearDraft();
        setIsDiscardCreateOpen(false);
        setIsCreateOpen(false);
        createMethods.reset(defaultFormValues);
    }

    function handleCreateFormError(errors: FieldErrors<CurriculumMapFormValues>) {
        formErrors(errors, createMethods);
    }

    async function handleUpdateSubmit(values: CurriculumMapFormValues) {
        if (!selectedEntry || readOnly) return;

        const [listRes, optRes] = await Promise.all([
            listCourses(1, 1000, '', [], effectiveDepartmentId
                ? {
                    department_ids: [effectiveDepartmentId], course_type_ids: [], is_active: 'All'
                }
                : null),
            getCourses(undefined, effectiveDepartmentId || undefined)
        ]);
        const courses = listRes.data?.content ?? [];
        let course: {
            id: string;
            code: string;
            title?: string;
            base_code?: string;
            course_type_id?: string;
            course_type_code?: string;
            course_type_label?: string;
            lecture_units?: number;
            laboratory_units?: number;
            total_units?: number;
        } | undefined = courses.find((c) => c.id === values.course_id);
        if (!course && optRes.data) {
            const opt = optRes.data.find((c) => c.id === values.course_id);
            if (opt) {
                course = {
                    id: opt.id,
                    code: opt.code,
                    title: opt.label,
                    base_code: opt.base_code,
                    course_type_id: opt.course_type_id,
                    course_type_code: opt.course_type_code,
                    course_type_label: opt.course_type_label,
                    lecture_units: opt.lecture_units ?? 0,
                    laboratory_units: opt.laboratory_units ?? 0,
                    total_units: opt.total_units ?? 0
                };
            }
        }
        if (!course) {
            const allCoursesRes = await getCourses();
            const opt = allCoursesRes.data?.find((c) => c.id === values.course_id);
            if (opt) {
                course = {
                    id: opt.id,
                    code: opt.code,
                    title: opt.label,
                    base_code: opt.base_code,
                    course_type_id: opt.course_type_id,
                    course_type_code: opt.course_type_code,
                    course_type_label: opt.course_type_label,
                    lecture_units: opt.lecture_units ?? 0,
                    laboratory_units: opt.laboratory_units ?? 0,
                    total_units: opt.total_units ?? 0
                };
            }
        }
        const termTypeObj = activeTermOptions.find((t) => t.value === values.term_type_id) || allTermTypes.find((t) => t.value === values.term_type_id) || termTypeOptions.find((t) => t.value === values.term_type_id);

        const lecUnits = values.lecture_units !== undefined && values.lecture_units !== ''
            ? Number(values.lecture_units)
            : (course?.lecture_units ?? selectedEntry.lecture_units ?? 0);
        const labUnits = values.laboratory_units !== undefined && values.laboratory_units !== ''
            ? Number(values.laboratory_units)
            : (course?.laboratory_units ?? selectedEntry.laboratory_units ?? 0);
        const customUnits = values.units !== undefined && values.units !== ''
            ? Number(values.units)
            : (selectedEntry.units ?? course?.total_units ?? (lecUnits + labUnits));

        const isCustomType = (course?.course_type_code || selectedEntry.course_type_code)
            && !['LECTURE', 'LEC', 'LABORATORY', 'LAB'].includes(String(course?.course_type_code || selectedEntry.course_type_code)
                .toUpperCase()
                .trim());

        const totalCalculated = isCustomType
            ? customUnits
            : (lecUnits + labUnits);

        const typeUnits: Record<string, number> = {
            ...(selectedEntry.type_units || {}),
            ...(values.type_units || {})
        };
        if (lecUnits > 0) typeUnits['LEC'] = lecUnits;
        else delete typeUnits['LEC'];
        if (labUnits > 0) typeUnits['LAB'] = labUnits;
        else delete typeUnits['LAB'];
        const currentTypeCode = (course?.course_type_code || selectedEntry.course_type_code)?.toUpperCase()
            .trim();
        if (isCustomType && currentTypeCode && customUnits > 0) {
            typeUnits[currentTypeCode] = customUnits;
        }

        const updatedEntries = entries.map((entry) => {
            if (entry.id !== selectedEntry.id) return entry;
            return {
                ...entry,
                course_id: values.course_id,
                course_code: course?.code ?? entry.course_code,
                course_title: course?.title ?? entry.course_title,
                lecture_units: lecUnits,
                laboratory_units: labUnits,
                // Lecture/lab courses save lec + lab, so a changed unit count sticks after reload
                units: totalCalculated,
                type_units: typeUnits,
                total_units: totalCalculated,
                year_level: Number(values.year_level),
                term_type_id: values.term_type_id,
                term_type_label: termTypeObj?.label ?? entry.term_type_label,
                term_type_code: (termTypeObj as { code?: string })?.code ?? termTypeObj?.label ?? entry.term_type_code,
                sequence: Number(values.sequence),
                is_elective: values.is_elective
            };
        });

        if (onChangeEntries && selectedEntry.id && !selectedEntry.id.startsWith('temp-')) {
            editedEntryIdsRef.current.add(selectedEntry.id);
        }
        updateEntriesState(updatedEntries);

        if (!onChangeEntries && selectedEntry.id && !selectedEntry.id.startsWith('temp-')) {
            await updateCurriculumMapEntry(
                selectedEntry.id,
                {
                    ...values,
                    lecture_units: String(lecUnits),
                    laboratory_units: String(labUnits),
                    units: String(totalCalculated),
                    type_units: typeUnits
                },
                selectedSchoolYearId
            );
        }

        handleCloseUpdate();
    }

    function handleUpdateFormError(errors: FieldErrors<CurriculumMapFormValues>) {
        formErrors(errors, updateMethods);
    }

    function handleDelete(entryId: string) {
        handleOpenDeleteSingle(entryId);
    }

    async function handleBulkImportCurriculum(
        rows: CurriculumMapCsvRow[]
    ): Promise<BulkImportResult> {
        const [listRes, optionsRes, allCoursesRes] = await Promise.all([
            listCourses(1, 1000, '', [], effectiveDepartmentId
                ? {
                    department_ids: [effectiveDepartmentId], course_type_ids: [], is_active: 'All'
                }
                : null),
            getCourses(undefined, effectiveDepartmentId || undefined),
            getCourses()
        ]);

        const coursesMap = new Map<string, { id: string; code: string; title: string; lecture_units?: number; laboratory_units?: number; total_units?: number }>();

        if (listRes.data?.content) {
            for (const item of listRes.data.content) {
                if (item.code) {
                    coursesMap.set(item.code.trim()
                        .toLowerCase(), {
                        id: item.id,
                        code: item.code,
                        title: item.title,
                        lecture_units: item.lecture_units ?? 0,
                        laboratory_units: item.laboratory_units ?? 0,
                        total_units: item.total_units ?? 0
                    });
                }
            }
        }

        if (optionsRes.data) {
            for (const opt of optionsRes.data) {
                if (opt.code && !coursesMap.has(opt.code.trim()
                    .toLowerCase())) {
                    coursesMap.set(opt.code.trim()
                        .toLowerCase(), {
                        id: opt.id,
                        code: opt.code,
                        title: opt.label,
                        lecture_units: 0,
                        laboratory_units: 0,
                        total_units: 0
                    });
                }
            }
        }

        const courses = Array.from(coursesMap.values());
        const errors: string[] = [];
        const workingEntries = [...entries];

        for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            const rowNum = i + 1;

            if (!row.course_code) {
                errors.push(`Row ${rowNum}: Course Code is required.`);
                continue;
            }
            if (!row.year_level) {
                errors.push(`Row ${rowNum}: Year Level is required.`);
                continue;
            }

            // Mirror the curriculum_maps constraints so a bad row is rejected here instead of
            // failing the whole program save later (year_level CHECK 1-6, smallint sequence).
            const yearLevel = Number(row.year_level);
            if (!Number.isInteger(yearLevel) || yearLevel < 1 || yearLevel > 6) {
                errors.push(`Row ${rowNum}: Year Level must be a whole number from 1 to 6.`);
                continue;
            }

            const sequenceText = (row.sequence ?? '').trim();
            const sequence = sequenceText === ''
                ? 1
                : Number(sequenceText);
            if (!Number.isInteger(sequence) || sequence < 1 || sequence > 32767) {
                errors.push(`Row ${rowNum}: Sequence must be a whole number of 1 or more.`);
                continue;
            }

            const unitTexts = [row.lecture_units, row.laboratory_units].map((value) => (value ?? '').trim());
            if (unitTexts.some((value) => value !== '' && (isNaN(Number(value)) || Number(value) < 0))) {
                errors.push(`Row ${rowNum}: Lecture and laboratory units must be numbers of 0 or more.`);
                continue;
            }

            const electiveText = (row.is_elective ?? '').trim()
                .toLowerCase();
            if (electiveText !== '' && !['true', 'false', 'yes', 'no', '1', '0'].includes(electiveText)) {
                errors.push(`Row ${rowNum}: Is Elective must be true or false.`);
                continue;
            }
            const isElective = ['true', 'yes', '1'].includes(electiveText);

            const targetCode = row.course_code.trim()
                .toLowerCase();
            const normalizedTarget = targetCode.replace(/[\s\-_]+/g, '');

            function matchesCode(c: { code: string }) {
                const cCode = c.code.trim()
                    .toLowerCase();
                const normalizedCCode = cCode.replace(/[\s\-_]+/g, '');
                return cCode === targetCode || normalizedCCode === normalizedTarget;
            }
            // Other departments' courses (e.g. General Education) are allowed in a curriculum
            const course = courses.find(matchesCode) ?? allCoursesRes.data?.find(matchesCode);

            if (!course) {
                errors.push(`Row ${rowNum}: Course '${row.course_code}' not found.`);
                continue;
            }

            let termTypeId = selectedTermTypeId;
            let termTypeObj = activeTermOptions.find((t) => t.value === selectedTermTypeId)
                || allTermTypes.find((t) => t.value === selectedTermTypeId)
                || termTypeOptions.find((t) => t.value === selectedTermTypeId);

            if (row.term_type_code) {
                const targetCode = row.term_type_code.trim()
                    .toLowerCase();
                const matchedTermType = activeTermOptions.find(
                    (t) =>
                        t.label.trim()
                            .toLowerCase() === targetCode
                        || t.code?.trim()
                            .toLowerCase() === targetCode
                        || String(t.value)
                            .trim()
                            .toLowerCase() === targetCode
                ) || allTermTypes.find(
                    (t) =>
                        t.label.trim()
                            .toLowerCase() === targetCode
                        || t.code?.trim()
                            .toLowerCase() === targetCode
                        || String(t.value)
                            .trim()
                            .toLowerCase() === targetCode
                ) || termTypeOptions.find(
                    (t) =>
                        t.label.trim()
                            .toLowerCase() === targetCode
                        || (t as { code?: string }).code?.trim()
                            .toLowerCase() === targetCode
                        || String(t.value)
                            .trim()
                            .toLowerCase() === targetCode
                );
                if (!matchedTermType) {
                    errors.push(`Row ${rowNum}: Term Type '${row.term_type_code}' not found. Use 1ST_SEM, 2ND_SEM or SUMMER (or the term type name).`);
                    continue;
                }
                termTypeId = String(matchedTermType.value);
                termTypeObj = matchedTermType;
            }

            if (!termTypeId && activeTermOptions.length > 0) {
                termTypeId = String(activeTermOptions[0].value);
                termTypeObj = activeTermOptions[0];
            }
            else if (!termTypeId && termTypeOptions.length > 0) {
                termTypeId = String(termTypeOptions[0].value);
                termTypeObj = termTypeOptions[0];
            }

            if (!termTypeId) {
                errors.push(`Row ${rowNum}: Term Type is required.`);
                continue;
            }

            const lecUnits = row.lecture_units !== undefined && row.lecture_units !== ''
                ? Number(row.lecture_units)
                : (course.lecture_units ?? 0);
            const labUnits = row.laboratory_units !== undefined && row.laboratory_units !== ''
                ? Number(row.laboratory_units)
                : (course.laboratory_units ?? 0);

            const existingIdx = workingEntries.findIndex(
                (e) => (e.course_id && e.course_id === course.id)
                    || (e.course_code && e.course_code.trim()
                        .toLowerCase() === course.code.trim()
                        .toLowerCase())
            );

            if (existingIdx >= 0) {
                workingEntries[existingIdx] = {
                    ...workingEntries[existingIdx],
                    year_level: yearLevel,
                    term_type_id: termTypeId,
                    term_type_label: termTypeObj?.label ?? workingEntries[existingIdx].term_type_label,
                    term_type_code: (termTypeObj as { code?: string })?.code ?? termTypeObj?.label ?? workingEntries[existingIdx].term_type_code,
                    lecture_units: lecUnits,
                    laboratory_units: labUnits,
                    total_units: lecUnits + labUnits,
                    sequence,
                    is_elective: isElective
                };
            }
            else {
                const newEntry: CurriculumMapEntry = {
                    id: `temp-${Date.now()}-${Math.random()}-${i}`,
                    course_id: course.id,
                    course_code: course.code,
                    course_title: 'title' in course
                        ? course.title
                        : course.label.replace(/^.*? — /, ''),
                    lecture_units: lecUnits,
                    laboratory_units: labUnits,
                    total_units: lecUnits + labUnits,
                    year_level: yearLevel,
                    term_type_id: termTypeId,
                    term_type_label: termTypeObj?.label ?? '',
                    term_type_code: (termTypeObj as { code?: string })?.code ?? termTypeObj?.label ?? '',
                    term_type_sequence: 1,
                    school_year_id: selectedSchoolYearId || null,
                    sequence,
                    is_elective: isElective,
                    prerequisites: []
                };
                workingEntries.push(newEntry);
            }
        }

        updateEntriesState(workingEntries);

        return {
            provisioned_count: rows.length - errors.length,
            errors
        };
    }

    const selectedProgram = programOptions.find((option) => option.value === selectedProgramId);
    const { electiveTracks, fetchElectiveTracks } = useElectiveTracks(selectedProgramId);
    const selectedSchoolYear = schoolYearOptions.find((option) => option.value === selectedSchoolYearId);

    function renderCurriculumTable(term: {
        termTypeId: string;
        termTypeLabel: string;
        entries: CurriculumMapEntry[];
        totalUnits: number;
    }) {
        return (
            <CurriculumTermTable
                entries={term.entries}
                key={term.termTypeId}
                readOnly={readOnly}
                termTypeLabel={term.termTypeLabel}
                totalUnits={term.totalUnits}
                onDelete={handleDelete}
                onView={handleOpenView}
            />
        );
    }

    const shouldHideProgramSelect = hideProgramSelect || Boolean(programId);

    function handleExportCsv() {
        if (entries.length === 0) {
            showToast('There is no curriculum to export yet.', 'info');
            return;
        }
        const csvContent = generateCurriculumCsv(grouped, selectedProgram?.label, selectedSchoolYear?.label);
        exportCsvFile(getCurriculumCsvFilename(selectedProgram?.code, selectedSchoolYear?.label), csvContent);
    }

    return (
        <CommonCard className="h-full">
            <div className="flex flex-col gap-4 h-full min-h-0 overflow-hidden">
                <DeanNoDepartmentBanner />

                <div className="flex-none flex items-center justify-between gap-3 pb-3 border-b border-(--mui-palette-divider)">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                        {!shouldHideProgramSelect && (
                            <CommonSelect
                                fullWidth={false}
                                options={[{ label: 'Select Program', value: '' }, ...programOptions]}
                                size="large"
                                sx={{ minWidth: 200, maxWidth: 280 }}
                                value={selectedProgramId}
                                onChange={(e) => setSelectedProgramId(String(e.target.value))}
                            />
                        )}
                        <CommonSelect
                            fullWidth={false}
                            options={[{ label: 'All Terms', value: '' }, ...activeTermOptions]}
                            size="large"
                            sx={{ minWidth: 140, maxWidth: 180 }}
                            value={selectedTermTypeId}
                            onChange={(e) => setSelectedTermTypeId(String(e.target.value))}
                        />
                        <CommonSelect
                            fullWidth={false}
                            options={[{ label: 'All Revisions (Baseline)', value: '' }, ...schoolYearOptions]}
                            size="large"
                            sx={{ minWidth: 180, maxWidth: 240 }}
                            value={selectedSchoolYearId}
                            onChange={(e) => setSelectedSchoolYearId(String(e.target.value))}
                        />
                    </div>
                    <div className="flex-none flex items-center">
                        <IconButton
                            aria-label="Curriculum menu options"
                            size="small"
                            onClick={handleOpenMenu}
                        >
                            <DotsThreeVerticalIcon
                                size={22}
                                weight="bold"
                            />
                        </IconButton>
                        <Menu
                            anchorEl={menuAnchorEl}
                            anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                            open={Boolean(menuAnchorEl)}
                            slotProps={{
                                paper: { sx: { minWidth: 180 } }
                            }}
                            transformOrigin={{ vertical: 'top', horizontal: 'right' }}
                            onClose={handleCloseMenu}
                        >
                            {!readOnly && (
                                <MenuItem
                                    onClick={() => {
                                        handleCloseMenu(); handleOpenCreate();
                                    }}
                                >
                                    <ListItemIcon>
                                        <PlusIcon size={18} />
                                    </ListItemIcon>
                                    <ListItemText>Add Entry</ListItemText>
                                </MenuItem>
                            )}
                            {!readOnly && (
                                <MenuItem
                                    onClick={() => {
                                        handleCloseMenu(); setIsBulkImportOpen(true);
                                    }}
                                >
                                    <ListItemIcon>
                                        <UploadSimpleIcon size={18} />
                                    </ListItemIcon>
                                    <ListItemText>Upload CSV</ListItemText>
                                </MenuItem>
                            )}
                            {!readOnly && selectedProgramId && (
                                <MenuItem
                                    onClick={() => {
                                        handleCloseMenu(); setIsElectiveTracksOpen(true);
                                    }}
                                >
                                    <ListItemIcon>
                                        <ListBulletsIcon size={18} />
                                    </ListItemIcon>
                                    <ListItemText>Elective Tracks</ListItemText>
                                </MenuItem>
                            )}
                            <MenuItem
                                onClick={() => {
                                    handleCloseMenu(); window.print();
                                }}
                            >
                                <ListItemIcon>
                                    <PrinterIcon size={18} />
                                </ListItemIcon>
                                <ListItemText>Print Curriculum</ListItemText>
                            </MenuItem>
                            <MenuItem
                                disabled={entries.length === 0}
                                onClick={() => {
                                    handleCloseMenu(); handleExportCsv();
                                }}
                            >
                                <ListItemIcon>
                                    <FileCsvIcon size={18} />
                                </ListItemIcon>
                                <ListItemText>Export CSV</ListItemText>
                            </MenuItem>
                            {!readOnly && entries.length > 0 && [
                                <Divider key="clear-divider" />,
                                <MenuItem
                                    key="clear-action"
                                    sx={{ color: 'error.main' }}
                                    onClick={() => {
                                        handleCloseMenu(); setIsClearModalOpen(true);
                                    }}
                                >
                                    <ListItemIcon sx={{ color: 'error.main' }}>
                                        <TrashIcon size={18} />
                                    </ListItemIcon>
                                    <ListItemText>Clear Curriculum</ListItemText>
                                </MenuItem>
                            ]}
                        </Menu>
                    </div>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto">
                    {!selectedProgramId && !shouldHideProgramSelect
                        ? (
                            <div className="border border-(--mui-palette-divider) flex h-full min-h-[250px] flex-col gap-2 items-center justify-center rounded-lg">
                                <span className="font-medium text-(--mui-palette-text-primary) text-sm">
                                No program selected
                                </span>
                                <span className="text-(--mui-palette-text-secondary) text-xs">
                                Select a program above to view its curriculum map
                                </span>
                            </div>
                        )
                        : isLoading
                            ? (
                                <div className="flex h-full min-h-[250px] items-center justify-center">
                                    <span className="text-(--mui-palette-text-secondary) text-sm">
                                    Loading curriculum...
                                    </span>
                                </div>
                            )
                            : entries.length === 0
                                ? (
                                    <div className="border border-(--mui-palette-divider) flex h-full min-h-[250px] flex-col gap-2 items-center justify-center rounded-lg">
                                        <span className="font-medium text-(--mui-palette-text-primary) text-sm">
                                        No curriculum entries found
                                        </span>
                                        <span className="text-(--mui-palette-text-secondary) text-xs">
                                        Add courses to build the curriculum map
                                        </span>
                                    </div>
                                )
                                : (
                                    <div className="flex flex-col gap-6 pb-8">
                                        <div className="print-area print-only">
                                            <CurriculumPrintSheet
                                                electiveTracks={electiveTracks}
                                                grouped={grouped}
                                                programLabel={selectedProgram?.label}
                                                schoolYearLabel={selectedSchoolYear?.label}
                                            />
                                        </div>

                                        {grouped.map(function({ key, label, terms }) {
                                            return (
                                                <div
                                                    className="flex flex-col gap-3 no-print"
                                                    key={key}
                                                >
                                                    <h2 className="font-bold text-(--mui-palette-text-primary) text-center text-sm tracking-widest uppercase">
                                                        {label}
                                                    </h2>
                                                    <div className="flex flex-col gap-4 w-full">
                                                        {terms.map((term) => renderCurriculumTable(term))}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )
                    }
                </div>
            </div>

            <CommonModal
                cardProps={{
                    cardHeaderProps: {
                        subheader: 'Add a new course to the curriculum map.',
                        title: 'Add Curriculum Entry'
                    }
                }}
                fullWidth
                maxWidth="md"
                open={isCreateOpen}
                onClose={handleRequestCloseCreate}
            >
                <div className="flex flex-col gap-4">
                    <CurriculumMapForm
                        availableTermOptions={activeTermOptions}
                        control={createMethods.control}
                        departmentId={effectiveDepartmentId}
                        existingEntries={entries}
                        id={CREATE_FORM_ID}
                        selectedSchoolYearId={targetSyForTerms || selectedSchoolYearId}
                        setValue={createMethods.setValue}
                        onSubmit={createMethods.handleSubmit(
                            handleCreateSubmit,
                            handleCreateFormError
                        )}
                    />
                    <div className="flex gap-2 justify-end">
                        <CommonButton
                            color="inherit"
                            disabled={createMethods.formState.isSubmitting}
                            size="small"
                            variant="outlined"
                            onClick={handleRequestCloseCreate}
                        >
                            Cancel
                        </CommonButton>
                        <CommonButton
                            disabled={createMethods.formState.isSubmitting}
                            form={CREATE_FORM_ID}
                            loading={createMethods.formState.isSubmitting}
                            size="small"
                            type="submit"
                            variant="contained"
                        >
                            Add Entry
                        </CommonButton>
                    </div>
                </div>
            </CommonModal>

            <CommonModal
                cardProps={{
                    cardHeaderProps: {
                        subheader: 'Update this curriculum map entry.',
                        title: 'Edit Curriculum Entry'
                    }
                }}
                fullWidth
                maxWidth="md"
                open={isUpdateOpen}
                onClose={handleRequestCloseUpdate}
            >
                <div className="flex flex-col gap-4">
                    <CurriculumMapForm
                        availableTermOptions={activeTermOptions}
                        control={updateMethods.control}
                        currentEntryId={selectedEntry?.id}
                        departmentId={effectiveDepartmentId}
                        existingEntries={entries}
                        id={UPDATE_FORM_ID}
                        selectedSchoolYearId={targetSyForTerms || selectedSchoolYearId}
                        setValue={updateMethods.setValue}
                        onSubmit={updateMethods.handleSubmit(
                            handleUpdateSubmit,
                            handleUpdateFormError
                        )}
                    />
                    <div className="flex gap-2 justify-end">
                        <CommonButton
                            color="inherit"
                            disabled={updateMethods.formState.isSubmitting}
                            size="small"
                            variant="outlined"
                            onClick={handleRequestCloseUpdate}
                        >
                            Cancel
                        </CommonButton>
                        <CommonButton
                            disabled={!updateDraft.hasRealChanges || updateMethods.formState.isSubmitting}
                            form={UPDATE_FORM_ID}
                            loading={updateMethods.formState.isSubmitting}
                            size="small"
                            type="submit"
                            variant="contained"
                        >
                            Save
                        </CommonButton>
                    </div>
                </div>
            </CommonModal>

            <DiscardChangesPromptModal
                open={isDiscardCreateOpen}
                onContinueEditing={() => setIsDiscardCreateOpen(false)}
                onDiscard={handleConfirmDiscardCreate}
            />

            <DiscardChangesPromptModal
                open={isDiscardUpdateOpen}
                onContinueEditing={() => setIsDiscardUpdateOpen(false)}
                onDiscard={handleCloseUpdate}
            />

            <DraftRecoveryPromptModal
                open={createDraft.isPromptOpen}
                onContinue={createDraft.handleContinue}
                onDiscard={createDraft.handleDiscard}
            />
            <DraftRecoveryPromptModal
                open={updateDraft.isPromptOpen}
                onContinue={updateDraft.handleContinue}
                onDiscard={updateDraft.handleDiscard}
            />
            <CommonModal
                cardProps={{
                    cardHeaderProps: {
                        subheader: 'Viewing curriculum map entry details.',
                        title: 'View Curriculum Entry'
                    }
                }}
                fullWidth
                maxWidth="md"
                open={isViewOpen}
                onClose={handleCloseView}
            >
                <div className="flex flex-col gap-4">
                    <CurriculumMapForm
                        availableTermOptions={activeTermOptions}
                        control={updateMethods.control}
                        currentEntryId={selectedEntry?.id}
                        departmentId={effectiveDepartmentId}
                        disabled
                        existingEntries={entries}
                        selectedSchoolYearId={targetSyForTerms || selectedSchoolYearId}
                    />
                    <div className="flex gap-2 justify-end">
                        <CommonButton
                            color="inherit"
                            size="small"
                            variant="outlined"
                            onClick={handleCloseView}
                        >
                            Close
                        </CommonButton>
                        {/* A read-only curriculum (View Program) has nowhere to save an edit */}
                        {!readOnly && (
                            <CommonButton
                                size="small"
                                variant="contained"
                                onClick={function() {
                                    setIsViewOpen(false);
                                    setIsUpdateOpen(true);
                                }}
                            >
                                Edit
                            </CommonButton>
                        )}
                    </div>
                </div>
            </CommonModal>

            <BulkImportModal<CurriculumMapCsvRow>
                open={isBulkImportOpen}
                templateColumns={CURRICULUM_MAP_CSV_COLUMNS}
                templateDownloadFilename="curriculum_map_template.csv"
                title="Bulk Import Curriculum Map"
                onBulkImport={handleBulkImportCurriculum}
                onClose={() => setIsBulkImportOpen(false)}
                onMapRow={(row) => row as unknown as CurriculumMapCsvRow}
            />

            <CommonModal
                cardProps={{
                    cardHeaderProps: {
                        subheader: 'This action will remove the selected course entry from the curriculum map.',
                        title: 'Delete Curriculum Entry'
                    }
                }}
                maxWidth="xs"
                open={isDeleteSingleModalOpen}
                onClose={() => {
                    setIsDeleteSingleModalOpen(false);
                    setDeleteTargetEntry(null);
                }}
            >
                <div className="flex flex-col gap-4">
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                            Are you sure you want to delete <span className="font-semibold text-slate-900 dark:text-white">{deleteTargetEntry?.course_code} — {deleteTargetEntry?.course_title}</span> from this curriculum map?
                    </p>
                    <div className="flex justify-end gap-2">
                        <CommonButton
                            color="inherit"
                            size="small"
                            variant="outlined"
                            onClick={() => {
                                setIsDeleteSingleModalOpen(false);
                                setDeleteTargetEntry(null);
                            }}
                        >
                                Cancel
                        </CommonButton>
                        <CommonButton
                            color="error"
                            size="small"
                            startIcon={<TrashIcon className="w-4 h-4" />}
                            variant="contained"
                            onClick={handleConfirmDeleteSingle}
                        >
                                Delete Entry
                        </CommonButton>
                    </div>
                </div>
            </CommonModal>

            <CommonModal
                cardProps={{
                    cardHeaderProps: {
                        subheader: 'This action will remove all courses from the curriculum map.',
                        title: 'Clear Curriculum Map'
                    }
                }}
                maxWidth="xs"
                open={isClearModalOpen}
                onClose={() => setIsClearModalOpen(false)}
            >
                <div className="flex flex-col gap-4">
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                            Are you sure you want to clear/reset all curriculum entries? This will delete all course mappings from this curriculum map.
                    </p>
                    <div className="flex justify-end gap-2">
                        <CommonButton
                            color="inherit"
                            size="small"
                            variant="outlined"
                            onClick={() => setIsClearModalOpen(false)}
                        >
                                Cancel
                        </CommonButton>
                        <CommonButton
                            color="error"
                            size="small"
                            startIcon={<TrashIcon className="w-4 h-4" />}
                            variant="contained"
                            onClick={handleConfirmClear}
                        >
                                Clear All Entries
                        </CommonButton>
                    </div>
                </div>
            </CommonModal>

            <ElectiveTracksModal
                open={isElectiveTracksOpen}
                programId={selectedProgramId}
                tracks={electiveTracks}
                onClose={() => setIsElectiveTracksOpen(false)}
                onSaved={fetchElectiveTracks}
            />
        </CommonCard>
    );
}