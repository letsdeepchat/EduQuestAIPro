import React, { useState, useMemo } from 'react';
import { 
  ResponsiveContainer, 
  AreaChart, 
  Area, 
  LineChart, 
  Line, 
  BarChart,
  Bar,
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ReferenceLine,
  Legend
} from 'recharts';
import { SyllabusData, TopicProgress, AttemptRecord } from '../types';
import { loadAttemptHistoryFromStorage } from '../services/storageService';
import { 
  TrendingUp, 
  TrendingDown, 
  Award, 
  Layers, 
  Calendar, 
  Target, 
  Zap, 
  BarChart3, 
  CheckCircle2, 
  BookOpen 
} from 'lucide-react';

interface MasteryProgressChartProps {
  syllabus: SyllabusData | null;
  topicProgress: TopicProgress[];
}

export interface ChartDataPoint {
  id: string;
  attemptNum: string;
  date: string;
  dateTime: string;
  score?: number;
  total?: number;
  accuracy: number;
  mastery: number;
  topic: string;
  subject: string;
}

const SUBJECT_COLORS = [
  { stroke: '#6366F1', fill: 'rgba(99, 102, 241, 0.2)', name: 'indigo' },
  { stroke: '#EC4899', fill: 'rgba(236, 72, 153, 0.2)', name: 'pink' },
  { stroke: '#10B981', fill: 'rgba(16, 185, 129, 0.2)', name: 'emerald' },
  { stroke: '#F59E0B', fill: 'rgba(245, 158, 11, 0.2)', name: 'amber' },
  { stroke: '#8B5CF6', fill: 'rgba(139, 92, 246, 0.2)', name: 'purple' },
  { stroke: '#06B6D4', fill: 'rgba(6, 182, 212, 0.2)', name: 'cyan' },
];

