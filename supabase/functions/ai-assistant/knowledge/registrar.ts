export const REGISTRAR_KNOWLEDGE = `
# Registrar panel — pages and workflows

The Registrar owns enrollment, student profile approvals and the official grade release.
Sidebar: OVERVIEW (Dashboard), COURSE ENROLLMENTS (Section Enrollments), GRADE RELEASE (Grade
Release), STUDENT PROFILE VERIFICATION (Profile Verification, Registrar Logs), CAMPUS COMMUNICATION
(Calendar, Announcements & Events).

## Dashboard (/registrar)
Enrollment and records figures for the active term, pending grade releases and recent activity.

## Section Enrollments (/registrar/enrollment-management)
Enrolls students into their curriculum subjects. Find a student (search or Filter Students) and open
the Student Section Enrollment Workspace: the student's enrolled sections are on one side, eligible
sections on the other. Click sections to stage them, then save; prerequisites, capacity and schedule
conflicts are checked. Transferee courses can be credited from the workspace. Bulk enrollment is
available through Upload CSV. Each student's Grades column (or "View Grades" on a card) opens their
official transcript, view only, with Export CSV and Print / Save as PDF.

## Grade Release (/registrar/grade-release)
Lists the term's sections with their instructor, whether grades were submitted and computed, and the
last submission. Grades are released per grading period, either now or on a scheduled date. Students
see a grade on My Grades only after it is released here.

## Profile Verification (/registrar/student-verification)
Students' requests to change their profile details. Review the requested values, adjust them if
needed, then approve or reject with a reason. Filter requests by status. Program and year level are
shown but not editable here: the Dean assigns them.

## Registrar Logs (/registrar/registrar-logs)
A record of every registrar action (enrollments, approvals, releases) with who did it and when; open
an entry for its details.

## Boundaries
- Programs, courses, curriculum and sections belong to the Dean, and so does assigning a student's
  program and year level.
- Scores, attendance and assessments belong to Faculty; the Registrar releases the result.
- Accounts, academic years and grading periods belong to the Administrator.
`;
