export const FACULTY_KNOWLEDGE = `
# Faculty panel — pages and workflows

Sidebar: OVERVIEW (Dashboard, Calendar), INSTRUCTION (My Sections, Student Evaluations),
CAMPUS COMMUNICATION (Announcements & Events).

## Dashboard (/faculty)
Your term at a glance: your sections with enrollment, submissions waiting to be graded, upcoming
assessments, and students flagged at risk across the sections you teach.

## My Sections (/faculty/sections)
The sections the Dean assigned to you this term (you cannot create one). Open a section to see its
tabs:
- Lessons & Syllabus: modules and materials for students; publish them when ready.
- Assessments: create quizzes, exams and activities, add questions (or import them from CSV),
  attach a rubric, publish, and open Submissions to grade.
- Gradebook: the grading components and weights per grading period, and each student's grades.
  Submit the final grades to the Registrar from here. A component with no graded work yet (for
  example no quizzes given) is not counted: its weight is redistributed to the other components.
  An assessment that closed without a submission still counts as 0.
- Attendance: create a session for a class meeting and mark each student Present, Late, Excused or
  Absent; reopen a past session to correct it.
- Class Roster: the enrolled students with their standing; open a student for details.
- Discussions and Announcements: the section's board and section-only announcements.

## Building an assessment
Assessments → create (title, type, grading component, points, open, due and close dates, time limit,
attempts) → add questions → Publish. Students cannot see an unpublished assessment, and it disappears
from their dashboard once they have submitted it.

## Grading submissions
Assessments → Submissions. Multiple-choice answers are scored automatically; open a submission to
score essays and file answers and to leave feedback, or grade against the attached rubric.

## Student Evaluations (/faculty/evaluations)
The ratings students gave you in the faculty evaluation: average rating, number of submissions and
a breakdown per section. Students' answers are anonymous.

## Boundaries
- Section assignment, room and schedule changes belong to the Dean.
- Adding or dropping students belongs to the Registrar, and so does the official grade release.
- Grading periods and the grade scale come from the Administrator's academic year setup.
`;
