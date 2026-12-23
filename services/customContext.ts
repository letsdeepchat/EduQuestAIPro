/** Text read from a custom exam's attached files (the student's notes or syllabus), kept on this device by exam name. */
import { safeGetItem, safeSetItem } from './storageService';
import { CUSTOM_CONTEXT_KEY } from './storage/keys';

export const loadCustomContext = (examType: string): string => {
  try { return JSON.parse(safeGetItem(CUSTOM_CONTEXT_KEY) || '{}')[examType.trim().toLowerCase()] || ''; } catch { return ''; }
};

export const saveCustomContext = (examType: string, text: string) => {
  try {
    const all = JSON.parse(safeGetItem(CUSTOM_CONTEXT_KEY) || '{}');
    const key = examType.trim().toLowerCase();
    if (text) all[key] = text; else delete all[key];
    // Keep the 5 most recent exams.
    const keys = Object.keys(all);
    if (keys.length > 5) keys.slice(0, keys.length - 5).forEach(k => delete all[k]);
    safeSetItem(CUSTOM_CONTEXT_KEY, JSON.stringify(all));
  } catch { /* storage full */ }
};
