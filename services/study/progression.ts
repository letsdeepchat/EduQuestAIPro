/**
 * Which topic to practise next, from the student's own syllabus:
 *
 * - topics already completed (green, 80% or more) are skipped;
 * - the first topic in syllabus order that is untouched or not yet completed
 *   comes next;
 * - completed topics come back only when every topic is completed, or when the
 *   student picks revision.
 *
 * Progress belongs to an exam and a topic name. The AI's topic ids (s1-t1...)
 * repeat between exams and change when a syllabus is researched again, so an
 * id alone could show another topic as completed. Older records have only an
 * id; upgradeProgress() names them from the attempt history.
 */
import type { AttemptRecord, SyllabusData, Topic, TopicProgress } from '../../types';
import type { StudySlot } from './timetable';

/** From this mastery on a topic counts as completed (shown in green). */
export const COMPLETED_AT = 80;

const norm = (s?: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();

/** One record per exam and topic; the id stands in when a record has no name. */
export const progressKey = (p: Pick<TopicProgress, 'topicId' | 'topicName' | 'examType'>) =>
  p.topicName ? `${norm(p.examType)}|${norm(p.topicName)}` : `#${p.topicId}`;

/** Two records of the same topic: the best mastery, the latest practice, never a lost attempt. */
export const joinProgress = (a: TopicProgress, b: TopicProgress): TopicProgress => {
  const newer = b.lastPracticed > a.lastPracticed ? b : a;
  return {
    ...newer,
    masteryLevel: Math.max(a.masteryLevel, b.masteryLevel),
    lastPracticed: Math.max(a.lastPracticed, b.lastPracticed),
    attempts: Math.max(a.attempts, b.attempts),
  };
};

/**
 * Gives older records (id only) the topic name and exam found in the attempt
 * history. An id practised in several exams becomes one record per exam.
 * Records the history knows nothing about stay as they are. Idempotent.
 */
export function upgradeProgress(progress: TopicProgress[], attempts: AttemptRecord[]): TopicProgress[] {
  const out = new Map<string, TopicProgress>();
  const add = (p: TopicProgress) => {
    const k = progressKey(p);
    const cur = out.get(k);
    out.set(k, cur ? joinProgress(cur, p) : p);
  };
  progress.filter(p => p.topicName).forEach(add);
  const named = new Set(progress.filter(p => p.topicName).map(p => p.topicId));
  for (const p of progress.filter(x => !x.topicName)) {
    const known = attempts.filter(a => a.topicId === p.topicId && a.topicName);
    if (!known.length) {
      if (!named.has(p.topicId)) add(p); // a named record already says which topic this id was
      continue;
    }
    if (known.every(a => norm(a.topicName) === norm(known[0].topicName) && norm(a.examType) === norm(known[0].examType))) {
      add({ ...p, topicName: known[0].topicName, ...(known[0].examType ? { examType: known[0].examType } : {}) });
      continue;
    }
    for (const a of known) {
      add({
        topicId: p.topicId, topicName: a.topicName, ...(a.examType ? { examType: a.examType } : {}),
        masteryLevel: Math.max(0, Math.min(100, Math.round(a.percentage) || 0)),
        lastPracticed: a.timestamp,
        attempts: known.filter(x => norm(x.topicName) === norm(a.topicName) && norm(x.examType) === norm(a.examType)).length,
      });
    }
  }
  return [...out.values()];
}

export const syllabusTopics = (syllabus: SyllabusData | null | undefined): Topic[] =>
  (syllabus?.sections || []).flatMap(s => (s.topics || []).map(t => (t.section ? t : { ...t, section: s.name })));

/** The record of one topic of this exam, if it was ever practised. */
export function progressOf(topic: Pick<Topic, 'id' | 'name'>, progress: TopicProgress[], examType?: string): TopicProgress | undefined {
  const sameExam = (p: TopicProgress) => !p.examType || !examType || norm(p.examType) === norm(examType);
  return progress.find(p => p.topicName && norm(p.topicName) === norm(topic.name) && sameExam(p))
    || progress.find(p => !p.topicName && p.topicId === topic.id);
}

/** Progress of this syllabus only, under its current topic ids (what the screens show). */
export function syllabusProgress(syllabus: SyllabusData | null | undefined, progress: TopicProgress[], examType?: string): TopicProgress[] {
  return syllabusTopics(syllabus).flatMap(t => {
    const p = progressOf(t, progress, examType);
    return p ? [{ ...p, topicId: t.id }] : [];
  });
}

/** Adds one finished session to the records. */
export function recordTopicResult(progress: TopicProgress[], topic: Pick<Topic, 'id' | 'name'>, examType: string | undefined, percentage: number, now = Date.now()): TopicProgress[] {
  const prev = progressOf(topic, progress, examType);
  const next: TopicProgress = {
    topicId: topic.id, topicName: topic.name, ...(examType ? { examType } : {}),
    lastPracticed: now,
    masteryLevel: prev ? Math.max(prev.masteryLevel, percentage) : percentage,
    attempts: (prev?.attempts || 0) + 1,
  };
  return [...progress.filter(p => p !== prev && progressKey(p) !== progressKey(next)), next];
}

/** Topics still to complete, in syllabus order. */
export const openTopics = (syllabus: SyllabusData, progress: TopicProgress[], examType?: string): Topic[] =>
  syllabusTopics(syllabus).filter(t => (progressOf(t, progress, examType)?.masteryLevel || 0) < COMPLETED_AT);

/** Every topic in the order it will come up: open ones first, then completed ones, longest unpractised first. */
export function practiceOrder(syllabus: SyllabusData, progress: TopicProgress[], examType?: string): Topic[] {
  const open = openTopics(syllabus, progress, examType);
  const done = syllabusTopics(syllabus)
    .filter(t => !open.some(o => o.id === t.id))
    .sort((a, b) => (progressOf(a, progress, examType)?.lastPracticed || 0) - (progressOf(b, progress, examType)?.lastPracticed || 0));
  return [...open, ...done];
}

/** What a timetable slot names: its syllabus topic, a whole section, or its own words. */
export function slotTopic(slot: StudySlot, syllabus: SyllabusData): Topic {
  const want = norm(slot.topic) || norm(slot.topicId);
  const sections = syllabus.sections || [];
  const topics = syllabusTopics(syllabus);
  // The name first: ids change when the syllabus is researched again.
  const topic = topics.find(t => norm(t.name) === want) || topics.find(t => t.id === slot.topicId);
  if (topic) return topic;
  const sec = sectionOf(slot, syllabus)
    || (want ? sections.find(s => norm(s.name).includes(want) || want.includes(norm(s.name))) : undefined);
  if (sec) return { id: `section-${sec.name}`, name: sec.name, description: `Mixed practice across ${sec.name}`, section: sec.name };
  return { id: `slot-${slot.id}`, name: slot.topic, description: `Scheduled practice: ${slot.topic}`, section: slot.section || slot.topic };
}

const sectionOf = (slot: StudySlot, syllabus: SyllabusData) =>
  (syllabus.sections || []).find(s => !!norm(s.name) && norm(s.name) === norm(slot.section || slot.topic));

/**
 * The topics a practice alarm may open, best first:
 *  - an alarm set for one topic opens it until it is completed;
 *  - an alarm set for a section takes the section's open topics in order;
 *  - then, and for "Next topic" alarms, the first open topic of the syllabus;
 *  - completed topics only when nothing is open any more.
 */
export function slotQueue(slot: StudySlot, syllabus: SyllabusData, progress: TopicProgress[], examType?: string): Topic[] {
  const order = practiceOrder(syllabus, progress, examType);
  if (slot.auto && order.length) return order;
  const own = slotTopic(slot, syllabus);
  if (!order.length) return [own];
  const open = openTopics(syllabus, progress, examType);
  let first: Topic[] = [];
  if (own.id.startsWith('section-')) first = open.filter(t => norm(t.section) === norm(own.section));
  else if ((progressOf(own, progress, examType)?.masteryLevel || 0) < COMPLETED_AT) first = [own];
  return [...first, ...order.filter(t => !first.some(f => f.id === t.id))];
}
