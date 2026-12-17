import ModalCloseIcon from '@components/icons/ModalCloseIcon';
import CommonModal from '@components/modal/CommonModal';
import TranscriptView from '@pages/shared/records/TranscriptView';

interface StudentGradesModalProps {
    open: boolean;
    onClose: VoidFunction;
    studentId: string | null;
    studentName?: string;
}

/**
 * Read-only view of one student's released grades for the Registrar, with CSV export and
 * Print / Save as PDF. The Registrar sees the official transcript.
 */
export default function StudentGradesModal({
    open,
    onClose,
    studentId,
    studentName
}: StudentGradesModalProps) {
    return (
        <CommonModal
            cardProps={{
                cardHeaderProps: {
                    action: <ModalCloseIcon onClick={onClose} />,
                    subheader: 'View only. Grades are released through Grade Release.',
                    title: studentName
                        ? `Grades · ${studentName}`
                        : 'Student Grades'
                }
            }}
            maxWidth="lg"
            open={open}
            onClose={onClose}
        >
            {/* Long transcripts scroll inside the dialog, so its header and export buttons stay reachable */}
            <div className="max-h-[75vh] overflow-y-auto p-4 pt-0">
                {studentId && (
                    <TranscriptView
                        key={studentId}
                        studentId={studentId}
                    />
                )}
            </div>
        </CommonModal>
    );
}