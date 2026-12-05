import { useEffect, useReducer, useState } from 'react';
import type { Question, UserPreferences } from '../../types';
import { TRANSLATE_BATCH, translateQuestions, translated } from '../../services/translate';

/**
 * The question on screen in the language the student picked mid-test. The
 * question and the next few are translated in one request and cached, so
 * moving on is instant and nothing is translated twice.
 */
export function useTranslatedQuestion(prefs: UserPreferences, question: Question | undefined, upcoming: Question[], lang: string) {
  const active = !!lang && lang !== (prefs.language || 'English');
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!active || !question) return;
    setError(null);
    // One request per batch: ask again only when this question, or one of the next three, isn't ready.
    if (translated(question, lang) && upcoming.slice(0, 3).every(q => translated(q, lang))) return;
    const todo = [question, ...upcoming].filter(q => !translated(q, lang)).slice(0, TRANSLATE_BATCH);
    if (!todo.length) return;
    let live = true;
    translateQuestions(prefs, todo, lang).then(
      () => { if (live) bump(); },
      () => { if (live) setError(`Couldn't translate into ${lang} right now; showing the original.`); },
    );
    return () => { live = false; };
  }, [active, lang, question?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = active && question ? translated(question, lang) : null;
  return { question: shown || question, translating: active && !!question && !shown && !error, error: active ? error : null };
}
