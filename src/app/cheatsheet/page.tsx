'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Printer, Loader2, RefreshCw, AlertTriangle, FlaskConical, BookOpen, Users } from 'lucide-react';
import { TopNav } from '@/components/TopNav';
import { FormattedStem } from '@/components/FormattedStem';
import { useApp } from '@/components/AppProvider';
import { buildKeyPoolFromSettings, generateCheatSheetWithFallback } from '@/lib/aiClient';
import { getCheatSheet, getFullQuiz, saveCheatSheet } from '@/lib/storage';
import type { AiRouteMeta } from '@/lib/aiRouter';
import type { CheatSheetRecord } from '@/types/quiz';

function CheatSheetInner() {
  const searchParams = useSearchParams();
  const quizId = searchParams.get('id') || '';
  const { user, authLoading, settings, toast } = useApp();

  const [sheet, setSheet] = useState<CheatSheetRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [aiMeta, setAiMeta] = useState<AiRouteMeta | null>(null);

  const loadOrGenerate = async (forceRefresh = false) => {
    if (!user || !quizId) {
      setLoading(false);
      return;
    }
    setErrorMsg('');

    try {
      if (!forceRefresh) {
        const cached = await getCheatSheet(user, quizId);
        if (cached) {
          setSheet(cached);
          setLoading(false);
          return;
        }
      }

      const bundle = await getFullQuiz(user, quizId);
      if (!bundle) {
        setErrorMsg('Quiz not found.');
        setLoading(false);
        return;
      }

      setLoading(false);
      setGenerating(true);

      const res = await generateCheatSheetWithFallback({
        title: bundle.meta.title,
        subject: bundle.meta.subject,
        items: bundle.questions.map((q) => ({
          qNum: q.qNum,
          topic: q.topic,
          year: q.year,
          question: q.question,
          correctOption: q.options[(q.answer || 1) - 1] || '',
          explanation: q.explanation,
        })),
        pool: buildKeyPoolFromSettings(settings),
      });
      if (res.aiMeta) setAiMeta(res.aiMeta);

      const record: CheatSheetRecord = {
        quizId,
        title: bundle.meta.title,
        subject: bundle.meta.subject,
        scientistsAndYears: res.cheatSheet.scientistsAndYears,
        ncertFactsAndExceptions: res.cheatSheet.ncertFactsAndExceptions,
        coreFormulas: res.cheatSheet.coreFormulas,
        topPyqTraps: res.cheatSheet.topPyqTraps,
        createdAt: Date.now(),
      };
      setSheet(record);
      await saveCheatSheet(user, record).catch(() => {});
      toast('1-page Cheat Sheet saved for instant printing.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate cheat sheet.';
      setErrorMsg(msg);
    } finally {
      setLoading(false);
      setGenerating(false);
    }
  };

  useEffect(() => {
    if (authLoading) return;
    loadOrGenerate(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user, quizId]);

  return (
    <div className="min-h-screen bg-canvas">
      <div className="print:hidden">
        <TopNav
          backHref="/"
          backLabel="Library"
          rightSlot={
            sheet ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={generating}
                  onClick={() => loadOrGenerate(true)}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-surface px-2.5 text-xs font-medium text-ink-secondary hover:bg-subtle disabled:opacity-50"
                  title="Regenerate cheat sheet"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${generating ? 'animate-spin' : ''}`} />
                  <span className="hidden sm:inline">Refresh</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-semibold text-white hover:bg-accent-hover"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Print / Save PDF</span>
                </button>
              </div>
            ) : null
          }
        />
      </div>

      <main className="mx-auto max-w-4xl px-3 py-6 sm:px-5 sm:py-8 print:max-w-none print:p-0">
        {loading || generating ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-line bg-surface px-6 py-20 text-center">
            <Loader2 className="mb-3 h-7 w-7 animate-spin text-accent" />
            <p className="font-display text-sm font-semibold text-ink">
              {generating ? 'Synthesizing 1-page NEET Cheat Sheet...' : 'Loading cheat sheet...'}
            </p>
          </div>
        ) : errorMsg ? (
          <div className="rounded-2xl border border-wrong-border bg-wrong-bg p-6 text-center text-sm text-wrong-text">
            <p>{errorMsg}</p>
            <Link
              href="/"
              className="mt-4 inline-flex rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white"
            >
              Back to Library
            </Link>
          </div>
        ) : !sheet ? null : (
          <article className="space-y-5 rounded-2xl border border-line bg-surface p-6 print:rounded-none print:border-0 print:p-4 sm:p-8">
            <header className="flex flex-wrap items-end justify-between gap-2 border-b border-line pb-3">
              <div>
                <span className="inline-flex rounded border border-accent/25 bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent">
                  {sheet.subject} · 1-Page High-Yield Cheat Sheet
                </span>
                <h1 className="mt-1.5 font-display text-xl font-bold text-ink sm:text-2xl">
                  {sheet.title}
                </h1>
              </div>
              {aiMeta && aiMeta.failoversCount > 0 ? (
                <span className="rounded border border-pyq-border bg-pyq-bg px-2 py-0.5 text-[10px] font-semibold text-pyq-text print:hidden">
                  Powered by {aiMeta.usedLabel}
                </span>
              ) : null}
            </header>

            <div className="grid gap-4 md:grid-cols-2 print:grid-cols-2">
              {/* Must-Know NCERT Facts & Exceptions */}
              <section className="rounded-xl border border-line bg-canvas p-4 print:bg-white">
                <h2 className="mb-2.5 flex items-center gap-1.5 font-display text-sm font-bold text-ink">
                  <BookOpen className="h-4 w-4 text-accent" /> Must-Know NCERT Facts & Exceptions
                </h2>
                <ul className="space-y-1.5 text-xs leading-relaxed text-ink">
                  {sheet.ncertFactsAndExceptions.map((fact, i) => (
                    <li key={i} className="flex gap-2">
                      <span className="font-mono text-accent">•</span>
                      <span>
                        <FormattedStem text={fact} />
                      </span>
                    </li>
                  ))}
                </ul>
              </section>

              {/* Top PYQ Traps */}
              <section className="rounded-xl border border-pyq-border bg-pyq-bg/50 p-4 print:bg-white">
                <h2 className="mb-2.5 flex items-center gap-1.5 font-display text-sm font-bold text-pyq-text">
                  <AlertTriangle className="h-4 w-4" /> Top PYQ Traps
                </h2>
                <ul className="space-y-1.5 text-xs leading-relaxed text-ink">
                  {sheet.topPyqTraps.map((trap, i) => (
                    <li key={i} className="flex gap-2">
                      <span className="font-mono text-pyq-text">!</span>
                      <span>
                        <FormattedStem text={trap} />
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>

            {/* Core Formulas / Equations */}
            {sheet.coreFormulas.length > 0 ? (
              <section className="rounded-xl border border-line bg-canvas p-4 print:bg-white">
                <h2 className="mb-2.5 flex items-center gap-1.5 font-display text-sm font-bold text-ink">
                  <FlaskConical className="h-4 w-4 text-accent" /> Core Formulas & Equations
                </h2>
                <div className="grid gap-2.5 sm:grid-cols-2 print:grid-cols-2">
                  {sheet.coreFormulas.map((f, i) => (
                    <div
                      key={i}
                      className="rounded-lg border border-line bg-surface p-2.5 text-xs"
                    >
                      <p className="font-semibold text-ink">{f.label}</p>
                      <p className="my-1 text-sm text-ink">
                        <FormattedStem text={f.formula} />
                      </p>
                      {f.note ? <p className="text-[11px] text-ink-secondary">{f.note}</p> : null}
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {/* Key Scientists & Years */}
            {sheet.scientistsAndYears.length > 0 ? (
              <section className="rounded-xl border border-line bg-canvas p-4 print:bg-white">
                <h2 className="mb-2.5 flex items-center gap-1.5 font-display text-sm font-bold text-ink">
                  <Users className="h-4 w-4 text-accent" /> Key Scientists & Years
                </h2>
                <div className="grid gap-2 sm:grid-cols-2 print:grid-cols-2">
                  {sheet.scientistsAndYears.map((s, i) => (
                    <div
                      key={i}
                      className="rounded-lg border border-line bg-surface px-3 py-2 text-xs"
                    >
                      <strong className="text-ink">{s.name}:</strong>{' '}
                      <span className="text-ink-secondary">
                        <FormattedStem text={s.contribution} />
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}
          </article>
        )}
      </main>
    </div>
  );
}

export default function CheatSheetPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-canvas text-sm text-ink-secondary">
          Loading Cheat Sheet...
        </div>
      }
    >
      <CheatSheetInner />
    </Suspense>
  );
}
