import React, { useState, useEffect } from 'react';
import { savedKeySearchGroundingOffReason } from '../services/aiService';
import { UserPreferences, ExamCategory } from '../types';
import { Globe, BookOpen, Search, Sparkles, Zap, AlertTriangle, X, ArrowRight, Settings, Command, RotateCcw } from 'lucide-react';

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
  { label: '🇬🇧 AQA A-Level Biology', text: 'AQA GCE A-Level Biology' },
  { label: '🇺🇸 MCAT Phys', text: 'US MCAT Physical Sciences' },
  { label: '🇯🇵 Tokyo Univ Physics', text: 'University of Tokyo Entrance Physics Exam' },
  { label: '🌍 IB chemistry HL', text: 'IB Diploma Chemistry Higher Level' }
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
    { id: 'PRESET_CUSTOM', name: 'Other / Custom Exam (Type Prompt Below)', category: ExamCategory.COMPETITIVE, subjects: [], minClass: 1, maxClass: 15 }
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
    const isCustomActive = customExam.trim().length > 0 || prefs.examType === 'Other / Custom Exam (Type Prompt Below)';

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
    } else if (prefs.examType === 'Other / Custom Exam (Type Prompt Below)' && !customExam.trim()) {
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
    setPrefs(p => ({ ...p, examType: 'Other / Custom Exam (Type Prompt Below)' }));
  };

  const isCustomModeActive = customExam.trim().length > 0 || prefs.examType === 'Other / Custom Exam (Type Prompt Below)';

  return (
    <div className="flex-1 flex flex-col justify-start md:justify-center items-center max-w-4xl mx-auto w-full pt-0 pb-2 md:py-3 px-0 sm:px-4 text-gray-900 select-none overflow-hidden h-full">

      {/* Main Single Card - scrollable if height is extra small to prevent clipping */}
      <div className="w-full bg-white border border-gray-200/80 rounded-3xl shadow-xl p-4 md:p-6 flex flex-col space-y-3 md:space-y-4 shrink-0 max-h-[85vh] overflow-y-auto custom-scrollbar relative">

        {/* Card header: concise subtitle + compact Live Core pill */}
        <div className="flex items-center justify-between gap-3">
          <p className="text-[12px] text-gray-500 font-black uppercase tracking-[0.12em] leading-normal min-w-0">
            <span className="sm:hidden">Live syllabus research</span>
            <span className="hidden sm:inline">Real-time search-grounded adaptive syllabus research engine</span>
          </p>
          <span className="shrink-0 inline-flex items-center gap-1 text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full text-[11px] uppercase tracking-widest border border-indigo-100 font-extrabold">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            Live Core
          </span>
        </div>

        {errorMessage && (
          <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-3 space-y-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0 text-red-700 break-words">
                {(() => {
                  const lines = errorMessage.split('\n').filter(Boolean);
                  if (lines.length < 3) return <p className="text-[12px] leading-snug font-semibold whitespace-pre-line">{errorMessage}</p>;
                  return (
                    <>
                      <p className="text-[12px] leading-snug font-black">{lines[0]}</p>
                      <ul className="mt-1.5 space-y-0.5 text-[11px] leading-snug font-semibold">
                        {lines.slice(1, -1).map(l => <li key={l} className="flex gap-1.5"><span aria-hidden>•</span><span>{l}</span></li>)}
                      </ul>
                      <p className="mt-1.5 text-[11px] leading-snug font-medium">{lines[lines.length - 1]}</p>
                    </>
                  );
                })()}
              </div>
              {onDismissError && (
                <button type="button" onClick={onDismissError} aria-label="Dismiss error" className="shrink-0 -mt-1 -mr-1 p-1 text-red-400 hover:text-red-600">
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <div className="ml-6 flex flex-wrap items-center gap-x-4 gap-y-2">
              {onRetry && (
                <button type="button" onClick={onRetry} className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-[11px] font-black uppercase tracking-wider text-white hover:bg-red-700">
                  <RotateCcw className="w-3.5 h-3.5" /> Retry
                </button>
              )}
              {onChangeAI && (
                <button type="button" onClick={onChangeAI} className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-red-700 hover:text-red-900">
                  <Settings className="w-3.5 h-3.5" /> Open AI Core settings
                </button>
              )}
            </div>
          </div>
        )}

        {/* Core Parameters Row (3 columns grid for dense single-page layout) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 shrink-0">

          {/* Language Selector */}
          <div className="space-y-1">
            <label htmlFor="language" className="text-[12px] font-black text-gray-500 uppercase tracking-widest flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-indigo-500" />
              <span>Study Language</span>
            </label>
            <select
              id="language"
              value={prefs.language}
              onChange={(e) => { setPrefs({...prefs, language: e.target.value}); setFormError(null); }}
              className={`w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl font-semibold text-[14px] focus:border-indigo-500 transition-all outline-none ${prefs.language ? 'text-gray-900' : 'text-gray-500'}`}
            >
              <option value="" disabled>Select Language</option>
              {LANGUAGES.map(lang => <option key={lang} value={lang}>{lang}</option>)}
            </select>
          </div>

          {/* Current Class Selector */}
          <div className="space-y-1">
            <label htmlFor="className" className="text-[12px] font-black text-gray-500 uppercase tracking-widest flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-indigo-500" />
              <span>Current Class</span>
            </label>
            <select
              id="className"
              value={prefs.className}
              onChange={(e) => { setPrefs({...prefs, className: e.target.value}); setFormError(null); }}
              className={`w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl font-semibold text-[14px] focus:border-indigo-500 transition-all outline-none ${prefs.className ? 'text-gray-900' : 'text-gray-500'}`}
            >
              <option value="" disabled>Select Standard / Class</option>
              {CLASSES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>

          {/* Target Examination Selector */}
          <div className="space-y-1">
            <label htmlFor="examType" className="text-[12px] font-black text-gray-500 uppercase tracking-widest flex items-center gap-1.5">
              <Search className="w-3.5 h-3.5 text-indigo-500" />
              <span>Target Examination</span>
            </label>
            <select
              id="examType"
              value={prefs.examType}
              onChange={(e) => {
                setPrefs({...prefs, examType: e.target.value});
                setFormError(null);
                if (e.target.value !== 'Other / Custom Exam (Type Prompt Below)') {
                  setCustomExam('');
                }
              }}
              className={`w-full px-3 py-2.5 border rounded-xl font-semibold text-[14px] transition-all outline-none ${
                isCustomModeActive && prefs.examType === 'Other / Custom Exam (Type Prompt Below)'
                  ? 'bg-amber-50/50 border-amber-300 text-amber-900 font-bold'
                  : `bg-white border-gray-200 focus:border-indigo-500 ${prefs.examType ? 'text-gray-900' : 'text-gray-500'}`
              }`}
            >
              <option value="" disabled>Select Target Exam</option>
              {Object.values(ExamCategory).map(cat => {
                const catExams = filteredExams.filter(e => e.category === cat);
                if (catExams.length === 0) return null;
                return (
                  <optgroup key={cat} label={cat} className="font-extrabold text-[#374151]">
                    {catExams.map(exam => (
                      <option key={exam.id} value={exam.name} className="font-medium bg-white text-gray-700">{exam.name}</option>
                    ))}
                  </optgroup>
                );
              })}
            </select>
          </div>
        </div>

        {/* Dynamic State Selection OR Subject Selection Denser Droponly row */}
        {(showStateSelection || (showSubject && !isCustomModeActive)) && selectedExam && (
          <div className="border border-indigo-100/50 bg-indigo-50/30 p-2.5 rounded-2xl flex items-center gap-3 shrink-0 animate-in slide-in-from-top-1">
            <Command className="w-4 h-4 shrink-0 text-indigo-500" />
            <div className="flex-1 min-w-0 grid grid-cols-1 md:grid-cols-2 gap-3">
              {showStateSelection && (
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-black text-indigo-700 uppercase tracking-widest shrink-0">State Focus:</span>
                  <select
                    id="state"
                    value={prefs.state}
                    onChange={(e) => setPrefs({...prefs, state: e.target.value})}
                    className="flex-1 min-w-0 py-2 px-2.5 bg-white border border-gray-200 rounded-lg font-semibold text-[14px] outline-none"
                  >
                    {INDIAN_STATES.map(state => <option key={state} value={state}>{state}</option>)}
                  </select>
                </div>
              )}

              {showSubject && !isCustomModeActive && (
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-black text-indigo-700 uppercase tracking-widest shrink-0">Subject Focus:</span>
                  <select
                    id="subject"
                    value={prefs.subject}
                    onChange={(e) => setPrefs({...prefs, subject: e.target.value})}
                    className="flex-1 min-w-0 py-2 px-2.5 bg-white border border-gray-200 rounded-lg font-semibold text-[14px] outline-none"
                  >
                    {selectedExam.subjects && selectedExam.subjects.map(sub => (
                      <option key={sub} value={sub}>{sub}</option>
                    ))}
                    {selectedExam.subjects && selectedExam.subjects.length > 1 && (
                      <option value={`Combined (${selectedExam.subjects.join(', ')})`}>Combined Syllabus Paper</option>
                    )}
                  </select>
                </div>
              )}
            </div>
          </div>
        )}

        {/* OR: the lists above, or a prompt below */}
        <div className="flex items-center gap-3 py-1 shrink-0" role="separator" aria-label="or">
          <span className="h-px flex-1 bg-gray-300" />
          <span className="rounded-full border border-gray-300 bg-gray-50 px-3 py-1 text-[13px] font-black tracking-[0.25em] text-gray-700">OR</span>
          <span className="h-px flex-1 bg-gray-300" />
        </div>

        {/* Row 2: Prompt / Global custom exam input box */}
        <div className="space-y-1.5 block shrink-0">
          <div className="flex items-center justify-between gap-3 text-[12px] font-black uppercase tracking-wider text-gray-600">
            <label htmlFor="customExam">Any not-in-list exam? Write a prompt to research it directly</label>
            {customExam && (
              <button
                onClick={() => {
                  setCustomExam('');
                  if (prefs.examType === 'Other / Custom Exam (Type Prompt Below)') {
                    setPrefs(p => ({ ...p, examType: '' }));
                  }
                }}
                className="shrink-0 text-indigo-700 hover:underline text-[12px] font-black"
              >
                Clear
              </button>
            )}
          </div>
          <div className="relative">
            <textarea
              id="customExam"
              value={customExam}
              onChange={(e) => {
                setCustomExam(e.target.value);
                setFormError(null);
                if (e.target.value.trim().length > 0) {
                  setPrefs(p => ({ ...p, examType: 'Other / Custom Exam (Type Prompt Below)' }));
                }
              }}
              placeholder="e.g. Cambridge IGCSE Biology 2026, Tokyo Prep Chemistry, NSW HSC Maths"
              className="w-full h-20 md:h-16 px-3 py-2.5 bg-white border border-gray-200 focus:border-indigo-500 hover:border-indigo-300 rounded-xl md:rounded-2xl text-[14px] font-medium leading-relaxed outline-none resize-none transition-all placeholder:text-gray-500"
            />
          </div>
        </div>

        {/* Global Preset Sandboxes - Inline and high-density */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0 py-0.5">
          <span className="w-full sm:w-auto text-[12px] font-black text-gray-500 uppercase tracking-widest">Try an example:</span>
            {SUGGESTIONS.map(s => (
              <button
                key={s.label}
                onClick={() => handleSuggestClick(s.text)}
                type="button"
                className="px-2.5 py-1.5 text-[12px] font-bold text-indigo-700 hover:text-white bg-indigo-50 border border-indigo-100 rounded-lg hover:bg-indigo-600 hover:border-indigo-600 transition-all cursor-pointer"
              >
                {s.label}
              </button>
            ))}
        </div>

        {formError && (
          <p role="alert" className="text-[13px] font-semibold leading-snug text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{formError}</p>
        )}

        {/* Single Actions Row & AI Settings */}
        <div className="flex gap-2 shrink-0 pt-1.5 md:pt-2 border-t border-gray-100">
          <button
            type="button"
            onClick={handleSubmit}
            className="flex-1 min-w-0 bg-indigo-600 text-white py-3.5 px-3 sm:px-4 rounded-xl font-black text-[13px] sm:text-sm uppercase tracking-wide sm:tracking-widest shadow-lg shadow-indigo-100 hover:shadow-xl hover:bg-indigo-700 active:scale-98 transform hover:-translate-y-0.5 transition-all flex items-center justify-center gap-2"
          >
            <Zap className="w-4 h-4 fill-white shrink-0" />
            <span className="truncate"><span className="hidden sm:inline">Research & </span>Create Exam Paper</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
          </button>

          {onChangeAI && (
            <button
              type="button"
              onClick={onChangeAI}
              className="shrink-0 px-3 bg-gray-50 hover:bg-gray-100 border border-gray-200 text-gray-500 hover:text-indigo-600 rounded-xl transition-all"
              title="AI model & key settings"
              aria-label="AI model and key settings"
            >
              <Settings className="w-4.5 h-4.5" />
            </button>
          )}
        </div>
      </div>

      {/* Grounding indicator: reflects whether Google allows web search for this key */}
      {(() => {
        const groundingOff = savedKeySearchGroundingOffReason();
        return (
          <div className="mt-2 text-center flex flex-col items-center space-y-0.5 shrink-0 select-none" title={groundingOff || undefined}>
            <div className={`inline-flex items-center space-x-1.5 px-2 py-0.5 rounded-full border ${groundingOff ? 'bg-amber-50 border-amber-100' : 'bg-green-50 border-green-100'}`}>
              <div className={`w-1.5 h-1.5 rounded-full ${groundingOff ? 'bg-amber-500' : 'bg-green-500 animate-bounce'}`}></div>
              <span className={`text-[11px] font-black uppercase tracking-wider ${groundingOff ? 'text-amber-700' : 'text-green-700'}`}>
                {groundingOff ? 'Web search grounding: off for this key' : 'Global Search Grounding: Active'}
              </span>
            </div>
            <p className="text-[12px] text-gray-500 font-medium leading-snug px-2">
              {groundingOff
                ? "Google refused web search for this Gemini key, so syllabi come from the model's own knowledge"
                : 'Sourced dynamically from current year state boards, universities & official records'}
            </p>
          </div>
        );
      })()}
    </div>
  );
};

export default SetupScreen;
