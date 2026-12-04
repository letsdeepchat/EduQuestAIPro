import React, { useState, useEffect } from 'react';
import { UserPreferences, ExamCategory } from '../types';
import { Globe, BookOpen, Search, Zap, AlertTriangle, X, ArrowRight, Settings, Command, RotateCcw } from 'lucide-react';

interface SetupScreenProps {
  onComplete: (prefs: UserPreferences) => void;
  onChangeAI?: () => void;
  /** Last research error, shown on the dashboard instead of leaving it. */
  errorMessage?: string | null;
  onDismissError?: () => void;
  /** Clears paused models and runs the research again. */
  onRetry?: () => void;
  /** Previous choices, restored after a failed research run. */
  initialValues?: UserPreferences;
}

const CUSTOM_EXAM_OPTION = 'Other / Custom Exam (Type Prompt Below)';

const LANGUAGES = [
  "English", "Hindi", "Bengali", "Telugu", "Marathi", "Tamil", "Gujarati", "Urdu", "Kannada", "Odia", "Punjabi", "Malayalam",
  "Spanish", "French", "German", "Chinese", "Japanese", "Arabic", "Russian"
];

const CLASSES = [
  ...Array.from({ length: 12 }, (_, i) => `Class ${i + 1}`),
  "Graduation",
  "Post-Graduation",
  "Interview Practice"
];

const INDIAN_STATES = [
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat", "Haryana",
  "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur",
  "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu",
  "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal", "Delhi", "Jammu and Kashmir",
  "Ladakh", "Puducherry", "Chandigarh", "Dadra and Nagar Haveli and Daman and Diu", "Lakshadweep",
  "Andaman and Nicobar Islands"
];

