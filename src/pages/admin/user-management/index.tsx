import CommonButton from '@components/button/CommonButton';
import BulkImportModal from '@components/modal/BulkImportModal';
import CommonTableCard from '@components/table-card/CommonTableCard';
import { SEARCH_HINTS } from '@constants/search-hint.constant';
import { useHasRealChanges } from '@hooks/use-has-real-changes';
import { CREATE_FORM_ID, USER_FILTER_FORM_ID, USER_SORT_COLUMNS } from '@pages/admin/user-management/constants/admin-user.constant';
import CreateUserForm from '@pages/admin/user-management/forms/CreateUserForm';
import FilterUserForm from '@pages/admin/user-management/forms/FilterUserForm';
import UserForm from '@pages/admin/user-management/forms/UserForm';
import { useUserTableConfig } from '@pages/admin/user-management/hooks/use-user-table-config';
import UserGridCard from '@pages/admin/user-management/UserGridCard';
import { ArrowCounterClockwiseIcon, ProhibitIcon } from '@phosphor-icons/react';
import {
    bulkProvisionUsers,
    deactivateUsers,
    getUserById,
    inviteSingleUser,
    listUsers,
    reactivateUsers,
    resendInvite,
    resetUserPassword,
    updateUser
} from '@services/user.service';
import { useAppStore } from '@stores/app.store';
import { showResultDialog } from '@stores/result-dialog.store';
import { useToastStore } from '@stores/toast.store';
import { UserRole } from '@type/app.type';
import { CsvTemplateColumn } from '@type/bulk-import.type';
import { SortStringDto } from '@type/http.type';
import {
    AddUserFormValues, InviteUserParams, UpdateUserFormValues, UserFilterValues, UserListRow
} from '@type/user.type';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useSearchParams } from 'react-router-dom';

const UPDATE_FORM_ID = 'update-user-form';
const EMPTY_UPDATE_VALUES: UpdateUserFormValues = {
    email: '',
    first_name: '',
    last_name: '',
    role_codes: [],
    department_id: ''
};
const BULK_IMPORT_TEMPLATE_COLUMNS: CsvTemplateColumn[] = [
    {
        key: 'first_name',
        label: 'First Name',
        hint: 'e.g. Juan',
        sample: 'Juan',
        required: true,
        aliases: ['firstname', 'first', 'given_name', 'given name', 'fname']
    },
    {
        key: 'last_name',
        label: 'Last Name',
        hint: 'e.g. Dela Cruz',
        sample: 'Dela Cruz',
        required: true,
        aliases: ['lastname', 'last', 'surname', 'family_name', 'family name', 'lname']
    },
    {
        key: 'email',
        label: 'Email',
        hint: 'e.g. juan.delacruz@aulms.edu (must not belong to an existing account; an invitation is emailed)',
        sample: 'juan.delacruz@aulms.edu',
        required: true,
        aliases: ['email_address', 'email address', 'user_email', 'user email', 'e-mail', 'mail']
    },
    {
        key: 'role_code',
        label: 'Role',
        hint: 'One of: Admin, Faculty, Student, Registrar, Dean',
        sample: 'Faculty',
        required: true,
        aliases: ['role', 'roles', 'role_code', 'role code', 'user_role', 'user role', 'role_name', 'role name', 'user_type', 'user type']
    }
];

function showReactivateResult(errorMessage: string | null, count: number) {
    if (errorMessage) {
        showResultDialog({
            variant: 'error',
            title: 'Could not reactivate',
            message: errorMessage
        });
        return;
    }
    showResultDialog({
        variant: 'success',
        title: count === 1
            ? 'Account reactivated'
            : `${count} accounts reactivated`,
        message: 'They can sign in again with their existing password and records.'
    });
}

