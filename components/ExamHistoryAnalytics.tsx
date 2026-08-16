import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer, 
  AreaChart, 
  Area, 
  PieChart, 
  Pie, 
  Cell 
} from 'recharts';
import { 
  Brain, 
  CheckCircle2, 
  Clock, 
  Flame, 
  History, 
  Layers, 
  Sparkles, 
  TrendingUp, 
  XCircle,
  FileText,
  Trash2,
  Eye,
  Key,
  Award
} from 'lucide-react';
import { StoredExamPaper, UserProfile } from '../firebase';
import { formatTime } from '../services/scoringUtils';

interface ExamHistoryAnalyticsProps {
  user: UserProfile | null;
  history: StoredExamPaper[];
  onReviewExam: (paper: StoredExamPaper) => void;
  onDeleteExam?: (paperId: string) => void;
  onTakeExamAgain?: (paper: StoredExamPaper) => void;
}

const COLORS = ['#6366F1', '#EC4899', '#10B981', '#F59E0B', '#8B5CF6', '#3B82F6'];

export const ExamHistoryAnalytics: React.FC<ExamHistoryAnalyticsProps> = ({
  user,
  history,
  onReviewExam,
  onDeleteExam,
  onTakeExamAgain
}) => {
  // Aggregate Metrics
  const totalExams = history.length;
  const totalQuestions = history.reduce((sum, h) => sum + (h.total || 0), 0);
  const totalCorrect = history.reduce((sum, h) => sum + (h.score || 0), 0);
  const averageAccuracy = totalExams > 0 ? Math.round(history.reduce((sum, h) => sum + (h.accuracy || 0), 0) / totalExams) : 0;
  const totalTimeSeconds = history.reduce((sum, h) => sum + (h.timeSpentSeconds || 0), 0);
  const bestScore = totalExams > 0 ? Math.max(...history.map(h => h.accuracy)) : 0;

  // Chronological Growth Trend Data (Reversed to chronological)
  const timelineData = [...history].reverse().map((h, idx) => ({
    attempt: `#${idx + 1}`,
    title: h.topicName || `${h.examType} Test`,
    accuracy: Math.round(h.accuracy),
    score: `${h.score}/${h.total}`,
    date: new Date(h.createdAt || Date.now()).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  }));

  // Subject / Topic Breakdown
  const subjectMap = new Map<string, { total: number; score: number; count: number }>();
  history.forEach(h => {
    const key = h.subject || h.section || h.examType || 'General';
    const curr = subjectMap.get(key) || { total: 0, score: 0, count: 0 };
    curr.total += h.total || 0;
    curr.score += h.score || 0;
    curr.count += 1;
    subjectMap.set(key, curr);
  });

  const subjectData = Array.from(subjectMap.entries()).map(([name, data]) => ({
    name,
    accuracy: data.total > 0 ? Math.round((data.score / data.total) * 100) : 0,
    tests: data.count
  }));

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      {/* Header & API Key Identity Badge */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-[2.5rem] p-8 text-white border border-indigo-900/50 shadow-2xl relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none"></div>
        <div className="relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/20 border border-indigo-400/30 text-indigo-300 text-xs font-black uppercase tracking-wider">
              <History className="w-3.5 h-3.5" />
              <span>Exam Papers & Performance Hub</span>
            </div>
            <h2 className="text-3xl md:text-4xl font-black tracking-tight text-white">
              {user ? `${user.displayName}'s Analytics` : 'Exam Paper History & Analytics'}
            </h2>
            <p className="text-indigo-200 text-sm font-medium">
              Every attempted exam paper is securely preserved in Firebase Firestore with deep conceptual analytics.
            </p>
          </div>

          {user && (
            <div className="bg-white/10 backdrop-blur-md border border-white/15 p-4 rounded-2xl flex flex-col gap-1.5 shrink-0 max-w-sm">
              <div className="flex items-center gap-2 text-indigo-300 text-xs font-black uppercase tracking-wider">
                <Key className="w-3.5 h-3.5 text-amber-400" />
                <span>Auto-Assigned Exam API Key</span>
              </div>
              <div className="font-mono text-sm font-bold text-amber-300 bg-black/40 px-3 py-1.5 rounded-lg border border-amber-500/20 select-all truncate">
                {user.apiKey}
              </div>
              <span className="text-[10px] text-gray-400">Authenticated via {user.email}</span>
            </div>
          )}
        </div>
      </div>

      {/* KPI Overview Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-sm flex flex-col justify-between hover:shadow-md transition-shadow">
          <div className="flex items-center justify-between text-gray-400 mb-2">
            <span className="text-xs font-black uppercase tracking-wider">Total Papers</span>
            <div className="w-8 h-8 rounded-xl bg-indigo-50 flex items-center justify-center text-indigo-600">
              <FileText className="w-4 h-4" />
            </div>
          </div>
          <div>
            <div className="text-3xl font-black text-gray-900">{totalExams}</div>
            <span className="text-xs text-gray-500 font-bold">{totalQuestions} questions practiced</span>
          </div>
        </div>

        <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-sm flex flex-col justify-between hover:shadow-md transition-shadow">
          <div className="flex items-center justify-between text-gray-400 mb-2">
            <span className="text-xs font-black uppercase tracking-wider">Avg. Accuracy</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 flex items-center justify-center text-emerald-600">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div>
            <div className="text-3xl font-black text-emerald-600">{averageAccuracy}%</div>
            <span className="text-xs text-gray-500 font-bold">{totalCorrect} correct answers</span>
          </div>
        </div>

        <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-sm flex flex-col justify-between hover:shadow-md transition-shadow">
          <div className="flex items-center justify-between text-gray-400 mb-2">
            <span className="text-xs font-black uppercase tracking-wider">Peak Score</span>
            <div className="w-8 h-8 rounded-xl bg-amber-50 flex items-center justify-center text-amber-600">
              <Award className="w-4 h-4" />
            </div>
          </div>
          <div>
            <div className="text-3xl font-black text-amber-600">{bestScore}%</div>
            <span className="text-xs text-gray-500 font-bold">Personal best benchmark</span>
          </div>
        </div>

        <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-sm flex flex-col justify-between hover:shadow-md transition-shadow">
          <div className="flex items-center justify-between text-gray-400 mb-2">
            <span className="text-xs font-black uppercase tracking-wider">Time Invested</span>
            <div className="w-8 h-8 rounded-xl bg-purple-50 flex items-center justify-center text-purple-600">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div>
            <div className="text-3xl font-black text-purple-600">{formatTime(totalTimeSeconds)}</div>
            <span className="text-xs text-gray-500 font-bold">Active assessment time</span>
          </div>
        </div>
      </div>

      {/* Analytics Visualizations */}
      {history.length > 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {/* Performance Timeline Curve */}
          <div className="bg-white p-8 rounded-[2.5rem] border border-gray-100 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-black text-gray-900 tracking-tight">Accuracy Progression Curve</h3>
                <p className="text-xs text-gray-500 font-bold">Chronological scoring percentage across exam papers</p>
              </div>
              <span className="text-xs font-bold px-3 py-1 rounded-full bg-indigo-50 text-indigo-600">
                {timelineData.length} Attempts
              </span>
            </div>

            <div className="h-64 w-full pt-4">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={timelineData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="historyColorAccuracy" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#6366F1" stopOpacity={0.4}/>
                      <stop offset="95%" stopColor="#6366F1" stopOpacity={0.0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F1F5F9" />
                  <XAxis dataKey="attempt" stroke="#94A3B8" fontSize={11} tickLine={false} />
                  <YAxis domain={[0, 100]} stroke="#94A3B8" fontSize={11} tickLine={false} unit="%" />
                  <Tooltip 
                    content={({ active, payload }) => {
                      if (active && payload && payload.length) {
                        const d = payload[0].payload;
                        return (
                          <div className="bg-slate-900 text-white p-3 rounded-xl text-xs space-y-1 shadow-xl border border-slate-800">
                            <p className="font-bold text-indigo-300">{d.title}</p>
                            <p className="font-black text-sm">{d.accuracy}% ({d.score})</p>
                            <p className="text-gray-400 text-[10px]">{d.date}</p>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Area type="monotone" dataKey="accuracy" stroke="#6366F1" strokeWidth={3} fillOpacity={1} fill="url(#historyColorAccuracy)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Section / Subject Proficiency Bar Chart */}
          <div className="bg-white p-8 rounded-[2.5rem] border border-gray-100 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-black text-gray-900 tracking-tight">Subject & Section Mastery</h3>
                <p className="text-xs text-gray-500 font-bold">Accuracy breakdown by academic discipline</p>
              </div>
              <span className="text-xs font-bold px-3 py-1 rounded-full bg-pink-50 text-pink-600">
                {subjectData.length} Subjects
              </span>
            </div>

            <div className="h-64 w-full pt-4">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={subjectData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F1F5F9" />
                  <XAxis dataKey="name" stroke="#94A3B8" fontSize={11} tickLine={false} />
                  <YAxis domain={[0, 100]} stroke="#94A3B8" fontSize={11} tickLine={false} unit="%" />
                  <Tooltip 
                    content={({ active, payload }) => {
                      if (active && payload && payload.length) {
                        const d = payload[0].payload;
                        return (
                          <div className="bg-slate-900 text-white p-3 rounded-xl text-xs space-y-1 shadow-xl border border-slate-800">
                            <p className="font-bold text-pink-300">{d.name}</p>
                            <p className="font-black text-sm">Accuracy: {d.accuracy}%</p>
                            <p className="text-gray-400 text-[10px]">{d.tests} Exam Paper(s)</p>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Bar dataKey="accuracy" radius={[8, 8, 0, 0]}>
                    {subjectData.map((_, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-white p-12 rounded-[2.5rem] border border-gray-100 text-center space-y-4 shadow-sm">
          <div className="w-16 h-16 rounded-3xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
            <History className="w-8 h-8" />
          </div>
          <h3 className="text-xl font-black text-gray-900">No Exam Papers Attempted Yet</h3>
          <p className="text-gray-500 text-sm max-w-md mx-auto font-medium">
            Start a chapter practice quiz or a full mock test. Your complete question sheets, explanations, and scores will appear here automatically!
          </p>
        </div>
      )}

      {/* Attempted Exam Papers Table / List */}
      {history.length > 0 && (
        <div className="bg-white rounded-[2.5rem] border border-gray-100 p-8 shadow-sm space-y-6">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-xl font-black text-gray-900 tracking-tight">Stored Exam Paper Archives</h3>
              <p className="text-xs text-gray-500 font-bold">Review full question papers, choices, and detailed AI explanations</p>
            </div>
            <span className="text-xs font-bold text-gray-400 bg-gray-50 px-4 py-2 rounded-xl">
              Showing {history.length} Paper(s)
            </span>
          </div>

          <div className="divide-y divide-gray-100">
            {history.map((paper, idx) => {
              const isHighMastery = paper.accuracy >= 80;
              const formattedDate = new Date(paper.createdAt || Date.now()).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit'
              });

              return (
                <div key={paper.id || idx} className="py-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 group hover:bg-gray-50/60 p-4 rounded-2xl transition-colors">
                  <div className="flex items-center gap-4">
                    <div className={`w-12 h-12 rounded-2xl flex items-center justify-center font-black text-sm shrink-0 shadow-sm ${
                      isHighMastery ? 'bg-emerald-50 text-emerald-600 border border-emerald-200' :
                      paper.accuracy >= 50 ? 'bg-indigo-50 text-indigo-600 border border-indigo-200' :
                      'bg-amber-50 text-amber-600 border border-amber-200'
                    }`}>
                      {paper.accuracy}%
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-md bg-gray-100 text-gray-700">
                          {paper.examType || 'Exam'}
                        </span>
                        {paper.section && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-600">
                            {paper.section}
                          </span>
                        )}
                        <span className="text-[10px] text-gray-400 font-medium">
                          {formattedDate}
                        </span>
                      </div>
                      <h4 className="text-base font-black text-gray-900 group-hover:text-indigo-600 transition-colors mt-0.5">
                        {paper.topicName || `${paper.examType} Practice Quiz`}
                      </h4>
                      <p className="text-xs text-gray-500 font-medium">
                        Score: <span className="font-bold text-gray-800">{paper.score}/{paper.total}</span> questions correct • Duration: <span className="font-bold text-gray-800">{formatTime(paper.timeSpentSeconds || 0)}</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 self-end md:self-center">
                    <button
                      onClick={() => onReviewExam(paper)}
                      className="px-5 py-2.5 bg-indigo-600 text-white rounded-xl font-bold text-xs hover:bg-indigo-700 transition-all flex items-center gap-2 shadow-md shadow-indigo-500/20 active:scale-95"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Review Paper</span>
                    </button>
                    {onDeleteExam && paper.id && (
                      <button
                        onClick={() => onDeleteExam(paper.id!)}
                        title="Delete from history"
                        className="p-2.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
