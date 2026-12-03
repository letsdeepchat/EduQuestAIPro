import { Question } from '../../types';
import { PlanSection } from '../../services/examPlan';

export interface PaperEntry {
  question: Question;
  /** Fixed 1-based number on the paper, from the section's planned size. */
  number: number;
  section: string;
}

export interface PaperSection extends PlanSection {
  /** Number before this section's first question. */
  offset: number;
  questions: Question[];
}

export interface PaperLayout {
  sections: PaperSection[];
  /** Written questions in paper order (section by section). */
  entries: PaperEntry[];
  /** Planned total, so numbers never move while questions are still arriving. */
  total: number;
}

/**
 * Places questions on the paper by section. Each section owns a fixed range of
 * numbers (its planned size), so a batch for section 3 arriving before one for
 * section 1 never renumbers anything the student has seen.
 */
export const layoutPaper = (plan: PlanSection[], questions: Question[]): PaperLayout => {
  const bySection = new Map<string, Question[]>();
  for (const q of questions) {
    const key = q.section ?? '';
    if (!bySection.has(key)) bySection.set(key, []);
    bySection.get(key)!.push(q);
  }
  const names = new Set(plan.map(s => s.name));
  const extra = [...bySection.keys()].filter(k => !names.has(k)).map(name => ({ name, planned: bySection.get(name)!.length }));

  let offset = 0;
  const sections: PaperSection[] = [...plan, ...extra].map(s => {
    const qs = bySection.get(s.name) || [];
    const planned = Math.max(s.planned, qs.length);
    const out = { ...s, planned, offset, questions: qs };
    offset += planned;
    return out;
  });
  const entries = sections.flatMap(s => s.questions.map((question, i) => ({ question, number: s.offset + i + 1, section: s.name })));
  return { sections, entries, total: offset };
};