const EXAMS = [
  // School Level / Olympiads (1st - 10th)
  { id: 'SOF_IMO', name: 'SOF IMO (Math)', category: ExamCategory.OLYMPIAD, subjects: [], minClass: 1, maxClass: 12 },
  { id: 'SOF_NSO', name: 'SOF NSO (Science)', category: ExamCategory.OLYMPIAD, subjects: [], minClass: 1, maxClass: 12 },
  { id: 'SILVERZONE_IOM', name: 'SilverZone iOM (Math)', category: ExamCategory.OLYMPIAD, subjects: [], minClass: 1, maxClass: 12 },
  { id: 'CREST_CMO', name: 'CREST CMO (Math)', category: ExamCategory.OLYMPIAD, subjects: [], minClass: 1, maxClass: 12 },
  { id: 'NTSE', name: 'NTSE', category: ExamCategory.OLYMPIAD, subjects: ['Mental Ability (MAT)', 'SAT (Syllabus)'], minClass: 10, maxClass: 10 },
  { id: 'NSEJS', name: 'NSEJS (Junior Science)', category: ExamCategory.OLYMPIAD, subjects: [], minClass: 8, maxClass: 10 },
  { id: 'PRMO', name: 'PRMO/RMO (Math)', category: ExamCategory.OLYMPIAD, subjects: [], minClass: 8, maxClass: 12 },

  // 12th Level Entrance & Government Exams
  { id: 'JEE_MAIN', name: 'IIT-JEE Main', category: ExamCategory.ENTRANCE, subjects: ['Mathematics', 'Physics', 'Chemistry'], minClass: 11, maxClass: 12 },
  { id: 'JEE_ADV', name: 'IIT-JEE Advanced', category: ExamCategory.ENTRANCE, subjects: ['Mathematics', 'Physics', 'Chemistry'], minClass: 12, maxClass: 12 },
  { id: 'NEET', name: 'NEET (Medical)', category: ExamCategory.ENTRANCE, subjects: ['Biology', 'Physics', 'Chemistry'], minClass: 11, maxClass: 12 },
  { id: 'BITSAT', name: 'BITSAT', category: ExamCategory.ENTRANCE, subjects: ['Physics', 'Chemistry', 'Mathematics', 'English & LR'], minClass: 12, maxClass: 12 },
  { id: 'VITEEE', name: 'VITEEE', category: ExamCategory.ENTRANCE, subjects: ['Physics', 'Chemistry', 'Mathematics', 'Biology'], minClass: 12, maxClass: 12 },
  { id: 'NDA', name: 'NDA & NA (Defense)', category: ExamCategory.ENTRANCE, subjects: ['Mathematics', 'General Ability'], minClass: 12, maxClass: 12 },
  { id: 'CLAT_UG', name: 'CLAT (Law)', category: ExamCategory.ENTRANCE, subjects: ['Legal Reasoning', 'Logical Reasoning', 'English', 'GK'], minClass: 12, maxClass: 12 },
  { id: 'CUET_UG', name: 'CUET (UG)', category: ExamCategory.ENTRANCE, subjects: ['General Test', 'Domain Specific'], minClass: 12, maxClass: 12 },
  { id: 'IPMAT', name: 'IPMAT (Management)', category: ExamCategory.ENTRANCE, subjects: ['Quantitative Ability', 'Verbal Ability'], minClass: 12, maxClass: 12 },
  { id: 'NIFT', name: 'NIFT Entrance', category: ExamCategory.ENTRANCE, subjects: ['GAT', 'CAT'], minClass: 12, maxClass: 12 },
  { id: 'NID', name: 'NID DAT', category: ExamCategory.ENTRANCE, subjects: [], minClass: 12, maxClass: 12 },
  { id: 'KVPY', name: 'KVPY', category: ExamCategory.OLYMPIAD, subjects: ['Physics', 'Chemistry', 'Mathematics', 'Biology'], minClass: 11, maxClass: 12 },

  // 12th-Pass Government Job Exams (Competitive)
  { id: 'SSC_CHSL', name: 'SSC CHSL', category: ExamCategory.COMPETITIVE, subjects: ['English', 'Quant', 'Reasoning', 'GA'], minClass: 12, maxClass: 15 },
  { id: 'SSC_STENO', name: 'SSC Stenographer', category: ExamCategory.COMPETITIVE, subjects: ['English', 'Reasoning', 'GA'], minClass: 12, maxClass: 15 },
  { id: 'AF_AGNIVEER', name: 'IAF Agniveer Vayu', category: ExamCategory.COMPETITIVE, subjects: ['Physics', 'Math', 'English', 'RAGA'], minClass: 12, maxClass: 12 },
  { id: 'NAVY_SSR', name: 'Navy Agniveer SSR', category: ExamCategory.COMPETITIVE, subjects: ['Math', 'Physics', 'English', 'GK'], minClass: 12, maxClass: 12 },
  { id: 'RRB_NTPC_UG', name: 'RRB NTPC (UG Level)', category: ExamCategory.COMPETITIVE, subjects: ['Math', 'Reasoning', 'GA'], minClass: 12, maxClass: 15 },
  { id: 'RRB_ALP', name: 'RRB ALP & Technician', category: ExamCategory.COMPETITIVE, subjects: ['Math', 'Reasoning', 'Science', 'GA'], minClass: 12, maxClass: 15 },
  { id: 'CAPF_HC', name: 'CAPF Head Constable', category: ExamCategory.COMPETITIVE, subjects: ['English', 'Math', 'Reasoning', 'Clerical Aptitude'], minClass: 12, maxClass: 15 },
  { id: 'DELHI_POLICE', name: 'Delhi Police Constable', category: ExamCategory.COMPETITIVE, subjects: ['Reasoning', 'GK', 'Math', 'Computer'], minClass: 12, maxClass: 15 },
  { id: 'STATE_POLICE', name: 'State Police Constable', category: ExamCategory.COMPETITIVE, subjects: ['GK', 'Math', 'Reasoning', 'Language'], minClass: 12, maxClass: 15 },
  { id: 'SSC_MTS', name: 'SSC MTS', category: ExamCategory.COMPETITIVE, subjects: ['Math', 'Reasoning', 'English', 'GA'], minClass: 10, maxClass: 15 },
  { id: 'SSC_GD', name: 'SSC GD Constable', category: ExamCategory.COMPETITIVE, subjects: ['Math', 'Reasoning', 'GK', 'Language'], minClass: 10, maxClass: 15 },

  // Graduation Level / Competitive Exams
  { id: 'UPSC_CSE', name: 'UPSC CSE (IAS/IPS)', category: ExamCategory.COMPETITIVE, subjects: ['General Studies', 'CSAT'], minClass: 13, maxClass: 15 },
  { id: 'CAT', name: 'CAT (MBA)', category: ExamCategory.COMPETITIVE, subjects: ['VARC', 'DILR', 'QA'], minClass: 13, maxClass: 15 },
  { id: 'GATE', name: 'GATE', category: ExamCategory.COMPETITIVE, subjects: ['General Aptitude', 'Technical Subject'], minClass: 13, maxClass: 15 },
  { id: 'SSC_CGL', name: 'SSC CGL', category: ExamCategory.COMPETITIVE, subjects: ['Quantitative Aptitude', 'Reasoning', 'English', 'GK'], minClass: 13, maxClass: 15 },
  { id: 'SBI_PO', name: 'SBI/IBPS PO', category: ExamCategory.COMPETITIVE, subjects: ['Reasoning', 'Quant', 'English', 'GA'], minClass: 13, maxClass: 15 },
  { id: 'RBI_GRADE_B', name: 'RBI Grade B', category: ExamCategory.COMPETITIVE, subjects: ['Phase 1', 'Phase 2'], minClass: 13, maxClass: 15 },
  { id: 'GRE', name: 'GRE', category: ExamCategory.COMPETITIVE, subjects: ['Verbal', 'Quant', 'AWA'], minClass: 13, maxClass: 15 },
  { id: 'GMAT', name: 'GMAT', category: ExamCategory.COMPETITIVE, subjects: ['Quant', 'Verbal', 'Data Insights'], minClass: 13, maxClass: 15 },
  { id: 'JAM', name: 'IIT JAM', category: ExamCategory.COMPETITIVE, subjects: [], minClass: 13, maxClass: 15 },
  { id: 'CLAT_PG', name: 'CLAT (PG)', category: ExamCategory.COMPETITIVE, subjects: ['Constitutional Law', 'Other Law Subjects'], minClass: 13, maxClass: 15 },
  { id: 'XAT', name: 'XAT', category: ExamCategory.COMPETITIVE, subjects: ['Decision Making', 'VARC', 'QA', 'GK'], minClass: 13, maxClass: 15 },
  { id: 'SNAP', name: 'SNAP', category: ExamCategory.COMPETITIVE, subjects: [], minClass: 13, maxClass: 15 },
  { id: 'NMAT', name: 'NMAT', category: ExamCategory.COMPETITIVE, subjects: [], minClass: 13, maxClass: 15 },
  { id: 'CDS', name: 'CDS (Defense)', category: ExamCategory.COMPETITIVE, subjects: ['English', 'GK', 'Elementary Math'], minClass: 13, maxClass: 15 },
  { id: 'AFCAT', name: 'AFCAT', category: ExamCategory.COMPETITIVE, subjects: [], minClass: 13, maxClass: 15 },
  { id: 'NET', name: 'UGC NET', category: ExamCategory.COMPETITIVE, subjects: ['Paper 1', 'Paper 2'], minClass: 14, maxClass: 15 },
  { id: 'CSIR_NET', name: 'CSIR NET', category: ExamCategory.COMPETITIVE, subjects: [], minClass: 14, maxClass: 15 },
  { id: 'TISSNET', name: 'TISSNET', category: ExamCategory.COMPETITIVE, subjects: [], minClass: 13, maxClass: 15 },
  { id: 'NEET_PG', name: 'NEET PG', category: ExamCategory.COMPETITIVE, subjects: [], minClass: 14, maxClass: 15 }
];