export const MasteryProgressChart: React.FC<MasteryProgressChartProps> = ({
  syllabus,
  topicProgress
}) => {
  const [selectedSubject, setSelectedSubject] = useState<string>('all');
  const [chartType, setChartType] = useState<'area' | 'bar'>('area');

  // Load history of attempts
  const attemptsHistory = useMemo(() => {
    const raw = loadAttemptHistoryFromStorage();
    // Sort chronologically (oldest first for time plotting)
    return [...raw].sort((a, b) => a.timestamp - b.timestamp);
  }, [topicProgress]);

  // Extract distinct sections / subjects from syllabus
  const subjects = useMemo(() => {
    if (!syllabus?.sections) return [];
    return syllabus.sections.map((s, idx) => ({
      name: s.name,
      color: SUBJECT_COLORS[idx % SUBJECT_COLORS.length]
    }));
  }, [syllabus]);

  // Generate chart data series
  const chartData = useMemo<ChartDataPoint[]>(() => {
    if (attemptsHistory.length === 0 && topicProgress.length === 0) {
      return [];
    }

    // If we have actual attempt records
    if (attemptsHistory.length > 0) {
      // Map attempts to chronological data points
      const points: ChartDataPoint[] = attemptsHistory.map((att, idx) => {
        const dateObj = new Date(att.timestamp);
        const dateFormatted = `${dateObj.getMonth() + 1}/${dateObj.getDate()}`;
        const timeFormatted = dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

        return {
          id: att.id,
          attemptNum: `Session ${idx + 1}`,
          date: dateFormatted,
          dateTime: `${dateFormatted} ${timeFormatted}`,
          score: att.score,
          total: att.total,
          accuracy: att.percentage,
          mastery: att.percentage,
          topic: att.topicName || 'Practice Quiz',
          subject: att.subject || att.section || 'General'
        };
      });

      return points.filter(p => selectedSubject === 'all' || p.subject === selectedSubject);
    }

    // Fallback: Map topicProgress items as baseline data points
    const fallbackPoints: ChartDataPoint[] = topicProgress.map((tp, idx) => {
      const topic = syllabus?.sections?.flatMap(s => s.topics)?.find(t => t.id === tp.topicId);
      const section = syllabus?.sections?.find(s => s.topics?.some(t => t.id === tp.topicId))?.name || 'General';
      const dateObj = new Date(tp.lastPracticed);
      const dateFormatted = `${dateObj.getMonth() + 1}/${dateObj.getDate()}`;

      return {
        id: tp.topicId,
        attemptNum: `Topic ${idx + 1}`,
        date: dateFormatted,
        dateTime: `${dateFormatted}`,
        mastery: tp.masteryLevel,
        accuracy: tp.masteryLevel,
        topic: topic?.name || 'Topic Practice',
        subject: section
      };
    });

    return fallbackPoints.filter(p => selectedSubject === 'all' || p.subject === selectedSubject);
  }, [attemptsHistory, topicProgress, selectedSubject, syllabus]);

  // Subject-wise aggregate stats
  const subjectAggregates = useMemo(() => {
    if (!syllabus?.sections) return [];

    return syllabus.sections.map(section => {
      const sectionTopics = section.topics.map(t => t.id);
      const relevantProgress = topicProgress.filter(tp => sectionTopics.includes(tp.topicId));
      
      const relevantAttempts = attemptsHistory.filter(att => 
        (att.subject === section.name || att.section === section.name) ||
        (att.topicId && sectionTopics.includes(att.topicId))
      );

      const avgMastery = relevantProgress.length > 0
        ? Math.round(relevantProgress.reduce((sum, p) => sum + p.masteryLevel, 0) / relevantProgress.length)
        : (relevantAttempts.length > 0 
            ? Math.round(relevantAttempts.reduce((sum, a) => sum + a.percentage, 0) / relevantAttempts.length)
            : 0);

      const totalAttempts = relevantProgress.reduce((sum, p) => sum + p.attempts, 0) + relevantAttempts.length;

      return {
        name: section.name,
        avgMastery,
        practicedTopics: relevantProgress.length,
        totalTopics: section.topics.length,
        attemptsCount: totalAttempts
      };
    });
  }, [syllabus, topicProgress, attemptsHistory]);

  // Overall metric summaries
  const summaryStats = useMemo(() => {
    const totalSessions = attemptsHistory.length || topicProgress.reduce((sum, p) => sum + p.attempts, 0);
    
    let currentAvg = 0;
    if (chartData.length > 0) {
      let sumTotal = 0;
      for (const d of chartData) {
        sumTotal += d.mastery;
      }
      currentAvg = Math.round(sumTotal / chartData.length);
    } else if (topicProgress.length > 0) {
      let sumProg = 0;
      for (const p of topicProgress) {
        sumProg += p.masteryLevel;
      }
      currentAvg = Math.round(sumProg / topicProgress.length);
    }

    // Calculate growth delta between first half and second half of history
    let growthDelta = 0;
    if (chartData.length >= 2) {
      const firstScore = chartData[0].mastery;
      const lastScore = chartData[chartData.length - 1].mastery;
      growthDelta = lastScore - firstScore;
    }

    // Find strongest subject
    let topSubject = 'Overall';
    let highestMastery = -1;
    subjectAggregates.forEach(s => {
      if (s.avgMastery > highestMastery) {
        highestMastery = s.avgMastery;
        topSubject = s.name;
      }
    });

    return {
      totalSessions,
      currentAvg,
      growthDelta,
      topSubject: highestMastery > 0 ? topSubject : 'Getting Started'
    };
  }, [chartData, attemptsHistory, topicProgress, subjectAggregates]);

  // Custom Tooltip Renderer
  const CustomTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      const data = payload[0].payload;
      return (
        <div className="bg-slate-900/95 border border-slate-700/80 rounded-2xl p-3.5 shadow-2xl backdrop-blur-md text-white text-xs space-y-1.5 min-w-[200px]">
          <div className="flex items-center justify-between text-indigo-300 font-bold border-b border-slate-800 pb-1">
            <span>{data.attemptNum}</span>
            <span className="text-[13px] text-slate-400 font-medium">{data.dateTime}</span>
          </div>
          <div className="font-black text-sm text-white">{data.topic}</div>
          <div className="text-slate-400 text-[13px]">Subject: <span className="text-indigo-200 font-semibold">{data.subject}</span></div>
          <div className="flex items-center justify-between pt-1">
            <span className="text-slate-300">Mastery / Score:</span>
            <span className="font-black text-emerald-400 text-sm">{data.mastery || data.accuracy}%</span>
          </div>
          {data.total && (
            <div className="text-[13px] text-slate-400 text-right">
              {data.score} of {data.total} Marks
            </div>
          )}
        </div>
      );
    }
    return null;
  };

  return (
    <div className="bg-white rounded-[3rem] p-6 md:p-10 border border-gray-200/80 shadow-xl space-y-8 animate-in fade-in duration-500 relative overflow-hidden">
      
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 pb-6 border-b border-gray-100">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-100 text-[13px] font-black uppercase tracking-wider">
            <TrendingUp className="w-3.5 h-3.5" />
            <span>Growth Analytics Engine</span>
          </div>
          <h2 className="text-3xl font-black text-gray-900 tracking-tight">
            Subject Mastery Over Time
          </h2>
          <p className="text-xs text-gray-500 font-medium">
            Continuous performance tracking across test sessions and study modules.
          </p>
        </div>

        {/* Action Toggle and Subject Filter */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Chart type toggle */}
          <div className="bg-slate-100 p-1 rounded-2xl flex items-center border border-slate-200/60">
            <button
              onClick={() => setChartType('area')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                chartType === 'area'
                  ? 'bg-white text-indigo-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5" />
              <span>Trend Curve</span>
            </button>
            <button
              onClick={() => setChartType('bar')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                chartType === 'bar'
                  ? 'bg-white text-indigo-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Subject Bars</span>
            </button>
          </div>
        </div>
      </div>

      {/* 4 Summary Stat Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        
        {/* Metric 1: Current Avg Mastery */}
        <div className="bg-slate-50 border border-slate-200/60 p-5 rounded-2xl space-y-1.5">
          <span className="text-[13px] font-black uppercase tracking-wider text-slate-400 block">
            Average Mastery
          </span>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-black text-gray-900">{summaryStats.currentAvg}%</span>
          </div>
          <p className="text-[13px] font-bold text-indigo-600">Across practiced topics</p>
        </div>

        {/* Metric 2: Growth Trajectory */}
        <div className="bg-slate-50 border border-slate-200/60 p-5 rounded-2xl space-y-1.5">
          <span className="text-[13px] font-black uppercase tracking-wider text-slate-400 block">
            Growth Trajectory
          </span>
          <div className="flex items-center gap-1.5">
            {summaryStats.growthDelta > 0 ? (
              <>
                <TrendingUp className="w-5 h-5 text-emerald-600" />
                <span className="text-3xl font-black text-emerald-600">+{summaryStats.growthDelta}%</span>
              </>
            ) : summaryStats.growthDelta < 0 ? (
              <>
                <TrendingDown className="w-5 h-5 text-rose-600" />
                <span className="text-3xl font-black text-rose-600">{summaryStats.growthDelta}%</span>
              </>
            ) : (
              <span className="text-3xl font-black text-slate-700">Baseline</span>
            )}
          </div>
          <p className="text-[13px] font-bold text-slate-500">From initial session</p>
        </div>

        {/* Metric 3: Total Sessions */}
        <div className="bg-slate-50 border border-slate-200/60 p-5 rounded-2xl space-y-1.5">
          <span className="text-[13px] font-black uppercase tracking-wider text-slate-400 block">
            Practice Sessions
          </span>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-black text-gray-900">{summaryStats.totalSessions}</span>
            <span className="text-xs text-slate-400 font-bold">completed</span>
          </div>
          <p className="text-[13px] font-bold text-slate-500">Adaptive tests & drills</p>
        </div>

        {/* Metric 4: Strongest Subject */}
        <div className="bg-slate-50 border border-slate-200/60 p-5 rounded-2xl space-y-1.5">
          <span className="text-[13px] font-black uppercase tracking-wider text-slate-400 block">
            Leading Subject
          </span>
          <div className="text-xl font-black text-indigo-700 truncate" title={summaryStats.topSubject}>
            {summaryStats.topSubject}
          </div>
          <p className="text-[13px] font-bold text-emerald-600 flex items-center gap-1">
            <Award className="w-3 h-3" />
            <span>Highest Proficiency</span>
          </p>
        </div>

      </div>

      {/* Subject Filter Tab Selector */}
      {subjects.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-xs font-bold text-slate-400 mr-1">Subject Filter:</span>
          
          <button
            onClick={() => setSelectedSubject('all')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all ${
              selectedSubject === 'all'
                ? 'bg-slate-900 text-white shadow-md'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            All Subjects
          </button>

          {subjects.map(sub => (
            <button
              key={sub.name}
              onClick={() => setSelectedSubject(sub.name)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                selectedSubject === sub.name
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-200'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <span>{sub.name}</span>
            </button>
          ))}
        </div>
      )}

      {/* Recharts Visualization Container */}
      <div className="w-full h-80 pt-2">
        {chartData.length === 0 ? (
          <div className="w-full h-full flex flex-col items-center justify-center border-2 border-dashed border-slate-200 rounded-3xl p-8 text-center space-y-3 bg-slate-50/50">
            <BookOpen className="w-10 h-10 text-indigo-400 animate-bounce" />
            <h4 className="text-base font-black text-gray-900">Start Practicing to Plot Your Growth!</h4>
            <p className="text-xs text-gray-500 max-w-md">
              Complete quiz sessions or chapter drills. Your mastery trends, speed, and accuracy curves will automatically plot here in real-time.
            </p>
          </div>
        ) : chartType === 'area' ? (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
              <defs>
                <linearGradient id="masteryGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#6366F1" stopOpacity={0.4} />
                  <stop offset="95%" stopColor="#6366F1" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" vertical={false} />
              <XAxis 
                dataKey="date" 
                tick={{ fontSize: 11, fill: '#94A3B8', fontWeight: 600 }}
                axisLine={{ stroke: '#E2E8F0' }}
                tickLine={false}
              />
              <YAxis 
                domain={[0, 100]} 
                unit="%" 
                tick={{ fontSize: 11, fill: '#94A3B8', fontWeight: 600 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip content={<CustomTooltip />} />
              <ReferenceLine 
                y={80} 
                stroke="#10B981" 
                strokeDasharray="4 4" 
                label={{ value: 'Mastery Benchmark (80%)', fill: '#10B981', fontSize: 10, position: 'insideTopRight' }} 
              />
              <Area
                type="monotone"
                dataKey="mastery"
                stroke="#4F46E5"
                strokeWidth={3}
                fillOpacity={1}
                fill="url(#masteryGradient)"
                dot={{ stroke: '#4F46E5', strokeWidth: 2, fill: '#FFFFFF', r: 4 }}
                activeDot={{ r: 6, fill: '#4F46E5', stroke: '#FFFFFF', strokeWidth: 2 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={subjectAggregates} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" vertical={false} />
              <XAxis 
                dataKey="name" 
                tick={{ fontSize: 11, fill: '#94A3B8', fontWeight: 600 }}
                axisLine={{ stroke: '#E2E8F0' }}
                tickLine={false}
              />
              <YAxis 
                domain={[0, 100]} 
                unit="%" 
                tick={{ fontSize: 11, fill: '#94A3B8', fontWeight: 600 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip 
                formatter={(value: any) => [`${value}%`, 'Average Mastery']}
                contentStyle={{ backgroundColor: '#0F172A', borderRadius: '1rem', border: '1px solid #334155', color: '#FFF', fontSize: '12px' }}
              />
              <ReferenceLine y={80} stroke="#10B981" strokeDasharray="4 4" />
              <Bar 
                dataKey="avgMastery" 
                fill="#6366F1" 
                radius={[12, 12, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Subject Breakdown Progress Bars */}
      {subjectAggregates.length > 0 && (
        <div className="pt-4 border-t border-gray-100 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-black uppercase tracking-wider text-slate-400">
              Subject Mastery Index
            </span>
            <span className="text-[13px] font-bold text-slate-500">
              {subjectAggregates.filter(s => s.avgMastery >= 80).length} of {subjectAggregates.length} Subjects Mastered
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {subjectAggregates.map(sub => (
              <div 
                key={sub.name}
                onClick={() => setSelectedSubject(sub.name)}
                className={`p-4 rounded-2xl border transition-all cursor-pointer ${
                  selectedSubject === sub.name
                    ? 'border-indigo-500 bg-indigo-50/40 shadow-sm'
                    : 'border-slate-100 bg-slate-50/60 hover:bg-slate-100/80'
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="font-bold text-xs text-gray-900 truncate" title={sub.name}>{sub.name}</span>
                  <span className={`text-xs font-black ${
                    sub.avgMastery >= 80 ? 'text-emerald-600' : sub.avgMastery >= 50 ? 'text-indigo-600' : 'text-slate-500'
                  }`}>
                    {sub.avgMastery}%
                  </span>
                </div>
                <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                  <div 
                    className={`h-full rounded-full transition-all duration-700 ${
                      sub.avgMastery >= 80 ? 'bg-emerald-500' : sub.avgMastery >= 50 ? 'bg-indigo-600' : 'bg-slate-400'
                    }`} 
                    style={{ width: `${sub.avgMastery}%` }}
                  ></div>
                </div>
                <div className="flex items-center justify-between text-[13px] text-slate-400 font-medium mt-1.5">
                  <span>{sub.practicedTopics}/{sub.totalTopics} Chapters</span>
                  <span>{sub.attemptsCount} Attempts</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

    </div>
  );
};
