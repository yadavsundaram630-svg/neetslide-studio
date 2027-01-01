'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  FileUp,
  KeyRound,
  Sparkles,
  Image as ImageIcon,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ArrowRight,
} from 'lucide-react';
import { TopNav } from '@/components/TopNav';
import { useApp } from '@/components/AppProvider';
import {
  extractTextFromPdf,
  loadPdfDocument,
  renderPdfPageToDataUrl,
} from '@/lib/pdf';
import { parseAnswerKeyText } from '@/lib/answer-key';
import { parsePdfBatchWithRetry, type ParsedPagePayload } from '@/lib/gemini';
import {
  buildQuizMetaFromQuestions,
  saveDraftPages,
  saveQuiz,
} from '@/lib/storage';
import type { OptionNumber, QuizMode, QuizQuestion, Subject } from '@/types/quiz';

export default function UploadStudioPage() {
  const router = useRouter();
  const { user, settings, setSettingsOpen, toast, enterLocalMode } = useApp();

  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [answerKeyFile, setAnswerKeyFile] = useState<File | null>(null);
  const [answerKeyPaste, setAnswerKeyPaste] = useState('');
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState<Subject>('Biology');
  const [mode, setMode] = useState<QuizMode>('structured');
  const [batchSize, setBatchSize] = useState<number>(3);
  const [pageStart, setPageStart] = useState<string>('1');
  const [pageEnd, setPageEnd] = useState<string>('');
  const [totalPdfPages, setTotalPdfPages] = useState<number | null>(null);

  const [processing, setProcessing] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');

  const handleMainPdfChange = async (file: File | null) => {
    setErrorMsg('');
    setPdfFile(file);
    if (!file) {
      setTotalPdfPages(null);
      return;
    }
    if (!title.trim()) {
      setTitle(file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim());
    }
    try {
      const doc = await loadPdfDocument(file);
      setTotalPdfPages(doc.numPages);
      setPageStart('1');
      setPageEnd(String(doc.numPages));
    } catch (err) {
      console.error(err);
      setErrorMsg('Could not read that PDF file. Please verify it is a valid, unlocked PDF.');
    }
  };

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!user) {
      enterLocalMode();
    }
    const activeUser = user ?? {
      uid: 'local-student',
      displayName: 'Personal Workspace',
      email: 'Stored locally in this browser (IndexedDB)',
      photoURL: null,
      mode: 'local' as const,
    };

    if (!pdfFile) {
      setErrorMsg('Please select a Question PDF first.');
      return;
    }

    setProcessing(true);
    setProgressPct(4);

    try {
      setStatusMessage('Loading PDF document...');
      const pdfDoc = await loadPdfDocument(pdfFile);
      const start = Math.max(1, Math.min(pdfDoc.numPages, Number.parseInt(pageStart, 10) || 1));
      const end = Math.max(
        start,
        Math.min(pdfDoc.numPages, Number.parseInt(pageEnd, 10) || pdfDoc.numPages),
      );
      const totalSelected = end - start + 1;

      const parsedKeyMap = parseAnswerKeyText(answerKeyPaste);
      let keyHintText = answerKeyPaste.trim();

      if (answerKeyFile) {
        setStatusMessage('Reading optional Answer Key PDF...');
        const extractedKey = await extractTextFromPdf(answerKeyFile);
        const pdfKeyMap = parseAnswerKeyText(extractedKey);
        Object.assign(parsedKeyMap, pdfKeyMap);
        keyHintText = [keyHintText, extractedKey].filter(Boolean).join('\n\n');
      }

      const renderedPages: Record<number, string> = {};
      const allPagePayloads: ParsedPagePayload[] = [];

      for (let p = start; p <= end; p++) {
        setStatusMessage(`Rendering PDF page ${p} of ${end}...`);
        const rendered = await renderPdfPageToDataUrl(pdfDoc, p, {
          scale: mode === 'omr' ? 1.5 : 1.35,
          maxWidth: mode === 'omr' ? 1320 : 1200,
          quality: mode === 'omr' ? 0.78 : 0.74,
          format: 'image/jpeg',
        });
        renderedPages[p] = rendered.dataUrl;
        allPagePayloads.push({ pageNumber: p, imageDataUrl: rendered.dataUrl });
        setProgressPct(Math.round(((p - start + 1) / totalSelected) * (mode === 'omr' ? 85 : 30)));
      }

      const quizId = `quiz-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      let questions: QuizQuestion[] = [];

      if (mode === 'omr') {
        setStatusMessage('Building Image / OMR quiz deck...');
        questions = allPagePayloads.map((pg, idx) => {
          const qNum = idx + 1;
          const mappedAns: OptionNumber = parsedKeyMap[qNum] ?? 1;
          return {
            id: `omr-p${pg.pageNumber}`,
            index: idx,
            qNum,
            exercise: 'OMR Page',
            topic: `Page ${pg.pageNumber}`,
            question: `Refer to the scanned PDF page ${pg.pageNumber} below and mark the correct option (1–4).`,
            options: ['Option (1)', 'Option (2)', 'Option (3)', 'Option (4)'],
            answer: mappedAns,
            explanation: parsedKeyMap[qNum]
              ? `Official answer key mapped as Option (${mappedAns}). Add your own note in Verification Studio if desired.`
              : 'Update the official answer key and explanation in Verification Studio.',
            imageDataUri: pg.imageDataUrl,
            pageNumber: pg.pageNumber,
            hasDiagram: true,
          };
        });
        setProgressPct(92);
      } else {
        // Smart Structured Quiz Mode using Gemini 3.5 Flash Lite (with automatic model fallback)
        const chunkSize = Math.max(1, Math.min(4, batchSize));
        const activeModel = settings.geminiModel || 'gemini-3.5-flash-lite';
        let rawQuestions: QuizQuestion[] = [];

        for (let i = 0; i < allPagePayloads.length; i += chunkSize) {
          const batch = allPagePayloads.slice(i, i + chunkSize);
          const firstPg = batch[0].pageNumber;
          const lastPg = batch[batch.length - 1].pageNumber;
          setStatusMessage(
            `Parsing pages ${firstPg}–${lastPg} of ${end} with ${activeModel}...`,
          );

          const batchResult = await parsePdfBatchWithRetry({
            apiKey: settings.geminiApiKey || undefined,
            model: settings.geminiModel || undefined,
            subject,
            pages: batch,
            answerKeyHint: keyHintText || undefined,
            onModelFallback: (failedModel, nextModel) => {
              setStatusMessage(
                `Model ${failedModel} unavailable (404). Retrying with ${nextModel}...`,
              );
            },
            onRetryWait: (attempt, waitSec) => {
              setStatusMessage(
                `Rate limit (429) hit on pages ${firstPg}–${lastPg}. Retrying in ${waitSec}s (attempt ${attempt})...`,
              );
            },
          });

          rawQuestions = rawQuestions.concat(batchResult);
          const done = Math.min(allPagePayloads.length, i + batch.length);
          setProgressPct(30 + Math.round((done / allPagePayloads.length) * 62));
        }

        if (rawQuestions.length === 0) {
          throw new Error(
            'Gemini returned 0 questions for the selected pages. Try Image / OMR mode for scanned PDFs or verify your page range.',
          );
        }

        // Apply exact Answer Key overrides from paste box / key PDF when matched by qNum
        questions = rawQuestions.map((q, idx) => ({
          ...q,
          id: `q-${idx + 1}`,
          index: idx,
          answer: parsedKeyMap[q.qNum] ?? q.answer,
        }));
      }

      setStatusMessage('Caching PDF pages for drag-to-crop Verification Studio...');
      await saveDraftPages(quizId, renderedPages);

      const meta = buildQuizMetaFromQuestions({
        id: quizId,
        title: title.trim() || pdfFile.name.replace(/\.pdf$/i, ''),
        subject,
        mode,
        questions,
        verified: false,
        pageCount: totalSelected,
      });

      setStatusMessage('Saving draft deck...');
      await saveQuiz(activeUser, meta, questions);
      setProgressPct(100);
      toast(`Extracted ${questions.length} question${questions.length === 1 ? '' : 's'} — review before locking in.`, 'success');
      router.push(`/verify/?id=${encodeURIComponent(quizId)}`);
    } catch (err) {
      console.error(err);
      const message = err instanceof Error ? err.message : 'PDF ingestion failed.';
      setErrorMsg(message);
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas">
      <TopNav backHref="/" backLabel="Library" />

      <main className="mx-auto max-w-3xl px-3 py-6 sm:px-5 sm:py-8">
        <div className="mb-6">
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink">
            AI PDF Ingestion Studio
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Upload any Allen / PW / Aakash module, DPP, or PYQ sheet. Review everything inside the
            Zero-Error Verification Studio before saving.
          </p>
        </div>

        <form
          onSubmit={handleStart}
          className="space-y-6 rounded-2xl border border-line bg-surface p-5 sm:p-7"
        >
          {/* Main Question PDF */}
          <div className="space-y-2">
            <label className="block text-sm font-medium text-ink">
              Question PDF <span className="text-wrong-text">*</span>
            </label>
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-line-strong bg-canvas px-4 py-8 text-center transition hover:border-accent hover:bg-accent-soft/30">
              <FileUp className="mb-2 h-7 w-7 text-accent" />
              <span className="text-sm font-medium text-ink">
                {pdfFile ? pdfFile.name : 'Click to choose NEET Question PDF'}
              </span>
              <span className="mt-1 text-xs text-ink-muted">
                {totalPdfPages
                  ? `${totalPdfPages} pages detected · ${(pdfFile!.size / (1024 * 1024)).toFixed(2)} MB`
                  : '1-column, 2-column, or scanned PDFs supported'}
              </span>
              <input
                type="file"
                accept="application/pdf"
                className="sr-only"
                onChange={(e) => handleMainPdfChange(e.target.files?.[0] ?? null)}
              />
            </label>
          </div>

          {/* Mode Selection */}
          <div className="space-y-2">
            <span className="block text-sm font-medium text-ink">Extraction Mode</span>
            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setMode('structured')}
                className={`rounded-xl border p-4 text-left transition ${
                  mode === 'structured'
                    ? 'border-accent bg-accent-soft/50'
                    : 'border-line bg-canvas hover:bg-subtle'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 font-display text-sm font-semibold text-ink">
                    <Sparkles className="h-4 w-4 text-accent" />
                    Smart Structured Quiz
                  </span>
                  <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    Default
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                  Gemini 3.5 Flash Lite extracts clean PPT questions, PYQ tags, topics, and unique
                  NCERT explanations in 3–4 page batches.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setMode('omr')}
                className={`rounded-xl border p-4 text-left transition ${
                  mode === 'omr'
                    ? 'border-accent bg-accent-soft/50'
                    : 'border-line bg-canvas hover:bg-subtle'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 font-display text-sm font-semibold text-ink">
                    <ImageIcon className="h-4 w-4 text-ink-secondary" />
                    Image / OMR Fallback
                  </span>
                  <span className="rounded border border-line bg-surface px-1.5 py-0.5 text-[10px] font-medium text-ink-muted">
                    No API Key
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                  Renders PDF pages directly as crisp images with interactive (1)(2)(3)(4) OMR
                  buttons and +4 / -1 scoring. Great for heavy Physics/Organic diagrams.
                </p>
              </button>
            </div>
          </div>

          {/* API Key reminder when Smart Structured mode selected and no local key */}
          {mode === 'structured' && !settings.geminiApiKey ? (
            <div className="flex flex-col gap-2 rounded-lg border border-pyq-border bg-pyq-bg px-3.5 py-3 text-xs text-pyq-text sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2">
                <KeyRound className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  On GitHub Pages / Netlify static hosting, add your free{' '}
                  <strong>Gemini API Key</strong> in Settings before parsing. (Locally,{' '}
                  <span className="font-mono">.env.local</span> works automatically.)
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="shrink-0 rounded-md border border-pyq-border bg-surface px-2.5 py-1 font-semibold text-ink hover:bg-subtle"
              >
                Add Key
              </button>
            </div>
          ) : null}

          {/* Title, Subject & Page Range */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor="quiz-title" className="block text-sm font-medium text-ink">
                Deck Title
              </label>
              <input
                id="quiz-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Allen Module — Human Physiology PYQs"
                className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="quiz-subject" className="block text-sm font-medium text-ink">
                Subject
              </label>
              <select
                id="quiz-subject"
                value={subject}
                onChange={(e) => setSubject(e.target.value as Subject)}
                className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
              >
                <option value="Biology">Biology</option>
                <option value="Physics">Physics</option>
                <option value="Chemistry">Chemistry</option>
              </select>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1.5">
                <label htmlFor="pg-start" className="block text-xs font-medium text-ink-secondary">
                  From Pg
                </label>
                <input
                  id="pg-start"
                  type="number"
                  min={1}
                  max={totalPdfPages ?? 500}
                  value={pageStart}
                  onChange={(e) => setPageStart(e.target.value)}
                  className="w-full rounded-lg border border-line bg-canvas px-2.5 py-2 font-mono text-sm text-ink focus:border-accent focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="pg-end" className="block text-xs font-medium text-ink-secondary">
                  To Pg
                </label>
                <input
                  id="pg-end"
                  type="number"
                  min={1}
                  max={totalPdfPages ?? 500}
                  value={pageEnd}
                  onChange={(e) => setPageEnd(e.target.value)}
                  placeholder={totalPdfPages ? String(totalPdfPages) : 'All'}
                  className="w-full rounded-lg border border-line bg-canvas px-2.5 py-2 font-mono text-sm text-ink focus:border-accent focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="batch-sz" className="block text-xs font-medium text-ink-secondary">
                  Batch
                </label>
                <select
                  id="batch-sz"
                  value={batchSize}
                  onChange={(e) => setBatchSize(Number(e.target.value))}
                  disabled={mode === 'omr'}
                  className="w-full rounded-lg border border-line bg-canvas px-2 py-2 font-mono text-sm text-ink focus:border-accent focus:outline-none disabled:opacity-50"
                >
                  <option value={2}>2p</option>
                  <option value={3}>3p</option>
                  <option value={4}>4p</option>
                </select>
              </div>
            </div>
          </div>

          {/* Optional Answer Key Paste Box + Key PDF */}
          <div className="space-y-3 border-t border-line pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="ans-key-paste" className="text-sm font-medium text-ink">
                Official Answer Key (Optional)
              </label>
              <label className="cursor-pointer rounded-md border border-line bg-canvas px-2.5 py-1 text-xs font-medium text-ink-secondary transition hover:bg-subtle hover:text-ink">
                {answerKeyFile ? `Key PDF: ${answerKeyFile.name}` : '+ Attach Answer Key PDF'}
                <input
                  type="file"
                  accept="application/pdf"
                  className="sr-only"
                  onChange={(e) => setAnswerKeyFile(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>
            <textarea
              id="ans-key-paste"
              rows={3}
              value={answerKeyPaste}
              onChange={(e) => setAnswerKeyPaste(e.target.value)}
              placeholder="Paste formats like: 1-2, 2-4, 3-1, 4-3  or  1.B 2.A 3.C 4.D"
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
            />
            {answerKeyPaste.trim() ? (
              <p className="inline-flex items-center gap-1.5 text-xs text-accent">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Detected {Object.keys(parseAnswerKeyText(answerKeyPaste)).length} answer key entries
              </p>
            ) : null}
          </div>

          {/* Error banner */}
          {errorMsg ? (
            <div className="flex items-start gap-2 rounded-lg border border-wrong-border bg-wrong-bg px-3.5 py-3 text-xs text-wrong-text sm:text-sm">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          ) : null}

          {/* Progress indicator */}
          {processing ? (
            <div className="space-y-2 rounded-xl border border-line bg-canvas p-4">
              <div className="flex items-center justify-between text-xs font-medium text-ink">
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                  {statusMessage}
                </span>
                <span className="font-mono text-ink-muted">{progressPct}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-subtle">
                <div
                  className="h-full rounded-full bg-accent transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-3 border-t border-line pt-4">
            <button
              type="submit"
              disabled={processing || !pdfFile}
              className="inline-flex items-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              {processing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Processing...
                </>
              ) : (
                <>
                  {mode === 'omr' ? 'Generate OMR Deck' : 'Parse & Open Verification Studio'}
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
