'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
  CartesianGrid,
} from 'recharts';
import {
  RotateCcw,
  Bookmark,
  Play,
  AlertTriangle,
  Pencil,
  CheckCircle2,
  XCircle,
  MinusCircle,
  Tag,
} from 'lucide-react';
import { TopNav } from '@/components/TopNav';
import { useApp } from '@/components/AppProvider';
import { computeQuizStats, getFullQuiz, listMistakes, mistakeDocId } from '@/lib/storage';
import { MISTAKE_TAGS, type FullQuizBundle, type MistakeRecord } from '@/types/quiz';

function ScorecardInner() {
  const searchParams = useSearchParams();
  const quizId = searchParams.get('id') || '';
  const { user, authLoading, theme } = useApp();

  const [bundle, setBundle] = useState<FullQuizBundle | null>(null);
  const [mistakes, setMistakes] = useState<MistakeRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (authLoading) return;
    if (!user || !quizId) {
      setLoading(false);
      return;
    }

    (async () => {
      try {
        const [res, ms] = await Promise.all([
          getFullQuiz(user, quizId),
          listMistakes(user).catch(() => []),
        ]);
        setBundle(res);
        setMistakes(ms);
      } finally {
        setLoading(false);
      }
    })();
  }, [user, authLoading, quizId]);

  const analytics = useMemo(() => {
    if (!bundle) return null;
    const { questions, progress } = bundle;
    const stats = computeQuizStats(questions, progress.answers);
    const maxScore = questions.length * 4;
    const unattempted = questions.length - stats.attempted;
    const accuracy = stats.attempted > 0 ? Math.round((stats.correct / stats.attempted) * 100) : 0;
    const bookmarkCount = Object.values(progress.bookmarks).filter(Boolean).length;

    const topicMap = new Map<string, { topic: string; correct: number; wrong: number; total: number }>();
    for (const q of questions) {
      const key = q.topic || 'General';
      const cur = topicMap.get(key) ?? { topic: key, correct: 0, wrong: 0, total: 0 };
      cur.total += 1;
      const picked = progress.answers[q.id];
      if (picked) {
        if (picked === q.answer) cur.correct += 1;
        else cur.wrong += 1;
      }
      topicMap.set(key, cur);
    }

    const topicData = Array.from(topicMap.values())
      .map((t) => {
        const att = t.correct + t.wrong;
        const acc = att > 0 ? Math.round((t.correct / att) * 100) : 0;
        return { ...t, attempted: att, accuracy: acc };
      })
      .sort((a, b) => a.accuracy - b.accuracy);

    return {
      stats,
      maxScore,
      unattempted,
      accuracy,
      bookmarkCount,
      negativeLoss: stats.wrong, // -1 per wrong answer
      potentialGainIfSkipped: stats.wrong,
      topicData,
    };
  }, [bundle]);

  if (loading || authLoading) {
    return (
      <div className="min-h-screen bg-canvas">
        <TopNav backHref="/" backLabel="Library" />
        <div className="flex h-[70vh] items-center justify-center text-sm text-ink-secondary">
          Computing scorecard...
        </div>
      </div>
    );
  }

  if (!bundle || !analytics) {
    return (
      <div className="min-h-screen bg-canvas">
        <TopNav backHref="/" backLabel="Library" />
        <div className="mx-auto max-w-md px-4 py-20 text-center">
          <p className="font-display text-lg font-semibold text-ink">Scorecard unavailable</p>
          <Link
            href="/"
            className="mt-4 inline-flex rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover"
          >
            Back to Library
          </Link>
        </div>
      </div>
    );
  }

  const { meta } = bundle;
  const { stats, maxScore, unattempted, accuracy, bookmarkCount, negativeLoss, topicData } = analytics;
  const chartTextColor = theme === 'dark' ? '#94A3B8' : '#475569';
  const gridColor = theme === 'dark' ? '#1F2937' : '#E2E8F0';

  return (
    <div className="min-h-screen bg-canvas">
      <TopNav
        backHref="/"
        backLabel="Library"
        rightSlot={
          <Link
            href={`/quiz/?id=${encodeURIComponent(meta.id)}`}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-semibold text-white transition hover:bg-accent-hover"
          >
            <Play className="h-3.5 w-3.5" />
            Resume Quiz
          </Link>
        }
      />

      <main className="mx-auto max-w-5xl space-y-6 px-3 py-6 sm:px-5 sm:py-8">
        {/* Header Summary */}
        <div className="rounded-2xl border border-line bg-surface p-5 sm:p-7">
          <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
            <div>
              <span className="inline-flex rounded-md border border-accent/25 bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent">
                {meta.subject} Scorecard
              </span>
              <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-ink">
                {meta.title}
              </h1>
              <p className="mt-1 text-sm text-ink-secondary">
                Official NEET marking scheme: <span className="font-mono">+4</span> correct ·{' '}
                <span className="font-mono">-1</span> wrong · <span className="font-mono">0</span>{' '}
                unattempted
              </p>
            </div>

            <div className="flex items-baseline gap-2 rounded-xl border border-line bg-canvas px-5 py-3">
              <span className="font-mono text-4xl font-bold tracking-tight text-ink">
                {stats.score}
              </span>
              <span className="font-mono text-lg font-medium text-ink-muted">/ {maxScore}</span>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-correct-border/60 bg-correct-bg p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-correct-text">
                <CheckCircle2 className="h-3.5 w-3.5" /> Correct (+4)
              </div>
              <p className="mt-1.5 font-mono text-2xl font-bold text-correct-text">
                {stats.correct}
              </p>
              <p className="font-mono text-[11px] text-correct-text/80">+{stats.correct * 4} marks</p>
            </div>

            <div className="rounded-xl border border-wrong-border/60 bg-wrong-bg p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-wrong-text">
                <XCircle className="h-3.5 w-3.5" /> Wrong (-1)
              </div>
              <p className="mt-1.5 font-mono text-2xl font-bold text-wrong-text">{stats.wrong}</p>
              <p className="font-mono text-[11px] text-wrong-text/80">-{stats.wrong} penalty</p>
            </div>

            <div className="rounded-xl border border-line bg-canvas p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-ink-secondary">
                <MinusCircle className="h-3.5 w-3.5" /> Unattempted
              </div>
              <p className="mt-1.5 font-mono text-2xl font-bold text-ink">{unattempted}</p>
              <p className="font-mono text-[11px] text-ink-muted">0 marks</p>
            </div>

            <div className="rounded-xl border border-line bg-canvas p-3.5">
              <div className="text-xs font-medium text-ink-secondary">Accuracy %</div>
              <p className="mt-1.5 font-mono text-2xl font-bold text-accent">
                {stats.attempted > 0 ? `${accuracy}%` : '—'}
              </p>
              <p className="font-mono text-[11px] text-ink-muted">
                {stats.attempted} attempted
              </p>
            </div>
          </div>

          {/* Negative Marking Loss Callout */}
          {negativeLoss > 0 ? (
            <div className="mt-5 flex flex-col gap-2 rounded-xl border border-wrong-border/60 bg-wrong-bg px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5 text-sm text-wrong-text">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  <strong>Negative Marking Loss:</strong> You lost{' '}
                  <span className="font-mono font-bold">-{negativeLoss} mark{negativeLoss === 1 ? '' : 's'}</span>{' '}
                  purely to <span className="font-mono">-1</span> penalties. Skipping those guesses
                  would have kept your score at{' '}
                  <span className="font-mono font-bold">{stats.correct * 4}</span>.
                </span>
              </div>
              <Link
                href={`/quiz/?id=${encodeURIComponent(meta.id)}&filter=wrong`}
                className="shrink-0 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
              >
                Revise Wrong ({stats.wrong})
              </Link>
            </div>
          ) : null}

          {/* Quick Actions */}
          <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line pt-4">
            <Link
              href={`/quiz/?id=${encodeURIComponent(meta.id)}&filter=wrong`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-wrong-border/60 bg-wrong-bg px-3.5 py-2 text-xs font-semibold text-wrong-text hover:opacity-90"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Revise Wrong Questions ({stats.wrong})
            </Link>
            <Link
              href={`/quiz/?id=${encodeURIComponent(meta.id)}&filter=bookmarked`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-pyq-border bg-pyq-bg px-3.5 py-2 text-xs font-semibold text-pyq-text hover:opacity-90"
            >
              <Bookmark className="h-3.5 w-3.5" /> Review Bookmarked Doubts ({bookmarkCount})
            </Link>
            <Link
              href={`/verify/?id=${encodeURIComponent(meta.id)}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-canvas px-3.5 py-2 text-xs font-medium text-ink-secondary hover:bg-subtle hover:text-ink"
            >
              <Pencil className="h-3.5 w-3.5" /> Verify / Edit Deck
            </Link>
          </div>
        </div>

        {/* Recharts Horizontal Bar Chart: Accuracy by Topic */}
        <section className="rounded-2xl border border-line bg-surface p-5 sm:p-7">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-semibold text-ink">
                Accuracy % by Topic
              </h2>
              <p className="text-xs text-ink-secondary">
                Weakest topics appear first so you know exactly what to revise next.
              </p>
            </div>
          </div>

          {topicData.length === 0 ? (
            <p className="py-10 text-center text-sm text-ink-muted">No topic breakdown available.</p>
          ) : (
            <div style={{ height: Math.max(240, topicData.length * 46) }} className="w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={topicData}
                  layout="vertical"
                  margin={{ top: 4, right: 28, left: 16, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={gridColor} />
                  <XAxis
                    type="number"
                    domain={[0, 100]}
                    tickFormatter={(v) => `${v}%`}
                    tick={{ fill: chartTextColor, fontSize: 12 }}
                    axisLine={{ stroke: gridColor }}
                  />
                  <YAxis
                    type="category"
                    dataKey="topic"
                    width={150}
                    tick={{ fill: chartTextColor, fontSize: 12 }}
                    axisLine={{ stroke: gridColor }}
                  />
                  <Tooltip
                    formatter={(value: number) => [`${value}%`, 'Accuracy']}
                    contentStyle={{
                      backgroundColor: theme === 'dark' ? '#111827' : '#FFFFFF',
                      border: `1px solid ${gridColor}`,
                      borderRadius: 8,
                      fontSize: 12,
                      color: theme === 'dark' ? '#F8FAFC' : '#0F172A',
                    }}
                  />
                  <Bar dataKey="accuracy" radius={[0, 6, 6, 0]} barSize={24}>
                    {topicData.map((entry, idx) => (
                      <Cell
                        key={idx}
                        fill={
                          entry.attempted === 0
                            ? '#94A3B8'
                            : entry.accuracy >= 75
                              ? '#059669'
                              : entry.accuracy >= 45
                                ? '#D97706'
                                : '#E11D48'
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        {/* v2 Mistake Reason Breakdown */}
        {stats.wrong > 0 ? (
          <section className="rounded-2xl border border-line bg-surface p-5 sm:p-7">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-ink">
                  <Tag className="h-4 w-4 text-wrong-text" /> Mistake Reason Breakdown
                </h2>
                <p className="text-xs text-ink-secondary">
                  Where your <span className="font-mono font-semibold text-wrong-text">-{stats.wrong}</span>{' '}
                  negative marks came from across tagged questions.
                </p>
              </div>
              <Link
                href="/mistakes/"
                className="text-xs font-medium text-accent hover:underline"
              >
                Open Mistake Notebook →
              </Link>
            </div>

            {(() => {
              const byId = new Map(mistakes.map((m) => [m.id, m]));
              const counts: Record<string, number> = {
                'Silly Mistake': 0,
                'Forgot NCERT Line': 0,
                'Calculation Error': 0,
                'Concept Weak': 0,
                Untagged: 0,
              };
              for (const q of bundle.questions) {
                const picked = bundle.progress.answers[q.id];
                if (!picked || picked === q.answer) continue;
                const rec = byId.get(mistakeDocId(bundle.meta.id, q.id));
                const key = rec?.mistakeTag ?? 'Untagged';
                counts[key] = (counts[key] ?? 0) + 1;
              }
              const labels = [...MISTAKE_TAGS, 'Untagged'] as const;
              const barColors: Record<string, string> = {
                'Silly Mistake': 'bg-amber-500',
                'Forgot NCERT Line': 'bg-sky-500',
                'Calculation Error': 'bg-orange-500',
                'Concept Weak': 'bg-rose-600',
                Untagged: 'bg-slate-400',
              };
              return (
                <div className="space-y-3">
                  {labels.map((label) => {
                    const count = counts[label] ?? 0;
                    const pct = stats.wrong > 0 ? Math.round((count / stats.wrong) * 100) : 0;
                    return (
                      <div key={label} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-ink">{label}</span>
                          <span className="font-mono text-ink-secondary">
                            {count} Q{count === 1 ? '' : 's'} ({pct}%) · -{count} mark{count === 1 ? '' : 's'}
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-subtle">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${barColors[label]}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </section>
        ) : null}
      </main>
    </div>
  );
}

export default function ScorecardPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-canvas text-sm text-ink-secondary">
          Loading Scorecard...
        </div>
      }
    >
      <ScorecardInner />
    </Suspense>
  );
}
