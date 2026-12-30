/**
 * Which device storage is the student's own data, and which is a cache that
 * can be built again. Names here never include the app version: an update
 * must find the same keys and databases.
 */

/** localStorage keys that belong to the app (user data unless listed below). */
export const isAppKey = (k: string) => /^(eq_|edu_quest_|eduquest_)/.test(k) || k === 'topic_progress';

/**
 * Caches: safe to clear ("Clear temporary cache") and not worth a durable
 * copy. Researched syllabuses are not one: the student's completed topics
 * belong to them (since 1.3.0). Everything else under the app's prefixes is user data and is never
 * removed by the app on its own.
 */
export const TEMP_KEYS = [
  'edu_quest_translations',
  'edu_quest_openrouter_models',
  'edu_quest_gemini_models',
  'edu_quest_provider_models',
  'eq_web_alarm_fired',
  'edu_quest_ai_budget',
  'edu_quest_model_health',
] as const;

export const isTempKey = (k: string) => (TEMP_KEYS as readonly string[]).includes(k);

/** The student's AI keys: secret, so never in the durable copy or a backup (see keyVault.ts). */
export const AI_KEYS_KEY = 'edu_quest_all_keys';
/** The provider and model saved with the keys. */
export const AI_CONFIG_KEY = 'edu_quest_ai_config';
/** Set while the saved AI key has not been checked yet. */
export const CORE_UNVERIFIED_KEY = 'edu_quest_core_unverified';
/** Text of the files attached to custom exams (services/customContext.ts). */
export const CUSTOM_CONTEXT_KEY = 'eq_custom_context_v1';
/** The last Lens session (services/lensSession.ts). */
export const LENS_LAST_KEY = 'eq_lens_last_v1';

/** Bookkeeping of the durable copy itself (not copied). */
export const DURABLE_INDEX_KEY = 'eq_durable_index';
export const SCHEMA_KEY = 'eq_schema_version';

/** IndexedDB databases holding user data. Never deleted by the app. */
export const USER_DATABASES = ['eduquest-local', 'eduquest-papercache'] as const;

/** Keys worth a durable copy on the device. */
export const isDurableKey = (k: string) => isAppKey(k) && !isTempKey(k) && k !== DURABLE_INDEX_KEY && k !== AI_KEYS_KEY;
