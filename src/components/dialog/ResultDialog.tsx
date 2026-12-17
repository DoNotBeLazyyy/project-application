import CommonPromptModal from '@components/modal/CommonPromptModal';
import { CheckIcon, InfoIcon, WarningCircleIcon } from '@phosphor-icons/react';
import { ResultDialogVariant, useResultDialogStore } from '@stores/result-dialog.store';

const VARIANT_STYLE: Record<ResultDialogVariant, { icon: typeof CheckIcon; className: string }> = {
    success: {
        icon: CheckIcon,
        className: 'bg-(--mui-tokens-color-state-successLight) text-(--mui-tokens-color-state-success)'
    },
    error: {
        icon: WarningCircleIcon,
        className: 'bg-(--mui-tokens-color-state-errorLight) text-(--mui-tokens-color-state-error)'
    },
    info: {
        icon: InfoIcon,
        className: 'bg-(--mui-tokens-color-state-infoLight) text-(--mui-tokens-color-state-info)'
    }
};

/**
 * Mounted once at the app root; shows whatever showResultDialog() last set.
 */
export default function ResultDialog() {
    const dialog = useResultDialogStore((state) => state.dialog);
    const closeResultDialog = useResultDialogStore((state) => state.closeResultDialog);

    if (!dialog) {
        return null;
    }

    const style = VARIANT_STYLE[dialog.variant];
    const hasAction = Boolean(dialog.actionLabel && dialog.onAction);

    function handleAction() {
        const action = dialog?.onAction;
        closeResultDialog();
        action?.();
    }

    return (
        <CommonPromptModal
            actionIconProps={{
                icon: style.icon,
                iconContainerClassName: style.className
            }}
            formButtonsProps={hasAction
                ? {
                    cancelProps: { children: 'OK', onClick: closeResultDialog },
                    confirmProps: { children: dialog.actionLabel, onClick: handleAction }
                }
                : {
                    confirmProps: { children: 'OK', onClick: closeResultDialog }
                }}
            hideCancel={!hasAction}
            mainContent={{ title: dialog.title }}
            open={true}
            subContent={{ title: dialog.message }}
            onClose={closeResultDialog}
        />
    );
}