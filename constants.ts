
import { UserPreferences } from './types';

export const TEST_CASES: UserPreferences[] = [
  { language: 'English', className: 'Class 3', examType: 'SOF IMO (Math)' },
  { language: 'Hindi', className: 'Class 5', examType: 'SOF NSO (Science)' },
  { language: 'Bengali', className: 'Class 10', examType: 'IIT-JEE Main', subject: 'Physics' },
  { language: 'Spanish', className: 'Class 8', examType: 'NEET', subject: 'Biology' },
  { language: 'French', className: 'Class 12', examType: 'IIT-JEE Advanced', subject: 'Mathematics' },
  { language: 'German', className: 'Class 6', examType: 'SilverZone iOM (Math)' },
  { language: 'Chinese', className: 'Class 4', examType: 'CREST CMO (Math)' },
  { language: 'Japanese', className: 'Class 9', examType: 'NTSE', subject: 'Mental Ability (MAT)' },
  { language: 'Arabic', className: 'Class 7', examType: 'KVPY / Olympiad', subject: 'Chemistry' },
  { language: 'Russian', className: 'Class 1', examType: 'SOF IMO (Math)' }
];

/** Study languages, on the setup screen and in the exam toolbar. */
export const LANGUAGES = [
  "English", "Hindi", "Bengali", "Telugu", "Marathi", "Tamil", "Gujarati", "Urdu", "Kannada", "Odia", "Punjabi", "Malayalam",
  "Spanish", "French", "German", "Chinese", "Japanese", "Arabic", "Russian"
];
