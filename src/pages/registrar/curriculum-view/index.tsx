import CurriculumMapManagement from '@pages/dean/curriculum-map-management';

/**
 * Registrar's read-only view of each program's subjects per year and term. The Dean owns the
 * curriculum; the registrar can only browse, print and export it.
 */
export default function RegistrarCurriculumView() {
    return (
        <div className="flex flex-col gap-4 h-full">
            <CurriculumMapManagement readOnly={true} />
        </div>
    );
}