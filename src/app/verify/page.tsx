'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Plus,
  Save,
  Trash2,
  Upload,
  X,
  Image as ImageIcon,
} from 'lucide-react';
import { TopNav } from '@/components/TopNav';
import { DiagramCropper } from '@/components/DiagramCropper';
import { useApp } from '@/components/AppProvider';
import { auditQuestions } from '@/lib/auditor';
import {
  buildQuizMetaFromQuestions,
  computeQuizStats,
  getDraftPages,
  getFullQuiz,
  saveDraftPages,
  saveQuiz,
} from '@/lib/storage';
import { loadPdfDocument, renderPdfPageToDataUrl, dataUriByteSize } from '@/lib/pdf';
import type { OptionNumber, QuizMeta, QuizProgress, QuizQuestion } from '@/types/quiz';

function VerifyStudioInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const quizId = searchParams.get('id') || '';
  const { user, authLoading, toast } = useApp();

  const [meta, setMeta] = useState<QuizMeta | null>(null);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [progress, setProgress] = useState<QuizProgress | null>(null);
  const [pdfPages, setPdfPages] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [filterMode, setFilterMode] = useState<'all' | 'flagged'>('all');
  const [activeId, setActiveId] = useState<string>('');

  useEffect(() => {
    if (authLoading) return;
    if (!user || !quizId) {
      setLoading(false);
      return;
    }

    (async () => {
      try {
        const [bundle, pages] = await Promise.all([
          getFullQuiz(user, quizId),
          getDraftPages(quizId).catch(() => null),
        ]);
        if (bundle) {
          setMeta(bundle.meta);
          setQuestions(bundle.questions);
          setProgress(bundle.progress);
          setActiveId(bundle.questions[0]?.id ?? '');
        }
        if (pages) {
          setPdfPages(pages);
        }
      } catch (err) {
        console.error(err);
        toast('Could not load quiz for verification.', 'error');
      } finally {
        setLoading(false);
      }
    })();
  }, [user, authLoading, quizId, toast]);

  const auditResult = useMemo(() => auditQuestions(questions), [questions]);

  const threeWayCounts = useMemo(() => {
    let verified = 0;
    let needsReview = 0;
    for (const q of questions) {
      if (q.verificationStatus === 'verified') verified += 1;
      else if (q.verificationStatus === 'needs_review') needsReview += 1;
    }
    return { verified, needsReview };
  }, [questions]);

  const totalFlaggedCount = useMemo(
    () =>
      auditResult.audited.filter(
        (a) => a.issues.length > 0 || a.question.verificationStatus === 'needs_review',
      ).length,
    [auditResult],
  );

  const visibleList = useMemo(() => {
    if (filterMode === 'flagged') {
      return auditResult.audited.filter(
        (a) => a.issues.length > 0 || a.question.verificationStatus === 'needs_review',
      );
    }
    return auditResult.audited;
  }, [auditResult, filterMode]);

  const activeEntry = useMemo(() => {
    return (
      auditResult.audited.find((a) => a.question.id === activeId) ??
      visibleList[0] ??
      auditResult.audited[0] ??
      null
    );
  }, [auditResult, visibleList, activeId]);

  const activeQuestion = activeEntry?.question ?? null;
  const activePageUrl = activeQuestion ? pdfPages[activeQuestion.pageNumber] : undefined;

  const updateQuestion = (id: string, patch: Partial<QuizQuestion>) => {
    setQuestions((prev) => prev.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  };

  const updateOption = (id: string, optIndex: number, value: string) => {
    setQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== id) return q;
        const nextOpts = [...q.options] as [string, string, string, string];
        nextOpts[optIndex] = value;
        return { ...q, options: nextOpts };
      }),
    );
  };

  const handleAddQuestion = () => {
    const nextIdx = questions.length;
    const nextNum =
      questions.length > 0 ? Math.max(...questions.map((q) => q.qNum || 0)) + 1 : 1;
    const newQ: QuizQuestion = {
      id: `q-new-${Date.now()}`,
      index: nextIdx,
      qNum: nextNum,
      topic: activeQuestion?.topic || 'General',
      question: '',
      options: ['', '', '', ''],
      answer: 1,
      explanation: '',
      pageNumber: activeQuestion?.pageNumber || 1,
      hasDiagram: false,
    };
    setQuestions((prev) => [...prev, newQ]);
    setActiveId(newQ.id);
    setFilterMode('all');
  };

  const handleDeleteQuestion = (id: string) => {
    if (questions.length <= 1) {
      toast('A quiz needs at least 1 question.', 'error');
      return;
    }
    const idx = questions.findIndex((q) => q.id === id);
    const next = questions.filter((q) => q.id !== id).map((q, i) => ({ ...q, index: i }));
    setQuestions(next);
    setActiveId(next[Math.max(0, idx - 1)]?.id ?? '');
  };

  const handleAttachPdfForCropping = async (file: File | null) => {
    if (!file || !quizId) return;
    try {
      const pdfDoc = await loadPdfDocument(file);
      const pages: Record<number, string> = {};
      for (let p = 1; p <= Math.min(pdfDoc.numPages, 60); p++) {
        const res = await renderPdfPageToDataUrl(pdfDoc, p, { scale: 1.35, maxWidth: 1200 });
        pages[p] = res.dataUrl;
      }
      setPdfPages(pages);
      await saveDraftPages(quizId, pages);
      toast(`Loaded ${Object.keys(pages).length} PDF pages for diagram cropping.`, 'success');
    } catch (err) {
      console.error(err);
      toast('Could not load PDF pages.', 'error');
    }
  };

  const handleSave = async (launchQuiz: boolean) => {
    if (!user || !meta) return;
    setSaving(true);
    try {
      const normalized = questions.map((q, i) => ({ ...q, index: i }));
      const stats = computeQuizStats(normalized, progress?.answers ?? {});
      const updatedMeta = buildQuizMetaFromQuestions({
        id: meta.id,
        title: meta.title,
        subject: meta.subject,
        mode: meta.mode,
        questions: normalized,
        verified: true,
        pageCount: meta.pageCount,
        existingCreatedAt: meta.createdAt,
        stats,
      });
      await saveQuiz(user, updatedMeta, normalized, progress ?? undefined);
      setMeta(updatedMeta);
      toast(
        user.mode === 'firebase'
          ? 'Verified & saved to Firebase Firestore.'
          : 'Verified & saved to Local Workspace.',
        'success',
      );
      if (launchQuiz) {
        router.push(`/quiz/?id=${encodeURIComponent(updatedMeta.id)}`);
      }
    } catch (err) {
      console.error(err);
      toast('Failed to save verified quiz.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleStep = (dir: -1 | 1) => {
    if (!activeQuestion || visibleList.length === 0) return;
    const idx = visibleList.findIndex((item) => item.question.id === activeQuestion.id);
    const nextIdx = Math.max(0, Math.min(visibleList.length - 1, idx + dir));
    setActiveId(visibleList[nextIdx].question.id);
  };

  if (loading || authLoading) {
    return (
      <div className="min-h-screen bg-canvas">
        <TopNav backHref="/" backLabel="Library" />
        <div className="flex h-[70vh] items-center justify-center text-sm text-ink-secondary">
          Loading Verification Studio...
        </div>
      </div>
    );
  }

  if (!meta || !activeQuestion) {
    return (
      <div className="min-h-screen bg-canvas">
        <TopNav backHref="/" backLabel="Library" />
        <div className="mx-auto max-w-md px-4 py-20 text-center">
          <p className="font-display text-lg font-semibold text-ink">Quiz not found</p>
          <p className="mt-1 text-sm text-ink-secondary">
            Return to your library to select a saved quiz or upload a new PDF.
          </p>
          <Link
            href="/"
            className="mt-5 inline-flex rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover"
          >
            Back to Library
          </Link>
        </div>
      </div>
    );
  }

  const pageNumbers = Object.keys(pdfPages)
    .map(Number)
    .sort((a, b) => a - b);

  return (
    <div className="min-h-screen bg-canvas">
      <TopNav
        backHref="/"
        backLabel="Library"
        rightSlot={
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSave(false)}
              className="hidden h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink transition hover:bg-subtle disabled:opacity-60 sm:inline-flex"
            >
              <Save className="h-3.5 w-3.5" />
              Save
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSave(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-semibold text-white transition hover:bg-accent-hover disabled:opacity-60"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>{saving ? 'Saving...' : 'Verify & Start'}</span>
            </button>
          </div>
        }
      />

      <main className="mx-auto max-w-7xl space-y-4 px-3 py-4 sm:px-5 sm:py-6">
        {/* Quiz Title + Automated Sanity Auditor Banner */}
        <div className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 flex-1 space-y-1">
            <input
              type="text"
              value={meta.title}
              onChange={(e) => setMeta({ ...meta, title: e.target.value })}
              className="w-full rounded-md border border-transparent bg-transparent px-1 font-display text-lg font-bold text-ink focus:border-line focus:bg-canvas focus:outline-none"
              aria-label="Quiz title"
            />
            <div className="flex flex-wrap items-center gap-2 px-1 text-xs">
              {auditResult.flaggedCount === 0 ? (
                <span className="inline-flex items-center gap-1 rounded border border-correct-border bg-correct-bg px-2 py-0.5 font-medium text-correct-text">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Zero-Error Audit Passed (
                  {questions.length} Qs)
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded border border-pyq-border bg-pyq-bg px-2 py-0.5 font-medium text-pyq-text">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {auditResult.flaggedCount} flagged ({auditResult.totalIssues} issue
                  {auditResult.totalIssues === 1 ? '' : 's'})
                </span>
              )}
              {threeWayCounts.verified > 0 || threeWayCounts.needsReview > 0 ? (
                <span className="inline-flex items-center gap-1 rounded border border-line bg-canvas px-2 py-0.5 font-mono text-[11px] font-semibold text-ink">
                  Verified: {threeWayCounts.verified}/{questions.length} (3/3)
                  {threeWayCounts.needsReview > 0
                    ? ` • Needs Review: ${threeWayCounts.needsReview}`
                    : ''}
                </span>
              ) : null}
              {auditResult.missingNumbers.length > 0 ? (
                <span className="font-mono text-[11px] text-wrong-text">
                  Missing Q#: {auditResult.missingNumbers.slice(0, 8).join(', ')}
                  {auditResult.missingNumbers.length > 8 ? '…' : ''}
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-line bg-canvas p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setFilterMode('all')}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  filterMode === 'all' ? 'bg-surface text-ink shadow-sm' : 'text-ink-secondary'
                }`}
              >
                All ({questions.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('flagged')}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  filterMode === 'flagged'
                    ? 'bg-pyq-bg text-pyq-text shadow-sm'
                    : 'text-ink-secondary'
                }`}
              >
                Flagged ({totalFlaggedCount})
              </button>
            </div>
            <button
              type="button"
              onClick={handleAddQuestion}
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-subtle"
            >
              <Plus className="h-3.5 w-3.5" /> Add Q
            </button>
          </div>
        </div>

        {/* Question quick strip */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {visibleList.map(({ question, issues }) => {
            const isSelected = question.id === activeQuestion.id;
            const hasErr = issues.some((i) => i.severity === 'error');
            const hasWarn = issues.length > 0 || question.verificationStatus === 'needs_review';
            return (
              <button
                key={question.id}
                type="button"
                onClick={() => setActiveId(question.id)}
                className={`shrink-0 rounded-md border px-2.5 py-1 font-mono text-xs font-semibold transition ${
                  isSelected
                    ? 'border-accent bg-accent text-white'
                    : hasErr
                      ? 'border-wrong-border bg-wrong-bg text-wrong-text'
                      : hasWarn
                        ? 'border-pyq-border bg-pyq-bg text-pyq-text'
                        : 'border-line bg-surface text-ink-secondary hover:bg-subtle'
                }`}
              >
                Q{question.qNum}
              </button>
            );
          })}
        </div>

        {/* Side-by-side Verification Editor */}
        <div className="grid gap-4 lg:grid-cols-2">
          {/* Left Pane: Original PDF page + Drag-to-Crop Diagram Tool */}
          <section className="rounded-xl border border-line bg-surface p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-sm font-semibold text-ink">
                  Source PDF & Diagram Cropper
                </h2>
                {pageNumbers.length > 0 ? (
                  <select
                    value={activeQuestion.pageNumber}
                    onChange={(e) =>
                      updateQuestion(activeQuestion.id, { pageNumber: Number(e.target.value) })
                    }
                    className="rounded border border-line bg-canvas px-2 py-0.5 font-mono text-xs text-ink"
                  >
                    {pageNumbers.map((pn) => (
                      <option key={pn} value={pn}>
                        Page {pn}
                      </option>
                    ))}
                  </select>
                ) : null}
              </div>

              <label className="cursor-pointer rounded-md border border-line bg-canvas px-2.5 py-1 text-xs font-medium text-ink-secondary hover:bg-subtle hover:text-ink">
                <span className="inline-flex items-center gap-1">
                  <Upload className="h-3 w-3" />
                  {pageNumbers.length > 0 ? 'Replace PDF' : 'Load Source PDF'}
                </span>
                <input
                  type="file"
                  accept="application/pdf"
                  className="sr-only"
                  onChange={(e) => handleAttachPdfForCropping(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>

            {activePageUrl ? (
              <DiagramCropper
                pageImageUrl={activePageUrl}
                onAttachCrop={(webpDataUri, bytes) => {
                  updateQuestion(activeQuestion.id, {
                    imageDataUri: webpDataUri,
                    hasDiagram: true,
                  });
                  toast(
                    `Attached diagram (${(bytes / 1024).toFixed(1)} KB WebP).`,
                    'success',
                  );
                }}
              />
            ) : (
              <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-line-strong bg-canvas px-4 py-16 text-center">
                <ImageIcon className="mb-2 h-8 w-8 text-ink-muted" />
                <p className="text-sm font-medium text-ink">No source PDF page loaded</p>
                <p className="mt-1 max-w-xs text-xs text-ink-secondary">
                  Attach the original PDF above anytime to visually double-check questions or
                  drag-to-crop diagrams straight into Q{activeQuestion.qNum}.
                </p>
              </div>
            )}
          </section>

          {/* Right Pane: Instant Inline Editor */}
          <section className="space-y-4 rounded-xl border border-line bg-surface p-4 sm:p-5">
            <div className="flex items-center justify-between border-b border-line pb-2.5">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleStep(-1)}
                  className="rounded border border-line p-1 text-ink-secondary hover:bg-subtle hover:text-ink"
                  aria-label="Previous question"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="font-mono text-sm font-bold text-ink">
                  Q{activeQuestion.qNum}
                </span>
                <button
                  type="button"
                  onClick={() => handleStep(1)}
                  className="rounded border border-line p-1 text-ink-secondary hover:bg-subtle hover:text-ink"
                  aria-label="Next question"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => handleDeleteQuestion(activeQuestion.id)}
                className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-xs font-medium text-ink-muted hover:border-wrong-border hover:bg-wrong-bg hover:text-wrong-text"
              >
                <Trash2 className="h-3 w-3" /> Delete Q
              </button>
            </div>

            {/* 3-Way Verification Status & Conflict Resolution */}
            {activeQuestion.verificationStatus === 'verified' ? (
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-correct-border bg-correct-bg px-2.5 py-1 text-xs font-semibold text-correct-text">
                <CheckCircle2 className="h-3.5 w-3.5" /> 3/3 Verified ✓
              </div>
            ) : activeQuestion.verificationStatus === 'needs_review' ? (
              <div className="flex flex-col gap-2 rounded-lg border border-pyq-border bg-pyq-bg p-3 text-xs text-pyq-text sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-semibold">
                    Check Key ⚠{' '}
                    {activeQuestion.aiSuggestedKey
                      ? `— PDF Key (${activeQuestion.pdfKey ?? activeQuestion.answer}) vs AI (${activeQuestion.aiSuggestedKey})`
                      : ''}
                  </p>
                  {activeQuestion.mismatchReason ? (
                    <p className="mt-0.5 text-ink">{activeQuestion.mismatchReason}</p>
                  ) : null}
                </div>
                {activeQuestion.aiSuggestedKey ? (
                  <div className="flex shrink-0 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        updateQuestion(activeQuestion.id, {
                          answer: activeQuestion.pdfKey ?? activeQuestion.answer,
                          verificationStatus: 'verified',
                          mismatchReason: '',
                        })
                      }
                      className="rounded-md border border-pyq-border bg-surface px-2.5 py-1 font-semibold text-ink hover:bg-subtle"
                    >
                      Keep PDF Key
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateQuestion(activeQuestion.id, {
                          answer: activeQuestion.aiSuggestedKey!,
                          verificationStatus: 'verified',
                          mismatchReason: '',
                        })
                      }
                      className="rounded-md bg-accent px-2.5 py-1 font-semibold text-white hover:bg-accent-hover"
                    >
                      Use AI Key
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Flagged issues for this question */}
            {activeEntry && activeEntry.issues.length > 0 ? (
              <div className="space-y-1 rounded-lg border border-pyq-border bg-pyq-bg p-3 text-xs text-pyq-text">
                {activeEntry.issues.map((iss, i) => (
                  <div key={i} className="flex items-center gap-1.5 font-medium">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    {iss.label}
                  </div>
                ))}
              </div>
            ) : null}

            {/* Metadata row */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-ink-muted">Q #</label>
                <input
                  type="number"
                  value={activeQuestion.qNum}
                  onChange={(e) =>
                    updateQuestion(activeQuestion.id, {
                      qNum: Number.parseInt(e.target.value, 10) || 1,
                    })
                  }
                  className="w-full rounded-lg border border-line bg-canvas px-2.5 py-1.5 font-mono text-xs text-ink focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-ink-muted">PYQ Year</label>
                <input
                  type="text"
                  value={activeQuestion.year || ''}
                  onChange={(e) =>
                    updateQuestion(activeQuestion.id, { year: e.target.value || undefined })
                  }
                  placeholder="NEET 2023"
                  className="w-full rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-ink-muted">Topic</label>
                <input
                  type="text"
                  value={activeQuestion.topic}
                  onChange={(e) =>
                    updateQuestion(activeQuestion.id, { topic: e.target.value })
                  }
                  className="w-full rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-ink-muted">Code</label>
                <input
                  type="text"
                  value={activeQuestion.code || ''}
                  onChange={(e) =>
                    updateQuestion(activeQuestion.id, { code: e.target.value || undefined })
                  }
                  placeholder="BIO-01"
                  className="w-full rounded-lg border border-line bg-canvas px-2.5 py-1.5 font-mono text-xs text-ink focus:border-accent focus:outline-none"
                />
              </div>
            </div>

            {/* Question text */}
            <div>
              <label className="mb-1 block text-xs font-medium text-ink-secondary">
                Question Text
              </label>
              <textarea
                rows={4}
                value={activeQuestion.question}
                onChange={(e) =>
                  updateQuestion(activeQuestion.id, { question: e.target.value })
                }
                className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm leading-relaxed text-ink focus:border-accent focus:outline-none"
              />
            </div>

            {/* Attached diagram preview */}
            {activeQuestion.imageDataUri ? (
              <div className="rounded-lg border border-line bg-canvas p-3">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-medium text-ink-secondary">
                    Attached Diagram ({(dataUriByteSize(activeQuestion.imageDataUri) / 1024).toFixed(1)}{' '}
                    KB)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      updateQuestion(activeQuestion.id, {
                        imageDataUri: undefined,
                        hasDiagram: false,
                      })
                    }
                    className="inline-flex items-center gap-1 text-wrong-text hover:underline"
                  >
                    <X className="h-3 w-3" /> Remove
                  </button>
                </div>
                <img
                  src={activeQuestion.imageDataUri}
                  alt="Attached question diagram"
                  className="mx-auto max-h-48 w-auto rounded bg-white object-contain"
                />
              </div>
            ) : null}

            {/* 4 Options + Correct Answer selector */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-ink-secondary">
                  Options (click number to mark official answer key)
                </span>
                <span className="font-mono text-[11px] text-accent">
                  Answer: Option ({activeQuestion.answer})
                </span>
              </div>
              {([0, 1, 2, 3] as const).map((i) => {
                const optNum = (i + 1) as OptionNumber;
                const isCorrect = activeQuestion.answer === optNum;
                return (
                  <div key={i} className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => updateQuestion(activeQuestion.id, { answer: optNum })}
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border font-mono text-sm font-bold transition ${
                        isCorrect
                          ? 'border-correct-border bg-correct-bg text-correct-text'
                          : 'border-line bg-canvas text-ink-secondary hover:bg-subtle'
                      }`}
                      title={`Set Option (${optNum}) as correct`}
                    >
                      {optNum}
                    </button>
                    <input
                      type="text"
                      value={activeQuestion.options[i]}
                      onChange={(e) => updateOption(activeQuestion.id, i, e.target.value)}
                      placeholder={`Option (${optNum})`}
                      className="flex-1 rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                    />
                  </div>
                );
              })}
            </div>

            {/* NCERT Explanation */}
            <div>
              <label className="mb-1 block text-xs font-medium text-ink-secondary">
                Question-Specific NCERT Explanation
              </label>
              <textarea
                rows={3}
                value={activeQuestion.explanation}
                onChange={(e) =>
                  updateQuestion(activeQuestion.id, { explanation: e.target.value })
                }
                placeholder="Explain specifically why this option is correct (grounded in NCERT)."
                className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm leading-relaxed text-ink focus:border-accent focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between border-t border-line pt-3 text-xs">
              <label className="inline-flex cursor-pointer items-center gap-2 text-ink-secondary">
                <input
                  type="checkbox"
                  checked={activeQuestion.hasDiagram}
                  onChange={(e) =>
                    updateQuestion(activeQuestion.id, { hasDiagram: e.target.checked })
                  }
                  className="rounded border-line-strong text-accent focus:ring-accent"
                />
                Requires diagram image
              </label>
              <span className="text-ink-muted">
                Tip: Drag on left PDF page to crop & attach diagrams
              </span>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}

export default function VerifyPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-canvas text-sm text-ink-secondary">
          Loading Verification Studio...
        </div>
      }
    >
      <VerifyStudioInner />
    </Suspense>
  );
}
