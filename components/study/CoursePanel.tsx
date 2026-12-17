import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, Check, ChevronDown, Pencil, Plus, Trash2, X } from 'lucide-react';
import { LANGUAGES } from '../../constants';
import { courseStats, sameExam, type Course, type CourseInput } from '../../services/study/courses';
import { ConfirmSheet } from '../exam/ConfirmSheet';
import { useOverlayBack } from '../../lib/useOverlayBack';

export interface CourseActions {
  courses: Course[];
  /** The exam in use (the active course). */
  activeExam?: string;
  onSwitch: (course: Course) => void;
  onAdd: (input: CourseInput) => void;
  onEdit: (course: Course, input: CourseInput) => void;
  onDelete: (course: Course) => void;
}

const label = (c: Course) => [c.className, c.language !== 'English' ? c.language : ''].filter(Boolean).join(' · ');

/**
 * The active course at the top of the Study Plan, with a sheet to switch,
 * add, edit and delete courses. Everything below it (revision, weak spots,
 * mistakes) follows the active course.
 */
export const CoursePanel: React.FC<CourseActions> = ({ courses, activeExam, onSwitch, onAdd, onEdit, onDelete }) => {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<{ course?: Course } | null>(null);
  const [confirm, setConfirm] = useState<Course | null>(null);
  const active = courses.find(c => sameExam(c.examType, activeExam));
  useOverlayBack(open, () => setOpen(false));
  useOverlayBack(!!form, () => setForm(null));
  useOverlayBack(!!confirm, () => setConfirm(null));

  return (
    <>
      <section className="flex items-center gap-3 rounded-2xl border border-[#E5E2DC] bg-white p-3.5 shadow-sm" data-testid="course-card">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FCF3EE] text-[#C96442]"><BookOpen className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[11.5px] font-black uppercase tracking-wider text-[#9C978E]">Active course</p>
          <p className="truncate text-[16px] font-extrabold text-[#1F1E1D]" data-testid="active-course">{active?.examType || 'No course yet'}</p>
          {active && label(active) && <p className="truncate text-[12.5px] text-[#75716A]">{label(active)}</p>}
        </div>
        <button type="button" onClick={() => (courses.length ? setOpen(true) : setForm({}))} data-testid="manage-courses"
          className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#E5E2DC] px-3 py-2 text-[13px] font-bold text-[#45433F] hover:bg-[#F4F3EE]">
          {courses.length ? <>Courses <ChevronDown className="h-4 w-4" /></> : <><Plus className="h-4 w-4" /> Add course</>}
        </button>
      </section>

      {/* Sheets go to <body>: inside the page's spaced column they would pick up its margins. */}
      {open && createPortal(
        <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label="Your courses">
          <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="absolute inset-0 bg-[#1F1E1D]/40" />
          <div className="menu-in relative max-h-[85vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl">
            <div className="flex items-center justify-between">
              <h2 className="text-[17px] font-extrabold text-[#1F1E1D]">Your courses</h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="rounded-lg p-1.5 text-[#75716A] hover:bg-[#F4F3EE]"><X className="h-5 w-5" /></button>
            </div>
            <p className="mt-1 text-[13px] text-[#75716A]">Revision, weak spots and mistakes follow the active course. Test history keeps every course.</p>
            <ul className="mt-3 space-y-2" data-testid="course-list">
              {courses.map(c => {
                const isActive = sameExam(c.examType, activeExam);
                return (
                  <li key={c.id} className={`flex items-center gap-2 rounded-2xl border p-2.5 ${isActive ? 'border-[#C96442] bg-[#FCF3EE]' : 'border-[#E5E2DC]'}`}>
                    <button type="button" onClick={() => { setOpen(false); if (!isActive) onSwitch(c); }} aria-pressed={isActive}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left" aria-label={isActive ? `${c.examType} (active)` : `Switch to ${c.examType}`}>
                      <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${isActive ? 'border-[#C96442] bg-[#C96442] text-white' : 'border-[#D8D4CC]'}`}>{isActive && <Check className="h-3.5 w-3.5" />}</span>
                      <span className="min-w-0">
                        <span className="block truncate text-[15px] font-bold text-[#1F1E1D]">{c.examType}</span>
                        {label(c) && <span className="block truncate text-[12.5px] text-[#75716A]">{label(c)}</span>}
                      </span>
                    </button>
                    <button type="button" onClick={() => { setOpen(false); setForm({ course: c }); }} aria-label={`Edit ${c.examType}`} className="rounded-lg p-2 text-[#5C5A55] hover:bg-white"><Pencil className="h-4 w-4" /></button>
                    <button type="button" onClick={() => { setOpen(false); setConfirm(c); }} aria-label={`Delete ${c.examType}`} className="rounded-lg p-2 text-red-700 hover:bg-red-50"><Trash2 className="h-4 w-4" /></button>
                  </li>
                );
              })}
            </ul>
            <button type="button" onClick={() => { setOpen(false); setForm({}); }} data-testid="add-course"
              className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#C96442] text-[14px] font-bold text-[#C96442]">
              <Plus className="h-4 w-4" /> Add a course
            </button>
          </div>
        </div>,
        document.body,
      )}

      {form && createPortal(
        <CourseForm course={form.course} onClose={() => setForm(null)}
          onSave={input => { setForm(null); if (form.course) onEdit(form.course, input); else onAdd(input); }} />,
        document.body,
      )}

      {confirm && createPortal(
        <ConfirmSheet open title={`Delete ${confirm.examType}?`}
          message={deleteMessage(confirm)}
          confirmLabel="Delete course" danger
          onConfirm={() => { const c = confirm; setConfirm(null); onDelete(c); }} onCancel={() => setConfirm(null)} />,
        document.body,
      )}
    </>
  );
};

function deleteMessage(c: Course): string {
  const s = courseStats(c.examType);
  const parts = [
    s.mistakes ? `its ${s.mistakes} mistake${s.mistakes === 1 ? '' : 's'} leave revision and weak spots` : '',
    s.slots ? `${s.slots} timetable slot${s.slots === 1 ? ' is' : 's are'} turned off` : '',
  ].filter(Boolean);
  const lead = parts.join(', and ');
  return `${lead ? `${lead.charAt(0).toUpperCase()}${lead.slice(1)}. ` : ''}Your test history stays. Adding the course again brings its mistakes back.`;
}

const CourseForm: React.FC<{ course?: Course; onClose: () => void; onSave: (input: CourseInput) => void }> = ({ course, onClose, onSave }) => {
  const [examType, setExamType] = useState(course?.examType || '');
  const [className, setClassName] = useState(course?.className || '');
  const [language, setLanguage] = useState(course?.language || 'English');
  const [error, setError] = useState('');
  useEffect(() => { setError(''); }, [examType]);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (examType.trim().length < 2) { setError('Enter the exam or course name.'); return; }
    onSave({ examType: examType.trim(), className: className.trim(), language, subject: course?.subject, state: course?.state });
  };
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={course ? 'Edit course' : 'Add a course'}>
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-[#1F1E1D]/40" />
      <form onSubmit={submit} className="menu-in relative w-full max-w-md rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl" data-testid="course-form">
        <h2 className="text-[17px] font-extrabold text-[#1F1E1D]">{course ? 'Edit course' : 'Add a course'}</h2>
        <label className="mt-4 block text-[13px] font-bold text-[#45433F]" htmlFor="course-exam">Exam or course</label>
        <input id="course-exam" value={examType} onChange={e => setExamType(e.target.value)} placeholder="e.g. SSC CGL, NEET, Class 10 Boards" autoFocus
          className="mt-1 h-11 w-full rounded-xl border border-[#E5E2DC] px-3 text-[15px] outline-none focus:border-[#C96442]" />
        {error && <p className="mt-1 text-[12.5px] font-semibold text-red-700" role="alert">{error}</p>}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[13px] font-bold text-[#45433F]" htmlFor="course-class">Class or level</label>
            <input id="course-class" value={className} onChange={e => setClassName(e.target.value)} placeholder="Optional"
              className="mt-1 h-11 w-full rounded-xl border border-[#E5E2DC] px-3 text-[15px] outline-none focus:border-[#C96442]" />
          </div>
          <div>
            <label className="block text-[13px] font-bold text-[#45433F]" htmlFor="course-lang">Language</label>
            <select id="course-lang" value={language} onChange={e => setLanguage(e.target.value)}
              className="mt-1 h-11 w-full rounded-xl border border-[#E5E2DC] bg-white px-2 text-[15px]">
              {LANGUAGES.map(l => <option key={l} value={l}>{l}</option>)}
            </select>
          </div>
        </div>
        {course && !sameExam(course.examType, examType) && examType.trim() && (
          <p className="mt-2 text-[12.5px] text-[#75716A]">Its mistakes and timetable slots move to the new name.</p>
        )}
        <div className="mt-5 grid grid-cols-2 gap-2">
          <button type="button" onClick={onClose} className="h-12 rounded-xl border border-[#E5E2DC] text-[15px] font-bold text-[#45433F]">Cancel</button>
          <button type="submit" className="h-12 rounded-xl bg-[#C96442] text-[15px] font-bold text-white" data-testid="save-course">{course ? 'Save' : 'Add and switch'}</button>
        </div>
      </form>
    </div>
  );
};