export default function UserManagement() {
    const [searchParams] = useSearchParams();
    const roleParam = searchParams.get('role') || searchParams.get('role_code');
    const statusParam = searchParams.get('status');

    const initialRole: UserRole | 'All' = (roleParam === 'Student' || roleParam === 'Faculty' || roleParam === 'Admin' || roleParam === 'Registrar' || roleParam === 'Dean')
        ? (roleParam as UserRole)
        : 'All';

    const initialStatus = statusParam === 'Active' || statusParam === 'Invited' || statusParam === 'Inactive' || statusParam === 'All'
        ? statusParam
        : 'Active_Invited';

    const [activeFilters, setActiveFilters] = useState<UserFilterValues | null>({
        city: '',
        province: '',
        role_code: initialRole,
        status: initialStatus
    });

    const [isBulkImportOpen, setIsBulkImportOpen] = useState(false);
    const [isCreateOpen, setIsCreateOpen] = useState(false);
    const [isCreating, setIsCreating] = useState(false);
    const [isFilterOpen, setIsFilterOpen] = useState(false);
    const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
    const [isViewOpen, setIsViewOpen] = useState(false);
    const [isUpdateOpen, setIsUpdateOpen] = useState(false);
    const [isUpdating, setIsUpdating] = useState(false);
    const [isBulkReactivating, setIsBulkReactivating] = useState(false);
    const [busyUserIds, setBusyUserIds] = useState<Set<string>>(new Set());
    const busyUserIdsRef = useRef<Set<string>>(new Set());
    const currentUserId = useAppStore((state) => state.session?.user?.id || state.userProfile?.id || null);

    const createMethods = useForm<AddUserFormValues>({
        defaultValues: {
            email: '',
            first_name: '',
            last_name: '',
            role_code: 'Student' as UserRole,
            department_id: ''
        }
    });

    const filterMethods = useForm<UserFilterValues>({
        defaultValues: {
            city: '',
            province: '',
            role_code: initialRole,
            status: initialStatus
        }
    });

    useEffect(function() {
        if (roleParam || statusParam) {
            const roleCode = (roleParam === 'Student' || roleParam === 'Faculty' || roleParam === 'Admin' || roleParam === 'Registrar' || roleParam === 'Dean')
                ? (roleParam as UserRole)
                : 'All';

            const statusVal = statusParam === 'Active' || statusParam === 'Invited' || statusParam === 'Inactive' || statusParam === 'All'
                ? statusParam
                : 'Active_Invited';

            const newFilters: UserFilterValues = {
                city: '',
                province: '',
                role_code: roleCode,
                status: statusVal
            };

            setActiveFilters(newFilters);
            filterMethods.reset(newFilters);
        }
    }, [roleParam, statusParam, filterMethods]);

    const updateMethods = useForm<UpdateUserFormValues>({
        defaultValues: EMPTY_UPDATE_VALUES
    });
    // Only the newest load may fill the form; an older one finishing late is ignored
    const loadRequestRef = useRef(0);

    const isUpdateRealDirty = useHasRealChanges(updateMethods.control);

    /**
     * Loads a user into the form. Returns true only when the load succeeded and is
     * still the newest one, so a modal opens only on that user's data.
     */
    async function loadUserIntoForm(userId: string): Promise<boolean> {
        loadRequestRef.current += 1;
        const requestId = loadRequestRef.current;
        const result = await getUserById(userId);

        if (requestId !== loadRequestRef.current || !result.data) {
            return false;
        }

        updateMethods.reset({
            email: result.data.email,
            first_name: result.data.first_name,
            last_name: result.data.last_name,
            role_codes: result.data.role_codes ?? [],
            department_id: result.data.department_id ?? ''
        });
        return true;
    }

    function clearSelectedUser() {
        loadRequestRef.current += 1;
        setSelectedUserId(null);
        updateMethods.reset(EMPTY_UPDATE_VALUES);
    }

    function handleCloseView() {
        setIsViewOpen(false);
        clearSelectedUser();
    }

    async function handleOpenView(id: string) {
        setSelectedUserId(id);
        if (await loadUserIntoForm(id)) {
            setIsViewOpen(true);
        }
    }

    async function handleOpenUpdate(id: string) {
        setSelectedUserId(id);
        if (await loadUserIntoForm(id)) {
            setIsUpdateOpen(true);
        }
    }

    async function handleSwitchToEdit(id: string) {
        setIsViewOpen(false);
        if (await loadUserIntoForm(id)) {
            setIsUpdateOpen(true);
        }
        else {
            clearSelectedUser();
        }
    }

    function handleCloseUpdate() {
        setIsUpdateOpen(false);
        clearSelectedUser();
    }

    /**
     * Runs one action for a user and ignores repeat clicks until it finishes.
     */
    const runUserAction = useCallback(async function(id: string, action: () => Promise<void>) {
        if (busyUserIdsRef.current.has(id)) {
            return;
        }
        busyUserIdsRef.current = new Set(busyUserIdsRef.current)
            .add(id);
        setBusyUserIds(busyUserIdsRef.current);
        try {
            await action();
        }
        finally {
            const next = new Set(busyUserIdsRef.current);
            next.delete(id);
            busyUserIdsRef.current = next;
            setBusyUserIds(next);
        }
    }, []);

    const isUserBusy = useCallback(function(id: string) {
        return busyUserIds.has(id);
    }, [busyUserIds]);

    const handleReactivateSingle = useCallback(function(id: string) {
        return runUserAction(id, async function() {
            const result = await reactivateUsers([id], { silent: true });
            showReactivateResult(result.error?.message ?? null, 1);
            if (!result.error) {
                setActiveFilters((prev) => ({ ...prev } as UserFilterValues));
            }
        });
    }, [runUserAction]);

    // The server message is toasted by the service call, so no extra toast here
    const handleResendInviteRow = useCallback(function(row: UserListRow) {
        return runUserAction(row.id, async function() {
            await resendInvite(row.email);
        });
    }, [runUserAction]);

    const handleResetPasswordRow = useCallback(function(row: UserListRow) {
        return runUserAction(row.id, async function() {
            await resetUserPassword(row.email);
        });
    }, [runUserAction]);

    /**
     * Deactivates users, but never the admin who is signed in.
     */
    async function handleDeactivate(ids: string[]) {
        if (currentUserId && ids.includes(currentUserId)) {
            const message = 'You cannot deactivate your own account.';
            useToastStore.getState()
                .showToast(message, 'error');
            return {
                data: null,
                error: {
                    code: null, message, status: null
                }
            };
        }
        const result = await deactivateUsers(ids, { silent: true });
        if (result.error) {
            showResultDialog({
                variant: 'error',
                title: 'Could not deactivate',
                message: result.error.message
            });
        }
        else {
            showResultDialog({
                variant: 'success',
                title: ids.length === 1
                    ? 'Account deactivated'
                    : `${ids.length} accounts deactivated`,
                message: 'They can no longer sign in. Their records are kept, and you can reactivate them anytime from the Inactive filter.'
            });
        }
        return result;
    }

    async function handleBulkReactivate(ids: string[], clearSelection: VoidFunction) {
        if (isBulkReactivating) {
            return;
        }
        setIsBulkReactivating(true);
        try {
            const result = await reactivateUsers(ids, { silent: true });
            showReactivateResult(result.error?.message ?? null, ids.length);
            if (!result.error) {
                clearSelection();
                setActiveFilters((prev) => ({ ...prev } as UserFilterValues));
            }
        }
        finally {
            setIsBulkReactivating(false);
        }
    }

    const { columnDefs } = useUserTableConfig();

    async function fetchUsers(
        page: number,
        size: number,
        search: string,
        sort: SortStringDto[]
    ) {
        return listUsers(page, size, search, sort, activeFilters);
    }

    async function handleReactivateFromInvite(userId: string) {
        const result = await reactivateUsers([userId], { silent: true });
        showReactivateResult(result.error?.message ?? null, 1);
        if (!result.error) {
            createMethods.reset();
            setIsCreateOpen(false);
            setActiveFilters((prev) => ({ ...prev } as UserFilterValues));
        }
    }

    async function handleCreateSubmit(values: AddUserFormValues) {
        setIsCreating(true);
        try {
            const result = await inviteSingleUser(values, { silent: true });

            if (!result.error) {
                createMethods.reset();

                setIsCreateOpen(false);
                setActiveFilters((prev) => ({ ...prev } as UserFilterValues));
                showResultDialog({
                    variant: 'success',
                    title: 'Account created',
                    message: `An invitation email was sent to ${values.email.trim()}. They set their password from the link in that email.`
                });
            }
            else if (result.error.code === 'EMAIL_DEACTIVATED' && typeof result.error.details?.user_id === 'string') {
                const deactivatedUserId = result.error.details.user_id;
                showResultDialog({
                    variant: 'info',
                    title: 'This email belongs to a deactivated account',
                    message: `${result.error.message} Reactivating keeps the person's existing records.`,
                    actionLabel: 'Reactivate account',
                    onAction: function() {
                        handleReactivateFromInvite(deactivatedUserId);
                    }
                });
            }
            else {
                showResultDialog({
                    variant: 'error',
                    title: result.error.code === 'EMAIL_REGISTERED'
                        ? 'Email already registered'
                        : 'Account not created',
                    message: result.error.message
                });
            }
        }
        finally {
            setIsCreating(false);
        }
    }

    function handleFilterSubmit(values: UserFilterValues) {
        setActiveFilters(values);
        setIsFilterOpen(false);
    }

    function handleFilterReset() {
        const resetFilters: UserFilterValues = {
            city: '',
            province: '',
            role_code: 'All',
            status: 'Active_Invited'
        };
        filterMethods.reset(resetFilters);
        setActiveFilters(resetFilters);
    }

    async function handleUpdateSubmit(values: UpdateUserFormValues) {
        if (!selectedUserId) {
            return;
        }

        setIsUpdating(true);
        try {
            const result = await updateUser(selectedUserId, {
                email: values.email.trim(),
                first_name: values.first_name.trim(),
                last_name: values.last_name.trim(),
                role_codes: values.role_codes,
                department_id: values.department_id || null
            });

            if (!result.error) {
                handleCloseUpdate();
                setActiveFilters((prev) => ({ ...prev } as UserFilterValues));
            }
        }
        finally {
            setIsUpdating(false);
        }
    }

    return (
        <div className="h-full">
            <CommonTableCard<UserListRow>
                cardHeaderProps={{
                    subheader: 'Provision and manage all system users.',
                    title: 'User Management'
                }}
                controls={{
                    tableInputProps: {
                        searchHints: SEARCH_HINTS.users
                    },
                    tableButtonsProps: {
                        uploadCsvButtonProps: {
                            onClick: function() {
                                setIsBulkImportOpen(true);
                            }
                        }
                    }
                }}
                createModalProps={{
                    cardProps: {
                        cardHeaderProps: {
                            subheader: 'Fill in the details to invite a new user to the system.',
                            title: 'Add New User'
                        }
                    },
                    confirmText: 'Save',
                    formButtonsProps: {
                        cancelProps: {
                            disabled: isCreating
                        }
                    },
                    formId: CREATE_FORM_ID,
                    formContent: (
                        <CreateUserForm
                            control={createMethods.control}
                            disabled={isCreating}
                            id={CREATE_FORM_ID}
                            onSubmit={createMethods.handleSubmit(handleCreateSubmit)}
                        />
                    ),
                    isLoading: isCreating,
                    open: isCreateOpen,
                    onClose: function() {
                        if (isCreating) {
                            return;
                        }
                        createMethods.reset();
                        setIsCreateOpen(false);
                    }
                }}
                deleteModalProps={{
                    title: (count) => count > 1
                        ? `Deactivate ${count} users?`
                        : 'Deactivate this user?',
                    subTitle: 'This user will lose access to the system, but historical data will be preserved.',
                    confirmText: 'Yes, Deactivate',
                    actionIcon: ProhibitIcon
                }}
                dependencies={[activeFilters]}
                filterModalProps={{
                    cardProps: {
                        cardHeaderProps: {
                            subheader: 'Narrow down the user list by roles or status.',
                            title: 'User Filters'
                        }
                    },
                    confirmText: 'Apply Filters',
                    formId: USER_FILTER_FORM_ID,
                    formContent: (
                        <FilterUserForm
                            control={filterMethods.control}
                            id={USER_FILTER_FORM_ID}
                            onSubmit={filterMethods.handleSubmit(handleFilterSubmit)}
                        />
                    ),
                    open: isFilterOpen,
                    onClose: function() {
                        // Closing without applying drops the unapplied values
                        if (activeFilters) {
                            filterMethods.reset(activeFilters);
                        }
                        setIsFilterOpen(false);
                    },
                    onReset: handleFilterReset
                }}
                hasActiveFilters={Boolean(activeFilters && (activeFilters.city || activeFilters.province || activeFilters.role_code !== 'All' || activeFilters.status !== 'Active_Invited'))}
                renderGridCard={function(item, isSelected, onToggleSelect, onRequestDeleteRow) {
                    return (
                        <UserGridCard
                            isBusy={isUserBusy(item.id)}
                            isSelected={isSelected}
                            isSelf={item.id === currentUserId}
                            row={item}
                            onEdit={handleOpenUpdate}
                            onReactivate={handleReactivateSingle}
                            onRequestDelete={onRequestDeleteRow}
                            onResendInvite={handleResendInviteRow}
                            onResetPassword={handleResetPasswordRow}
                            onToggleSelect={onToggleSelect}
                            onView={handleOpenView}
                        />
                    );
                }}
                selectionBarProps={{
                    entityName: 'User',
                    deleteActionLabel: 'Deactivate Selected',
                    deleteActionIcon: (
                        <ProhibitIcon
                            size={16}
                            weight="bold"
                        />
                    ),
                    extraActions: (selectedIds, clearSelection) => (
                        <CommonButton
                            color="success"
                            disabled={isBulkReactivating}
                            size="small"
                            startIcon={(
                                <ArrowCounterClockwiseIcon
                                    size={16}
                                    weight="bold"
                                />
                            )}
                            title={`Reactivate Selected (${selectedIds.length})`}
                            variant="outlined"
                            onClick={() => handleBulkReactivate(selectedIds, clearSelection)}
                        >
                            <span className="hidden sm:inline">Reactivate Selected </span>({selectedIds.length})
                        </CommonButton>
                    )
                }}
                sortColumns={USER_SORT_COLUMNS}
                tableProps={{
                    hasCheckbox: true,
                    leadingColumnDefs: columnDefs
                }}
                uniqueIdKey="id"
                updateModalProps={{
                    cardProps: {
                        cardHeaderProps: {
                            subheader: 'Update the details of this user.',
                            title: 'Edit User'
                        }
                    },
                    confirmText: 'Save',
                    formButtonsProps: {
                        cancelProps: {
                            disabled: isUpdating
                        }
                    },
                    formId: UPDATE_FORM_ID,
                    formContent: (
                        <UserForm
                            control={updateMethods.control}
                            disabled={isUpdating}
                            id={UPDATE_FORM_ID}
                            onSubmit={updateMethods.handleSubmit(handleUpdateSubmit)}
                        />
                    ),
                    isDirty: isUpdateRealDirty,
                    isLoading: isUpdating,
                    onConfirmClose: function() {
                        if (isUpdating) {
                            return false;
                        }
                        return !isUpdateRealDirty;
                    },
                    open: isUpdateOpen,
                    onClose: function() {
                        if (isUpdating) {
                            return;
                        }
                        handleCloseUpdate();
                    }
                }}
                viewModalProps={{
                    cardProps: {
                        cardHeaderProps: {
                            subheader: 'Viewing user details.',
                            title: 'View User'
                        }
                    },
                    confirmText: 'Edit',
                    formContent: (
                        <UserForm
                            control={updateMethods.control}
                            disabled
                        />
                    ),
                    formButtonsProps: {
                        confirmProps: {
                            onClick: function() {
                                if (selectedUserId) {
                                    handleSwitchToEdit(selectedUserId);
                                }
                            }
                        }
                    },
                    open: isViewOpen,
                    onClose: handleCloseView
                }}
                onCreate={function() {
                    setIsCreateOpen(true);
                }}
                onDelete={handleDeactivate}
                onDeleteRow={function(id) {
                    return handleDeactivate([id]);
                }}
                onFetch={fetchUsers}
                onFilter={() => setIsFilterOpen(true)}
                onRowClick={handleOpenView}
            />
            <BulkImportModal<InviteUserParams>
                open={isBulkImportOpen}
                templateColumns={BULK_IMPORT_TEMPLATE_COLUMNS}
                templateDownloadFilename="users_template.csv"
                title="Bulk Import Users"
                onBulkImport={bulkProvisionUsers}
                onClose={function() {
                    setIsBulkImportOpen(false);
                }}
                onMapRow={function(row) {
                    const rawRole = (row.role_code || '').trim();
                    const normalizedRole = rawRole.charAt(0)
                        .toUpperCase() + rawRole.slice(1)
                        .toLowerCase();
                    const validRole = (['Admin', 'Faculty', 'Student', 'Registrar', 'Dean'].includes(normalizedRole)
                        ? normalizedRole
                        : rawRole) as UserRole;
                    return {
                        email: (row.email || '').trim(),
                        first_name: (row.first_name || '').trim(),
                        last_name: (row.last_name || '').trim(),
                        role_code: validRole
                    };
                }}
                onSuccess={function() {
                    setActiveFilters((prev) => ({ ...prev } as UserFilterValues));
                }}
            />
        </div>
    );
}