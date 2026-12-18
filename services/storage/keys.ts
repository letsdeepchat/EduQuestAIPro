/**
 * Which device storage is the student's own data, and which is a cache that
 * can be built again. Names here never include the app version: an update
 * must find the same keys and databases.
 */

/** localStorage keys that belong to the app (user data unless listed below). */
export const isAppKey = (k: string) => /^(eq_|edu_quest_|eduquest_)/.test(k);

/**
 * Caches: safe to clear ("Clear temporary cache") and not worth a durable
 * copy. Everything else under the app's prefixes is user data and is never
 * removed by the app on its own.
 */
export const TEMP_KEYS = [
  'edu_quest_syllabus_cache',
  'edu_quest_translations',
  'edu_quest_openrouter_models',
  'edu_quest_gemini_models',
  'edu_quest_provider_models',
  'eq_web_alarm_fired',
] as const;

export const isTempKey = (k: string) => (TEMP_KEYS as readonly string[]).includes(k);

/** Bookkeeping of the durable copy itself (not copied). */
export const DURABLE_INDEX_KEY = 'eq_durable_index';
export const SCHEMA_KEY = 'eq_schema_version';

/** IndexedDB databases holding user data. Never deleted by the app. */
export const USER_DATABASES = ['eduquest-local', 'eduquest-papercache'] as const;

/** Keys worth a durable copy on the device. */
export const isDurableKey = (k: string) => isAppKey(k) && !isTempKey(k) && k !== DURABLE_INDEX_KEY;
