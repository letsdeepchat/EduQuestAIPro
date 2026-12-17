/**
 * Study Plan courses: add, edit, delete and switch between the exams a
 * student prepares for. The active course is the exam set up last; the
 * Study Plan (revision, weak spots, mistakes) shows only that course's work.
 * Deleting a course archives its mistakes (out of revision and weak spots,
 * back again if the course is added later) and turns its timetable slots
 * off. Test history is never touched.
 */
import { hashId, loadCourses, loadMistakes, loadSlots, saveCourse, saveMistakes, saveSlot, type Course } from './store';

export type { Course };

const norm = (s?: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
export const sameExam = (a?: string, b?: string) => !!norm(a) && norm(a) === norm(b);
export const courseId = (examType: string) => `course-${hashId(norm(examType))}`;

export interface CourseInput {
  examType: string;
  className?: string;
  language?: string;
  subject?: string;
  state?: string;
}

/** Live courses, the most recently used first. */
export const listCourses = (): Course[] =>
  Object.values(loadCourses()).filter(c => !c.deleted).sort((a, b) => b.usedAt - a.usedAt);

export const findCourse = (examType?: string): Course | undefined =>
  examType ? listCourses().find(c => sameExam(c.examType, examType)) : undefined;

/** Puts a course's archived mistakes back into revision and weak spots. */
function setArchived(examType: string, archived: boolean, now: number): number {
  const changed = Object.values(loadMistakes())
    .filter(m => !m.deleted && sameExam(m.examType, examType) && !!m.archived !== archived)
    .map(m => ({ ...m, archived: archived || undefined, updatedAt: now }));
  saveMistakes(changed);
  return changed.length;
}

/**
 * Adds the course (or updates it) and marks it the one in use. Called when an
 * exam is set up, added in the Study Plan, or switched to.
 */
export function activateCourse(input: CourseInput, now = Date.now()): Course {
  const examType = input.examType.replace(/\s+/g, ' ').trim();
  const id = courseId(examType);
  const prev = loadCourses()[id];
  const live = prev && !prev.deleted ? prev : undefined;
  const course: Course = {
    id,
    examType,
    className: input.className ?? live?.className ?? '',
    language: input.language || live?.language || 'English',
    subject: input.subject ?? live?.subject,
    state: input.state ?? live?.state,
    createdAt: live?.createdAt ?? now,
    updatedAt: now,
    usedAt: now,
  };
  const same = live && live.className === course.className && live.language === course.language
    && live.subject === course.subject && live.state === course.state && live.examType === course.examType;
  // Only the "last used" time changed: no sync write needed for that alone.
  if (!same || now - (live?.usedAt || 0) > 60000) saveCourse(same ? { ...live!, usedAt: now } : course, { fromSync: !!same });
  if (!live) setArchived(examType, false, now);
  return loadCourses()[id];
}

/**
 * Edits a course. A new exam name moves its mistakes and timetable slots to
 * the new name (they belong to the same course).
 */
export function editCourse(id: string, input: CourseInput, now = Date.now()): Course {
  const old = loadCourses()[id];
  if (!old || old.deleted) return activateCourse(input, now);
  const examType = input.examType.replace(/\s+/g, ' ').trim();
  if (!sameExam(examType, old.examType)) {
    const moved = Object.values(loadMistakes()).filter(m => !m.deleted && sameExam(m.examType, old.examType))
      .map(m => ({ ...m, examType, updatedAt: now }));
    saveMistakes(moved);
    Object.values(loadSlots()).filter(s => !s.deleted && sameExam(s.examType, old.examType))
      .forEach(s => saveSlot({ ...s, examType, updatedAt: now }));
    saveCourse({ ...old, deleted: true, updatedAt: now });
  }
  const next = activateCourse({ ...input, examType }, now);
  saveCourse({ ...next, createdAt: old.createdAt, usedAt: old.usedAt, updatedAt: now });
  return loadCourses()[next.id];
}

export interface DeleteResult { archivedMistakes: number; slotsOff: number }

/** Deletes a course: its mistakes are archived and its timetable slots turned off. */
export function deleteCourse(id: string, now = Date.now()): DeleteResult {
  const c = loadCourses()[id];
  if (!c || c.deleted) return { archivedMistakes: 0, slotsOff: 0 };
  saveCourse({ ...c, deleted: true, updatedAt: now });
  const archivedMistakes = setArchived(c.examType, true, now);
  const slots = Object.values(loadSlots()).filter(s => !s.deleted && s.enabled && sameExam(s.examType, c.examType));
  slots.forEach(s => saveSlot({ ...s, enabled: false, updatedAt: now }));
  return { archivedMistakes, slotsOff: slots.length };
}

/** How much study data belongs to a course (for the delete confirmation). */
export function courseStats(examType: string): { mistakes: number; slots: number } {
  return {
    mistakes: Object.values(loadMistakes()).filter(m => !m.deleted && !m.archived && m.status === 'learning' && sameExam(m.examType, examType)).length,
    slots: Object.values(loadSlots()).filter(s => !s.deleted && s.enabled && sameExam(s.examType, examType)).length,
  };
}