const SUGGESTIONS = [
  { label: 'A-Level Biology', text: 'AQA GCE A-Level Biology' },
  { label: 'MCAT', text: 'US MCAT Physical Sciences' },
  { label: 'Tokyo Physics', text: 'University of Tokyo Entrance Physics Exam' },
  { label: 'IB Chem HL', text: 'IB Diploma Chemistry Higher Level' }
];

const isListedExam = (name?: string) => !!name && EXAMS.some(e => e.name === name);

const SetupScreen: React.FC<SetupScreenProps> = ({ onComplete, onChangeAI, errorMessage, onDismissError, onRetry, initialValues }) => {
  const [prefs, setPrefs] = useState<UserPreferences>(() => {
    // Nothing is pre-selected: the student picks each value (or writes a prompt).
    const base: UserPreferences = { language: '', className: '', examType: '', subject: undefined };
    if (!initialValues) return base;
    const listed = isListedExam(initialValues.examType);
    return {
      language: initialValues.language || base.language,
      className: initialValues.className || base.className,
      examType: listed ? initialValues.examType : CUSTOM_EXAM_OPTION,
      subject: listed ? initialValues.subject : undefined,
      state: initialValues.state,
    };
  });

  const [customExam, setCustomExam] = useState<string>(() =>
    initialValues && initialValues.examType && !isListedExam(initialValues.examType) && initialValues.examType !== 'Custom AI-Researched Examination'
      ? initialValues.examType : '');
  const [customSubject, setCustomSubject] = useState<string>(() =>
    initialValues && !isListedExam(initialValues.examType) ? (initialValues.subject || '') : '');

  const [formError, setFormError] = useState<string | null>(null);

  const getClassLevel = (className: string) => {
    if (!className) return NaN;
    if (className === "Graduation") return 13;
    if (className === "Post-Graduation") return 14;
    if (className === "Interview Practice") return 15;
    return parseInt(className.replace("Class ", ""));
  };

  const currentLevel = getClassLevel(prefs.className);

  // Until a class is picked, every exam is listed.
  const filteredExams = [
    ...EXAMS.filter(e => Number.isNaN(currentLevel) || (currentLevel >= e.minClass && currentLevel <= e.maxClass)),
    { id: 'PRESET_CUSTOM', name: CUSTOM_EXAM_OPTION, category: ExamCategory.COMPETITIVE, subjects: [], minClass: 1, maxClass: 15 }
  ];

  const selectedExam = filteredExams.find(e => e.name === prefs.examType);
  const showSubject = selectedExam && selectedExam.subjects && selectedExam.subjects.length > 0 && prefs.className !== "Interview Practice";
  const showStateSelection = prefs.examType === 'State Police Constable';

  // A class change that rules out the chosen exam clears it instead of picking another.
  useEffect(() => {
    if (prefs.examType && !filteredExams.some(e => e.name === prefs.examType)) {
      setPrefs(p => ({ ...p, examType: '' }));
    }
  }, [prefs.className]);

  useEffect(() => {
    if (showStateSelection && !prefs.state) {
      setPrefs(p => ({ ...p, state: INDIAN_STATES[0] }));
    } else if (!showStateSelection && prefs.state) {
      setPrefs(p => ({ ...p, state: undefined }));
    }
  }, [prefs.examType]);

  useEffect(() => {
    if (prefs.className === "Interview Practice") {
      setPrefs(p => ({ ...p, subject: undefined }));
      return;
    }
    if (selectedExam && selectedExam.subjects && selectedExam.subjects.length > 0) {
      const combinedValue = `Combined (${selectedExam.subjects.join(', ')})`;
      if (!prefs.subject || (!selectedExam.subjects.includes(prefs.subject) && prefs.subject !== combinedValue)) {
        setPrefs(p => ({ ...p, subject: selectedExam.subjects[0] }));
      }
    } else {
      setPrefs(p => ({ ...p, subject: undefined }));
    }
  }, [prefs.examType, prefs.className]);

  const handleSubmit = () => {
    const isCustomActive = customExam.trim().length > 0 || prefs.examType === CUSTOM_EXAM_OPTION;

    // Either pick all three from the lists, or describe the exam in the prompt box.
    if (!isCustomActive) {
      const missing = [
        !prefs.language && 'language',
        !prefs.className && 'standard / class',
        !prefs.examType && 'target exam',
      ].filter(Boolean) as string[];
      if (missing.length) {
        setFormError(`Select your ${missing.join(', ')}, or describe your exam in the box below.`);
        document.getElementById(!prefs.language ? 'language' : !prefs.className ? 'className' : 'examType')?.focus();
        return;
      }
    } else if (prefs.examType === CUSTOM_EXAM_OPTION && !customExam.trim()) {
      setFormError('Describe your exam or syllabus in the box below.');
      document.getElementById('customExam')?.focus();
      return;
    }
    setFormError(null);

    const finalPrefs: UserPreferences = {
      ...prefs,
      // A prompt alone is enough: language and class fall back to sensible defaults.
      language: prefs.language || 'English',
      className: prefs.className || 'General',
      examType: isCustomActive ? (customExam.trim() || 'Custom AI-Researched Examination') : prefs.examType,
      subject: isCustomActive
        ? (customSubject.trim() || undefined)
        : prefs.subject
    };
    onComplete(finalPrefs);
  };

  const handleSuggestClick = (text: string) => {
    setCustomExam(text);
    setPrefs(p => ({ ...p, examType: CUSTOM_EXAM_OPTION }));
  };

  const isCustomModeActive = customExam.trim().length > 0 || prefs.examType === CUSTOM_EXAM_OPTION;

  const fieldClass = (filled: boolean, extra = '') =>
    `h-11 w-full min-w-0 rounded-xl border bg-white pl-10 text-[14px] font-semibold outline-none transition-colors focus:border-indigo-500 ${filled ? 'text-gray-900' : 'text-gray-500'} ${extra}`;
  const fieldIcon = 'pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-indigo-500';

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col select-none text-gray-900">
      <div className="flex w-full flex-col gap-2 rounded-3xl border border-gray-200/80 bg-white p-4 shadow-sm sm:gap-3 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <h1 className="min-w-0 text-[13px] font-black uppercase tracking-[0.12em] text-gray-600">Live syllabus research</h1>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-indigo-100 bg-indigo-50 px-2 py-0.5 text-[13px] font-bold text-indigo-700">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Live Core
          </span>
        </div>

        {errorMessage && (
          <div role="alert" className="space-y-2 rounded-2xl border border-red-200 bg-red-50 p-3">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />
              <div className="min-w-0 flex-1 break-words text-red-700">
                {(() => {
                  const lines = errorMessage.split('\n').filter(Boolean);
                  if (lines.length < 3) return <p className="whitespace-pre-line text-[13px] font-semibold leading-snug">{errorMessage}</p>;
                  return (
                    <>
                      <p className="text-[13px] font-black leading-snug">{lines[0]}</p>
                      <ul className="mt-1.5 space-y-0.5 text-[13px] font-semibold leading-snug">
                        {lines.slice(1, -1).map(l => <li key={l} className="flex gap-1.5"><span aria-hidden>•</span><span>{l}</span></li>)}
                      </ul>
                      <p className="mt-1.5 text-[13px] font-medium leading-snug">{lines[lines.length - 1]}</p>
                    </>
                  );
                })()}
              </div>
              {onDismissError && (
                <button type="button" onClick={onDismissError} aria-label="Dismiss error" className="-mr-1 -mt-1 shrink-0 p-1 text-red-400 hover:text-red-600">
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <div className="ml-6 flex flex-wrap items-center gap-x-4 gap-y-2">
              {onRetry && (
                <button type="button" onClick={onRetry} className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-[13px] font-black uppercase tracking-wider text-white hover:bg-red-700">
                  <RotateCcw className="h-3.5 w-3.5" /> Retry
                </button>
              )}
              {onChangeAI && (
                <button type="button" onClick={onChangeAI} className="inline-flex items-center gap-1.5 text-[13px] font-black uppercase tracking-wider text-red-700 hover:text-red-900">
                  <Settings className="h-3.5 w-3.5" /> Open AI Core settings
                </button>
              )}
            </div>
          </div>
        )}

        {/* The three lists. Placeholders name each field; the labels are for screen readers. */}
        <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
          <div className="relative min-w-0">
            <label htmlFor="language" className="sr-only">Study language</label>
            <Globe className={fieldIcon} aria-hidden="true" />
            <select id="language" value={prefs.language} onChange={(e) => { setPrefs({ ...prefs, language: e.target.value }); setFormError(null); }} className={fieldClass(!!prefs.language, 'border-gray-200')}>
              <option value="" disabled>Select Language</option>
              {LANGUAGES.map(lang => <option key={lang} value={lang}>{lang}</option>)}
            </select>
          </div>
          <div className="relative min-w-0">
            <label htmlFor="className" className="sr-only">Current class</label>
            <BookOpen className={fieldIcon} aria-hidden="true" />
            <select id="className" value={prefs.className} onChange={(e) => { setPrefs({ ...prefs, className: e.target.value }); setFormError(null); }} className={fieldClass(!!prefs.className, 'border-gray-200')}>
              <option value="" disabled>Select Standard / Class</option>
              {CLASSES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="relative min-w-0">
            <label htmlFor="examType" className="sr-only">Target examination</label>
            <Search className={fieldIcon} aria-hidden="true" />
            <select
              id="examType"
              value={prefs.examType}
              onChange={(e) => {
                setPrefs({ ...prefs, examType: e.target.value });
                setFormError(null);
                if (e.target.value !== CUSTOM_EXAM_OPTION) setCustomExam('');
              }}
              className={fieldClass(!!prefs.examType, isCustomModeActive && prefs.examType === CUSTOM_EXAM_OPTION ? 'border-amber-300 bg-amber-50/50 text-amber-900' : 'border-gray-200')}
            >
              <option value="" disabled>Select Target Exam</option>
              {Object.values(ExamCategory).map(cat => {
                const catExams = filteredExams.filter(e => e.category === cat);
                if (catExams.length === 0) return null;
                return (
                  <optgroup key={cat} label={cat}>
                    {catExams.map(exam => <option key={exam.id} value={exam.name}>{exam.name}</option>)}
                  </optgroup>
                );
              })}
            </select>
          </div>
        </div>

        {(showStateSelection || (showSubject && !isCustomModeActive)) && selectedExam && (
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {showStateSelection && (
              <div className="relative min-w-0">
                <label htmlFor="state" className="sr-only">State focus</label>
                <Command className={fieldIcon} aria-hidden="true" />
                <select id="state" value={prefs.state} onChange={(e) => setPrefs({ ...prefs, state: e.target.value })} className={fieldClass(true, 'border-indigo-100 bg-indigo-50/30')}>
                  {INDIAN_STATES.map(state => <option key={state} value={state}>{state}</option>)}
                </select>
              </div>
            )}
            {showSubject && !isCustomModeActive && (
              <div className="relative min-w-0">
                <label htmlFor="subject" className="sr-only">Subject focus</label>
                <Command className={fieldIcon} aria-hidden="true" />
                <select id="subject" value={prefs.subject} onChange={(e) => setPrefs({ ...prefs, subject: e.target.value })} className={fieldClass(true, 'border-indigo-100 bg-indigo-50/30')}>
                  {selectedExam.subjects.map(sub => <option key={sub} value={sub}>{sub}</option>)}
                  {selectedExam.subjects.length > 1 && <option value={`Combined (${selectedExam.subjects.join(', ')})`}>Combined Syllabus Paper</option>}
                </select>
              </div>
            )}
          </div>
        )}

        <div className="flex items-center gap-3" role="separator" aria-label="or">
          <span className="h-px flex-1 bg-gray-300" />
          <span className="rounded-full border border-gray-300 bg-gray-50 px-3 py-0.5 text-[13px] font-black tracking-[0.25em] text-gray-700">OR</span>
          <span className="h-px flex-1 bg-gray-300" />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="customExam" className="text-[13px] font-bold text-gray-600">Exam not in the list? Describe it</label>
            {customExam && (
              <button
                type="button"
                onClick={() => {
                  setCustomExam('');
                  if (prefs.examType === CUSTOM_EXAM_OPTION) setPrefs(p => ({ ...p, examType: '' }));
                }}
                className="shrink-0 text-[13px] font-black text-indigo-700 hover:underline"
              >
                Clear
              </button>
            )}
          </div>
          <textarea
            id="customExam"
            value={customExam}
            onChange={(e) => {
              setCustomExam(e.target.value);
              setFormError(null);
              if (e.target.value.trim().length > 0) setPrefs(p => ({ ...p, examType: CUSTOM_EXAM_OPTION }));
            }}
            rows={2}
            placeholder="e.g. Cambridge IGCSE Biology 2026, NSW HSC Maths"
            className="block h-[4.25rem] w-full resize-none rounded-xl border border-gray-200 bg-white px-3 py-2 text-[14px] font-medium leading-snug outline-none transition-colors placeholder:text-gray-500 hover:border-indigo-300 focus:border-indigo-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[13px] font-bold text-gray-500">Try:</span>
          {SUGGESTIONS.map(s => (
            <button
              key={s.label}
              onClick={() => handleSuggestClick(s.text)}
              type="button"
              className="whitespace-nowrap rounded-lg border border-indigo-100 bg-indigo-50 px-2 py-1 text-[13px] font-bold text-indigo-700 transition-colors hover:border-indigo-600 hover:bg-indigo-600 hover:text-white"
            >
              {s.label}
            </button>
          ))}
        </div>

        {formError && (
          <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[13px] font-semibold leading-snug text-red-700">{formError}</p>
        )}

        <div className="flex gap-2 pt-0.5">
          <button
            type="button"
            onClick={handleSubmit}
            className="flex h-12 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-3 text-[14px] font-black uppercase tracking-normal text-white min-[360px]:tracking-wide shadow-md shadow-indigo-100 transition-colors hover:bg-indigo-700 active:bg-indigo-800"
          >
            <Zap className="h-4 w-4 shrink-0 fill-white" />
            <span className="truncate">Create Exam Paper</span>
            <ArrowRight className="hidden h-4 w-4 shrink-0 min-[360px]:block" />
          </button>
          {onChangeAI && (
            <button
              type="button"
              onClick={onChangeAI}
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-gray-200 bg-gray-50 text-gray-600 transition-colors hover:bg-gray-100 hover:text-indigo-600"
              title="AI model & key settings"
              aria-label="AI model and key settings"
            >
              <Settings className="h-5 w-5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default SetupScreen;
