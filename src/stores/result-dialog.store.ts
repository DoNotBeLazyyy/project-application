import { create } from 'zustand';

export type ResultDialogVariant = 'success' | 'error' | 'info';

export interface ResultDialogContent {
    variant: ResultDialogVariant;
    title: string;
    message: string;
    // Optional second button, e.g. "Reactivate account"; the dialog closes before it runs
    actionLabel?: string;
    onAction?: VoidFunction;
}

interface ResultDialogStore {
    dialog: ResultDialogContent | null;
    showResultDialog: (content: ResultDialogContent) => void;
    closeResultDialog: VoidFunction;
}

/**
 * A centered pop-up with an OK button for outcomes the user must notice (account created,
 * email already registered, password changed). Everyday saves keep using toasts.
 */
export const useResultDialogStore = create<ResultDialogStore>(function(set) {
    return {
        dialog: null,
        showResultDialog: function(content) {
            set({ dialog: content });
        },
        closeResultDialog: function() {
            set({ dialog: null });
        }
    };
});

export function showResultDialog(content: ResultDialogContent): void {
    useResultDialogStore.getState()
        .showResultDialog(content);
}