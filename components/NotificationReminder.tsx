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
    <div className="bg-gradient-to-r from-amber-500/10 via-orange-500/10 to-amber-500/5 border-2 border-amber-400/40 rounded-3xl p-5 md:p-6 space-y-4 shadow-lg backdrop-blur-sm animate-in slide-in-from-top-4 duration-500">
      
      {/* Top Banner Alert Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-amber-300/30">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-2xl bg-amber-500 text-white shadow-md shadow-amber-500/20 shrink-0">
            <Clock className="w-5 h-5 animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-black text-amber-950 tracking-tight">
                Revision Alert: {staleTopics.length} Topic{staleTopics.length > 1 ? 's' : ''} Need Practice
              </h3>
              <span className="bg-amber-100 text-amber-900 border border-amber-300 px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider">
                &gt; 48 Hours Inactive
              </span>
            </div>
            <p className="text-xs text-amber-800/80 font-medium mt-0.5">
              Spaced repetition prevents memory decay. Quick 3-minute practice restores retention to 100%.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-end sm:self-auto">
          {/* Notification Permission Button */}
          {isNotificationSupported() && (
            notificationPermission === 'granted' ? (
              <button
                onClick={handleTestPush}
                title="Send test browser push notification"
                className="px-3 py-1.5 bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors"
              >
                <BellRing className="w-3.5 h-3.5 text-amber-700" />
                <span>Test Alert</span>
              </button>
            ) : (
              <button
                onClick={handleEnablePush}
                className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors shadow-sm"
              >
                <Bell className="w-3.5 h-3.5" />
                <span>Enable Push Alerts</span>
              </button>
            )
          )}

          <button
            onClick={handleSnooze}
            className="p-1.5 rounded-xl text-amber-700 hover:bg-amber-200/60 transition-colors"
            title="Snooze for 24 hours"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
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
              className="bg-white/90 rounded-2xl p-4 border border-amber-200 shadow-sm flex flex-col justify-between space-y-3 hover:shadow-md transition-all"
            >
              <div>
                <div className="flex items-center justify-between text-[10px] font-bold text-amber-700 uppercase tracking-wider mb-1">
                  <span>{topic.section || 'Syllabus Topic'}</span>
                  <span className="text-rose-600 font-black">{formattedTimeAgo}</span>
                </div>
                <h4 className="font-black text-gray-900 text-sm line-clamp-1">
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
                  <span className="text-[10px] font-bold text-slate-500 shrink-0">
                    {progress.masteryLevel}%
                  </span>
                </div>
              </div>

              <button
                onClick={() => onStartPractice(topic)}
                className="w-full py-2 bg-amber-500 hover:bg-amber-600 active:scale-95 text-white rounded-xl font-black text-xs flex items-center justify-center gap-1.5 transition-all shadow-sm shadow-amber-500/20"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>Review Now</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>

    </div>
  );
};
