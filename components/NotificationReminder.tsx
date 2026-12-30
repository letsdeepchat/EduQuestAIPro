import React, { useState, useEffect } from 'react';
import { Topic, TopicProgress, SyllabusData } from '../types';
import { 
  getStaleTopics, 
  StaleTopicItem, 
  isNotificationSupported, 
  getNotificationPermission, 
  requestNotificationPermission,
  triggerBrowserPushNotification,
  isReminderSnoozed,
  snoozeReminders
} from '../services/reminderService';
import { 
  Bell, 
  BellRing, 
  Clock, 
  ArrowRight, 
  Sparkles, 
  CheckCircle2, 
  X, 
  AlertTriangle,
  RotateCcw,
  Zap,
  Volume2
} from 'lucide-react';

interface NotificationReminderProps {
  syllabus: SyllabusData | null;
  topicProgress: TopicProgress[];
  onStartPractice: (topic: Topic) => void;
}

export const NotificationReminder: React.FC<NotificationReminderProps> = ({
  syllabus,
  topicProgress,
  onStartPractice
}) => {
  const [staleTopics, setStaleTopics] = useState<StaleTopicItem[]>([]);
  const [isDismissed, setIsDismissed] = useState(false);
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | 'unsupported'>('default');
  const [pushStatusMessage, setPushStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    if (isReminderSnoozed()) {
      setIsDismissed(true);
      return;
    }

    const stale = getStaleTopics(syllabus, topicProgress);
    setStaleTopics(stale);
    setNotificationPermission(getNotificationPermission());

    // Automatically trigger push notification if permission is already granted and stale topics exist
    if (stale.length > 0 && getNotificationPermission() === 'granted') {
      triggerBrowserPushNotification(stale, false);
    }
  }, [syllabus, topicProgress]);

  const handleEnablePush = async () => {
    const perm = await requestNotificationPermission();
    setNotificationPermission(perm);
    
    if (perm === 'granted') {
      setPushStatusMessage('🎉 Browser push reminders activated! You will receive nudges for stale topics.');
      if (staleTopics.length > 0) {
        triggerBrowserPushNotification(staleTopics, true);
      }
    } else if (perm === 'denied') {
      setPushStatusMessage('Notifications blocked in browser settings. Please permit notifications to receive reminders.');
    }
    setTimeout(() => setPushStatusMessage(null), 5000);
  };

  const handleTestPush = () => {
    if (staleTopics.length > 0) {
      const sent = triggerBrowserPushNotification(staleTopics, true);
      if (sent) {
        setPushStatusMessage('🔔 Test reminder notification dispatched to your desktop!');
      } else {
        setPushStatusMessage('Could not dispatch notification. Check browser permissions.');
      }
    } else {
      // Create a mock stale topic for test notification
      if (isNotificationSupported() && getNotificationPermission() === 'granted') {
        new Notification('📚 EduQuestAI: Test Revision Reminder', {
          body: 'Your spaced repetition reminders are working perfectly! We will notify you when topics go unpracticed for 48+ hours.',
          icon: '/favicon.ico'
        });
        setPushStatusMessage('🔔 Test notification sent!');
      } else {
        setPushStatusMessage('Please enable browser notifications first.');
      }
    }
    setTimeout(() => setPushStatusMessage(null), 4000);
  };

  const handleSnooze = () => {
    snoozeReminders(24);
    setIsDismissed(true);
  };

  if (isDismissed || staleTopics.length === 0) {
    // Show a compact browser push preference bar if not enabled yet
    if (!isDismissed && isNotificationSupported() && notificationPermission === 'default') {
      return (
        <div className="bg-indigo-900/40 border border-indigo-500/30 rounded-2xl p-3.5 text-white flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-lg bg-indigo-500/20 text-indigo-300">
              <Bell className="w-4 h-4" />
            </div>
            <span>
              <strong>Spaced Repetition:</strong> Enable browser push reminders to get 48-hour revision alerts.
            </span>
          </div>
          <button
            onClick={handleEnablePush}
            className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs whitespace-nowrap transition-colors"
          >
            Enable Reminders
          </button>
        </div>
      );
    }
    return null;
  }

  return (
    <section aria-label="Revision alert" className="space-y-3 rounded-3xl border-2 border-amber-400/40 bg-gradient-to-r from-amber-500/10 via-orange-500/10 to-amber-500/5 p-4 sm:p-6">

      {/* Title and count; the snooze button has its own column */}
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-500 text-white">
          <Clock className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[16px] font-black leading-tight text-amber-950">Revision Alert</h3>
          <p className="mt-0.5 text-[14px] font-semibold leading-snug text-amber-900">
            {staleTopics.length} topic{staleTopics.length > 1 ? 's need' : ' needs'} practice
          </p>
        </div>
        <button
          type="button"
          onClick={handleSnooze}
          aria-label="Snooze for 24 hours"
          title="Snooze for 24 hours"
          className="-mr-2 -mt-1 flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-amber-700 active:bg-amber-200/60"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Status and reminder button: two slots that wrap onto their own rows when space is short */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-amber-300/30 pb-3">
        <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-amber-300 bg-amber-100 px-3 py-1 text-[13px] font-bold text-amber-900">
          48h+ inactive
        </span>
        {isNotificationSupported() && (
          notificationPermission === 'granted' ? (
            <button
              type="button"
              onClick={handleTestPush}
              title="Send a test reminder"
              className="ml-auto flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-amber-300 bg-amber-100 px-4 text-[13px] font-bold text-amber-900 active:bg-amber-200"
            >
              <BellRing className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />Test alert
            </button>
          ) : (
            <button
              type="button"
              onClick={handleEnablePush}
              className="ml-auto flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#B45309] px-4 text-[13px] font-bold text-white active:bg-[#92400E]"
            >
              <Bell className="h-4 w-4 shrink-0" aria-hidden="true" />Enable alerts
            </button>
          )
        )}
      </div>

      {/* Push Status Toast Feedback */}
      {pushStatusMessage && (
        <div className="p-2.5 bg-amber-100/90 text-amber-950 border border-amber-300 rounded-xl text-xs font-bold flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
          <span>{pushStatusMessage}</span>
        </div>
      )}

      {/* Stale Topics Grid (Top 3) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {staleTopics.slice(0, 3).map(({ topic, progress, formattedTimeAgo }) => {
          return (
            <div 
              key={topic.id} 
              className="flex min-w-0 flex-col justify-between space-y-3 rounded-2xl border border-amber-200 bg-white/90 p-4 shadow-sm"
            >
              <div className="min-w-0">
                <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px] font-bold text-amber-700">
                  <span className="min-w-0 truncate">{topic.section || 'Syllabus topic'}</span>
                  <span className="shrink-0 whitespace-nowrap text-rose-600">{formattedTimeAgo}</span>
                </div>
                <h4 className="line-clamp-2 break-words text-[15px] font-bold leading-snug text-gray-900">
                  {topic.name}
                </h4>
                <div className="flex items-center gap-2 mt-2">
                  <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                    <div 
                      className={`h-full rounded-full ${
                        progress.masteryLevel >= 70 ? 'bg-amber-500' : 'bg-rose-500'
                      }`} 
                      style={{ width: `${progress.masteryLevel}%` }}
                    ></div>
                  </div>
                  <span className="text-[13px] font-bold text-slate-500 shrink-0">
                    {progress.masteryLevel}%
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onStartPractice(topic)}
                className="flex min-h-12 w-full items-center justify-center gap-1.5 rounded-xl bg-[#B45309] text-[14px] font-bold text-white active:bg-[#92400E]"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>Review Now</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>

    </section>
  );
};
