import { Topic, TopicProgress, SyllabusData } from '../types';
import { safeGetItem, safeSetItem } from './storageService';

export interface StaleTopicItem {
  topic: Topic;
  progress: TopicProgress;
  hoursSincePractice: number;
  daysSincePractice: number;
  formattedTimeAgo: string;
}

const NOTIFICATION_SNOOZE_KEY = 'edu_quest_reminder_snooze';
const LAST_PUSH_TIME_KEY = 'edu_quest_last_push_notification';
const PUSH_PREFERENCE_KEY = 'edu_quest_push_notifications_enabled';
const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;

/**
 * Finds all topics from the syllabus that were last practiced > 48 hours ago
 */
export function getStaleTopics(
  syllabus: SyllabusData | null,
  topicProgress: TopicProgress[]
): StaleTopicItem[] {
  if (!syllabus || !topicProgress || topicProgress.length === 0) {
    return [];
  }

  const now = Date.now();
  const allTopics: Topic[] = syllabus.sections?.flatMap(s => s.topics || []) || [];
  const staleItems: StaleTopicItem[] = [];

  for (const progress of topicProgress) {
    const timeDiff = now - progress.lastPracticed;
    if (timeDiff >= FORTY_EIGHT_HOURS_MS) {
      const topic = allTopics.find(t => t.id === progress.topicId);
      if (topic) {
        const hours = Math.round(timeDiff / (1000 * 60 * 60));
        const days = Math.floor(hours / 24);
        
        let formattedTimeAgo = '';
        if (days >= 1) {
          formattedTimeAgo = `${days} day${days > 1 ? 's' : ''} ago`;
        } else {
          formattedTimeAgo = `${hours} hours ago`;
        }

        staleItems.push({
          topic,
          progress,
          hoursSincePractice: hours,
          daysSincePractice: days,
          formattedTimeAgo
        });
      }
    }
  }

  // Sort by most stale first
  return staleItems.sort((a, b) => b.hoursSincePractice - a.hoursSincePractice);
}

/**
 * Check if the browser supports Notification API
 */
export function isNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

/**
 * Get current browser notification permission status
 */
export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!isNotificationSupported()) return 'unsupported';
  try {
    return Notification.permission;
  } catch {
    return 'unsupported';
  }
}

/**
 * Request notification permission from user
 */
export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!isNotificationSupported()) return 'unsupported';
  
  try {
    const permission = await Notification.requestPermission();
    if (permission === 'granted') {
      safeSetItem(PUSH_PREFERENCE_KEY, 'true');
    }
    return permission;
  } catch (err) {
    console.warn('[ReminderService] Error requesting notification permission:', err);
    return 'denied';
  }
}

/**
 * Check if push notifications preference is enabled by the user
 */
export function isPushNotificationPreferred(): boolean {
  return safeGetItem(PUSH_PREFERENCE_KEY) === 'true';
}

/**
 * Toggle push notification preference
 */
export function setPushNotificationPreferred(enabled: boolean): void {
  safeSetItem(PUSH_PREFERENCE_KEY, enabled ? 'true' : 'false');
}

/**
 * Check if reminders are currently snoozed
 */
export function isReminderSnoozed(): boolean {
  const snoozeUntil = safeGetItem(NOTIFICATION_SNOOZE_KEY);
  if (!snoozeUntil) return false;
  const timestamp = parseInt(snoozeUntil, 10);
  if (isNaN(timestamp)) return false;
  return Date.now() < timestamp;
}

/**
 * Snooze reminders for a set number of hours
 */
export function snoozeReminders(hours: number = 24): void {
  const snoozeUntil = Date.now() + (hours * 60 * 60 * 1000);
  safeSetItem(NOTIFICATION_SNOOZE_KEY, snoozeUntil.toString());
}

/**
 * Clear snooze
 */
export function clearSnooze(): void {
  safeSetItem(NOTIFICATION_SNOOZE_KEY, '0');
}

/**
 * Trigger a browser desktop/mobile push notification for stale topics
 */
export function triggerBrowserPushNotification(
  staleTopics: StaleTopicItem[],
  force: boolean = false
): boolean {
  if (!isNotificationSupported() || getNotificationPermission() !== 'granted') {
    return false;
  }

  if (staleTopics.length === 0) {
    return false;
  }

  // Throttle automatic notifications so we don't spam (max once every 4 hours unless forced)
  const now = Date.now();
  if (!force) {
    const lastPush = safeGetItem(LAST_PUSH_TIME_KEY);
    if (lastPush) {
      const lastTime = parseInt(lastPush, 10);
      if (!isNaN(lastTime) && (now - lastTime) < (4 * 60 * 60 * 1000)) {
        return false;
      }
    }
  }

  try {
    const topStale = staleTopics[0];
    const otherCount = staleTopics.length - 1;
    
    const title = `📚 EduQuestAI: Revision Reminder!`;
    const body = otherCount > 0
      ? `"${topStale.topic.name}" and ${otherCount} other topic${otherCount > 1 ? 's' : ''} haven't been practiced in over 48 hours. Keep your mastery sharp!`
      : `You haven't practiced "${topStale.topic.name}" in ${topStale.formattedTimeAgo}. A quick 5-question review will prevent memory decay!`;

    const notification = new Notification(title, {
      body,
      icon: '/favicon.ico',
      tag: 'edu-quest-stale-topic-reminder',
      badge: '/favicon.ico',
      requireInteraction: false
    });

    notification.onclick = () => {
      window.focus();
      notification.close();
    };

    safeSetItem(LAST_PUSH_TIME_KEY, now.toString());
    return true;
  } catch (e) {
    console.warn('[ReminderService] Notification constructor failed (possible iframe constraint):', e);
    return false;
  }
}
