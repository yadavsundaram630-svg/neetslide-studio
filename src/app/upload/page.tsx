'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  FileUp,
  KeyRound,
  Sparkles,
  Image as ImageIcon,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ArrowRight,
  RotateCcw,
  Trash2,
  Crop,
  X,
} from 'lucide-react';
import { TopNav } from '@/components/TopNav';
import { DiagramCropper } from '@/components/DiagramCropper';
import { useApp } from '@/components/AppProvider';
import {
  extractTextFromPdf,
  loadPdfDocument,
  renderPdfPageToDataUrl,
} from '@/lib/pdf';
import { parseAnswerKeyText } from '@/lib/answer-key';
import { parsePdfBatchWithRetry, type ParsedPagePayload } from '@/lib/gemini';
import { buildKeyPoolFromSettings } from '@/lib/aiClient';
import { extractAiErrorDiagnostic, formatFriendlyAiError } from '@/lib/aiRouter';
import { detectSubjectFromText } from '@/lib/subject-detect';
import { runThreeWayVerification } from '@/lib/verify-three-way';
import {
  autoCropDiagramsForPdfPages,
  type DetectedDiagramItem,
} from '@/lib/diagram-autocrop';
import {
  buildQuizMetaFromQuestions,
  deleteUploadResume,
  getLatestUploadResume,
  getUploadResume,
  saveDraftPages,
  saveQuiz,
  saveUploadResume,
} from '@/lib/storage';
import type {
  OptionNumber,
  QuizMeta,
  QuizMode,
  QuizQuestion,
  Subject,
  UploadResumeDraft,
} from '@/types/quiz';

const SUBJECT_OPTIONS: Array<{
  id: Subject;
  label: string;
  activeClass: string;
  dotClass: string;
}> = [
  {
    id: 'Biology',
    label: 'Biology',
    activeClass:
      'border-emerald-500 bg-emerald-50 text-emerald-800 dark:border-emerald-500/80 dark:bg-emerald-950/60 dark:text-emerald-200',
    dotClass: 'bg-emerald-500',
  },
  {
    id: 'Physics',
    label: 'Physics',
    activeClass:
      'border-cyan-500 bg-cyan-50 text-cyan-800 dark:border-cyan-500/80 dark:bg-cyan-950/60 dark:text-cyan-200',
    dotClass: 'bg-cyan-500',
  },
  {
    id: 'Chemistry',
    label: 'Chemistry',
    activeClass:
      'border-amber-500 bg-amber-50 text-amber-800 dark:border-amber-500/80 dark:bg-amber-950/60 dark:text-amber-200',
    dotClass: 'bg-amber-500',
  },
];

function makeResumeKey(fileName: string, fileSize: number, fromPage: number, toPage: number) {
  return `${fileName}_${fileSize}_${fromPage}_${toPage}`;
}

function UploadStudioInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const querySubjectParam = searchParams.get('subject');
  const querySubject: Subject | null =
    querySubjectParam === 'Biology' ||
    querySubjectParam === 'Physics' ||
    querySubjectParam === 'Chemistry'
      ? querySubjectParam
      : null;

  const { user, settings, setSettingsOpen, toast, enterLocalMode } = useApp();

  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [answerKeyFile, setAnswerKeyFile] = useState<File | null>(null);
  const [answerKeyPaste, setAnswerKeyPaste] = useState('');
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState<Subject>(querySubject ?? 'Biology');
  const [subjectAutoSuggested, setSubjectAutoSuggested] = useState(false);
  const [subjectManuallyPicked, setSubjectManuallyPicked] = useState(Boolean(querySubject));
  const [mode, setMode] = useState<QuizMode>('structured');
  const [batchSize, setBatchSize] = useState<number>(2);
  const [pageStart, setPageStart] = useState<string>('1');
  const [pageEnd, setPageEnd] = useState<string>('');
  const [totalPdfPages, setTotalPdfPages] = useState<number | null>(null);

  const [processing, setProcessing] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [errorDiagnostic, setErrorDiagnostic] = useState('');

  // v2 Resumable batch draft state
  const [pendingResume, setPendingResume] = useState<UploadResumeDraft | null>(null);

  // AI Auto-Crop Detected Diagrams Preview state
  const [diagramPreview, setDiagramPreview] = useState<{
    quizId: string;
    meta: QuizMeta;
    questions: QuizQuestion[];
    detected: DetectedDiagramItem[];
    highResPages: Record<number, string>;
    summaryToast: string;
  } | null>(null);
  const [recropTarget, setRecropTarget] = useState<DetectedDiagramItem | null>(null);
  const [savingFinal, setSavingFinal] = useState(false);

  useEffect(() => {
    getLatestUploadResume()
      .then((draft) => {
        if (draft && draft.nextPage <= draft.toPage) {
          setPendingResume(draft);
        }
      })
      .catch(() => {});
  }, []);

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
    let detectedFromName = detectSubjectFromText(file.name);
    if (!subjectManuallyPicked && detectedFromName.confidence === 'high') {
      setSubject(detectedFromName.subject);
      setSubjectAutoSuggested(true);
    }
    try {
      const doc = await loadPdfDocument(file);
      setTotalPdfPages(doc.numPages);
      setPageStart('1');
      setPageEnd(String(doc.numPages));

      if (!subjectManuallyPicked && detectedFromName.confidence !== 'high') {
        try {
          const p1 = await doc.getPage(1);
          const textContent = await p1.getTextContent();
          const p1Text = textContent.items
            .map((item) => ('str' in item ? item.str : ''))
            .join(' ');
          detectedFromName = detectSubjectFromText(`${file.name} ${p1Text}`);
          setSubject(detectedFromName.subject);
          setSubjectAutoSuggested(true);
        } catch {
          // ignore text peek failure on scanned PDFs
        }
      }

      // Auto-check for matching resume draft
      const key = makeResumeKey(file.name, file.size, 1, doc.numPages);
      const match = await getUploadResume(key).catch(() => null);
      if (match && match.nextPage <= match.toPage) {
        setPendingResume(match);
        setTitle(match.title);
        setSubject(match.subject);
        setSubjectAutoSuggested(false);
        setAnswerKeyPaste(match.answerKeyPaste);
        setBatchSize(match.batchSize);
        toast(`Found saved progress — ready to resume from page ${match.nextPage}.`, 'info');
      }
    } catch (err) {
      console.error(err);
      setErrorMsg('Could not read that PDF file. Please verify it is a valid, unlocked PDF.');
    }
  };

  const handleDiscardResume = async () => {
    if (!pendingResume) return;
    await deleteUploadResume(pendingResume.key).catch(() => {});
    setPendingResume(null);
    setErrorMsg('');
    toast('Saved upload draft discarded.');
  };

  const runParsing = async (resumeFrom?: UploadResumeDraft) => {
    setErrorMsg('');
    setErrorDiagnostic('');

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

    const usingCachedResumeOnly = Boolean(resumeFrom && !pdfFile);

    if (!pdfFile && !resumeFrom) {
      setErrorMsg('Please select a Question PDF first.');
      return;
    }

    setProcessing(true);
    setProgressPct(resumeFrom ? Math.round(((resumeFrom.completedPages.length) / Math.max(1, resumeFrom.toPage - resumeFrom.fromPage + 1)) * 90) : 4);

    let currentResumeKey = resumeFrom?.key || '';

    try {
      const effectiveSubject = resumeFrom?.subject ?? subject;
      const effectiveTitle = (resumeFrom?.title ?? title).trim() || (pdfFile?.name.replace(/\.pdf$/i, '') ?? 'Untitled NEET Quiz');
      const effectiveBatch = Math.max(1, Math.min(4, resumeFrom?.batchSize ?? batchSize));
      const effectiveAnswerKey = resumeFrom?.answerKeyPaste ?? answerKeyPaste;

      const parsedKeyMap = parseAnswerKeyText(effectiveAnswerKey);
      let keyHintText = effectiveAnswerKey.trim();

      if (answerKeyFile) {
        setStatusMessage('Reading optional Answer Key PDF...');
        const extractedKey = await extractTextFromPdf(answerKeyFile);
        const pdfKeyMap = parseAnswerKeyText(extractedKey);
        Object.assign(parsedKeyMap, pdfKeyMap);
        keyHintText = [keyHintText, extractedKey].filter(Boolean).join('\n\n');
      }

      let start = 1;
      let end = 1;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let loadedPdfDoc: any = null;
      const renderedPages: Record<number, string> = resumeFrom ? { ...resumeFrom.renderedPages } : {};
      const allPagePayloads: ParsedPagePayload[] = [];

      if (usingCachedResumeOnly && resumeFrom) {
        start = resumeFrom.fromPage;
        end = resumeFrom.toPage;
        for (let p = start; p <= end; p++) {
          if (renderedPages[p]) {
            allPagePayloads.push({ pageNumber: p, imageDataUrl: renderedPages[p] });
          }
        }
        if (allPagePayloads.length < end - start + 1) {
          throw new Error(
            'Re-select the same PDF file to render remaining pages before resuming.',
          );
        }
      } else if (pdfFile) {
        setStatusMessage('Loading PDF document...');
        const pdfDoc = await loadPdfDocument(pdfFile);
        loadedPdfDoc = pdfDoc;
        start = resumeFrom
          ? resumeFrom.fromPage
          : Math.max(1, Math.min(pdfDoc.numPages, Number.parseInt(pageStart, 10) || 1));
        end = resumeFrom
          ? resumeFrom.toPage
          : Math.max(
              start,
              Math.min(pdfDoc.numPages, Number.parseInt(pageEnd, 10) || pdfDoc.numPages),
            );
        const totalSelected = end - start + 1;
        currentResumeKey = makeResumeKey(pdfFile.name, pdfFile.size, start, end);

        for (let p = start; p <= end; p++) {
          if (renderedPages[p]) {
            allPagePayloads.push({ pageNumber: p, imageDataUrl: renderedPages[p] });
            continue;
          }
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
      }

      const quizId = `quiz-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      let questions: QuizQuestion[] = [];

      if (mode === 'omr' && !resumeFrom) {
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
        // Resumable small-batch parsing (1–2 pages per request) with multi-model + multi-key failover
        const completedSet = new Set<number>(resumeFrom?.completedPages ?? []);
        let rawQuestions: QuizQuestion[] = resumeFrom ? [...resumeFrom.questions] : [];
        const remainingPayloads = allPagePayloads.filter((p) => !completedSet.has(p.pageNumber));
        const activeModel = settings.geminiModel || 'gemini-2.5-flash-lite';
        const cappedBatch = Math.min(2, Math.max(1, effectiveBatch));

        // Save initial draft right away so rendered pages persist for resume
        if (currentResumeKey) {
          const initDraft: UploadResumeDraft = {
            key: currentResumeKey,
            fileName: resumeFrom?.fileName ?? pdfFile?.name ?? 'module.pdf',
            fileSize: resumeFrom?.fileSize ?? pdfFile?.size ?? 0,
            title: effectiveTitle,
            subject: effectiveSubject,
            fromPage: start,
            toPage: end,
            batchSize: cappedBatch,
            answerKeyPaste: effectiveAnswerKey,
            completedPages: Array.from(completedSet),
            nextPage: remainingPayloads[0]?.pageNumber ?? start,
            questions: rawQuestions,
            renderedPages,
            updatedAt: Date.now(),
          };
          await saveUploadResume(initDraft).catch(() => {});
          setPendingResume(initDraft);
        }

        for (let i = 0; i < remainingPayloads.length; i += cappedBatch) {
          const batch = remainingPayloads.slice(i, i + cappedBatch);
          const firstPg = batch[0].pageNumber;
          const lastPg = batch[batch.length - 1].pageNumber;
          setStatusMessage(
            firstPg === lastPg
              ? `Parsing page ${firstPg} of ${end} with ${activeModel}...`
              : `Parsing pages ${firstPg}–${lastPg} of ${end} with ${activeModel}...`,
          );

          const batchResult = await parsePdfBatchWithRetry({
            pool: {
              geminiKey1: settings.geminiApiKey || undefined,
              geminiKey2: settings.geminiApiKey2 || undefined,
              groqKey: settings.groqApiKey || undefined,
              openrouterKey: settings.openrouterApiKey || undefined,
              preferredGeminiModel: settings.geminiModel || undefined,
            },
            subject: effectiveSubject,
            pages: batch,
            answerKeyHint: keyHintText || undefined,
            onAiMeta: (m) => {
              if (m.failoversCount > 0) {
                toast(`Powered by ${m.usedLabel} (${m.modelUsed})`, 'info');
              }
            },
            onModelFallback: (failedModel, nextModel) => {
              setStatusMessage(
                `Model ${failedModel} busy/unavailable. Retrying with ${nextModel}...`,
              );
            },
            onRetryWait: (attempt, waitSec) => {
              setStatusMessage(
                `AI server busy on page${firstPg === lastPg ? ` ${firstPg}` : `s ${firstPg}–${lastPg}`}. Retrying chunk in ${waitSec}s (attempt ${attempt})...`,
              );
            },
          });

          rawQuestions = rawQuestions.concat(batchResult);
          for (const bp of batch) completedSet.add(bp.pageNumber);

          const nextPayload = remainingPayloads[i + cappedBatch];
          const updatedDraft: UploadResumeDraft = {
            key: currentResumeKey,
            fileName: resumeFrom?.fileName ?? pdfFile?.name ?? 'module.pdf',
            fileSize: resumeFrom?.fileSize ?? pdfFile?.size ?? 0,
            title: effectiveTitle,
            subject: effectiveSubject,
            fromPage: start,
            toPage: end,
            batchSize: cappedBatch,
            answerKeyPaste: effectiveAnswerKey,
            completedPages: Array.from(completedSet),
            nextPage: nextPayload ? nextPayload.pageNumber : end + 1,
            questions: rawQuestions,
            renderedPages,
            updatedAt: Date.now(),
          };
          await saveUploadResume(updatedDraft).catch(() => {});
          setPendingResume(updatedDraft);

          const totalCount = Math.max(1, allPagePayloads.length);
          setProgressPct(30 + Math.round((completedSet.size / totalCount) * 62));
        }

        if (rawQuestions.length === 0) {
          throw new Error(
            'Gemini returned 0 questions for the selected pages. Try Image / OMR mode for scanned PDFs or verify your page range.',
          );
        }

        questions = rawQuestions.map((q, idx) => ({
          ...q,
          id: `q-${idx + 1}`,
          index: idx,
          answer: parsedKeyMap[q.qNum] ?? q.answer,
        }));
      }

      let verifySummaryToast = `Extracted ${questions.length} question${questions.length === 1 ? '' : 's'} — review before locking in.`;
      let detectedDiagrams: DetectedDiagramItem[] = [];
      let highResPages: Record<number, string> = {};

      if (mode === 'structured' || resumeFrom) {
        setStatusMessage('Running 3-way question & answer key verification...');
        const verified = await runThreeWayVerification({
          questions,
          subject: effectiveSubject,
          pool: buildKeyPoolFromSettings(settings),
          rawAnswerKeyText: keyHintText,
          onProgress: (msg) => setStatusMessage(msg),
        });
        questions = verified.questions;
        verifySummaryToast = `Verified: ${verified.verifiedCount}/${questions.length} (3/3) • Needs Review: ${verified.needsReviewCount}`;

        if (loadedPdfDoc) {
          setStatusMessage('Scanning PDF pages at high-res (2.0×) for diagrams...');
          const autoDiag = await autoCropDiagramsForPdfPages({
            pdfDoc: loadedPdfDoc,
            questions,
            pool: buildKeyPoolFromSettings(settings),
            onProgress: (msg) => setStatusMessage(msg),
          });
          questions = autoDiag.questions;
          detectedDiagrams = autoDiag.detected;
          highResPages = autoDiag.highResPages;
          if (detectedDiagrams.length > 0) {
            verifySummaryToast += ` • ${detectedDiagrams.length} diagram${detectedDiagrams.length === 1 ? '' : 's'} cropped`;
          }
        }
      }

      setStatusMessage('Caching PDF pages for drag-to-crop Verification Studio...');
      await saveDraftPages(quizId, { ...renderedPages, ...highResPages });

      const meta = buildQuizMetaFromQuestions({
        id: quizId,
        title: effectiveTitle,
        subject: effectiveSubject,
        mode: resumeFrom ? 'structured' : mode,
        questions,
        verified: false,
        pageCount: end - start + 1,
      });

      setStatusMessage('Saving draft deck...');
      await saveQuiz(activeUser, meta, questions);

      // Clear resume draft automatically after saving successfully
      if (currentResumeKey) {
        await deleteUploadResume(currentResumeKey).catch(() => {});
        setPendingResume(null);
      }

      setProgressPct(100);
      if (detectedDiagrams.length > 0) {
        setDiagramPreview({
          quizId,
          meta,
          questions,
          detected: detectedDiagrams,
          highResPages: { ...renderedPages, ...highResPages },
          summaryToast: verifySummaryToast,
        });
        toast(`Detected & cropped ${detectedDiagrams.length} diagram(s)! Review below before continuing.`, 'success');
      } else {
        toast(verifySummaryToast, 'success');
        router.push(`/verify/?id=${encodeURIComponent(quizId)}`);
      }
    } catch (err) {
      console.error(err);
      setErrorMsg(formatFriendlyAiError(err));
      setErrorDiagnostic(extractAiErrorDiagnostic(err));
    } finally {
      setProcessing(false);
    }
  };

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    await runParsing();
  };

  const handleRemoveDiagram = (item: DetectedDiagramItem) => {
    setDiagramPreview((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        detected: prev.detected.filter((d) => d.id !== item.id),
        questions: prev.questions.map((q) =>
          q.id === item.questionId ? { ...q, imageDataUri: undefined, hasDiagram: false } : q,
        ),
      };
    });
    toast(`Removed diagram from Q${item.questionNumber}.`);
  };

  const handleApplyRecrop = (dataUrl: string) => {
    if (!recropTarget) return;
    setDiagramPreview((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        detected: prev.detected.map((d) =>
          d.id === recropTarget.id ? { ...d, dataUrl } : d,
        ),
        questions: prev.questions.map((q) =>
          q.id === recropTarget.questionId ? { ...q, imageDataUri: dataUrl, hasDiagram: true } : q,
        ),
      };
    });
    toast(`Updated crop for Q${recropTarget.questionNumber}.`, 'success');
    setRecropTarget(null);
  };

  const handleContinueAfterDiagrams = async () => {
    if (!diagramPreview) return;
    setSavingFinal(true);
    try {
      const activeUser = user ?? {
        uid: 'local-student',
        displayName: 'Personal Workspace',
        email: 'Stored locally in this browser (IndexedDB)',
        photoURL: null,
        mode: 'local' as const,
      };
      await saveQuiz(activeUser, diagramPreview.meta, diagramPreview.questions);
      toast(diagramPreview.summaryToast, 'success');
      router.push(`/verify/?id=${encodeURIComponent(diagramPreview.quizId)}`);
    } catch {
      toast('Could not save updated diagram crops.', 'error');
    } finally {
      setSavingFinal(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas">
      <TopNav backHref="/" backLabel="Library" />

      <main className="mx-auto max-w-3xl space-y-5 px-3 py-6 sm:px-5 sm:py-8">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink">
            AI PDF Ingestion Studio
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Upload any Allen / PW / Aakash module, DPP, or PYQ sheet. Progress saves after every
            batch so you can resume anytime without wasting API quota.
          </p>
        </div>

        {/* Detected Diagrams Preview & Safety Strip */}
        {diagramPreview ? (
          <section className="space-y-4 rounded-2xl border border-accent/40 bg-surface p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-ink">
                  Detected Diagrams ({diagramPreview.detected.length})
                </h2>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  {diagramPreview.summaryToast} — Remove any bogus crop or re-crop directly from
                  its PDF page before continuing.
                </p>
              </div>
              <button
                type="button"
                disabled={savingFinal}
                onClick={handleContinueAfterDiagrams}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white transition hover:bg-accent-hover disabled:opacity-60"
              >
                {savingFinal ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving...
                  </>
                ) : (
                  <>
                    Save & Open Verification Studio <ArrowRight className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            </div>

            {diagramPreview.detected.length === 0 ? (
              <p className="rounded-lg border border-dashed border-line bg-canvas px-4 py-6 text-center text-xs text-ink-muted">
                All auto-cropped diagrams removed. You can still manually crop inside Verification
                Studio.
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {diagramPreview.detected.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-canvas p-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="rounded bg-accent-soft px-2 py-0.5 font-mono font-bold text-accent">
                          Q{item.questionNumber} · Pg {item.pageNumber}
                        </span>
                        {item.section ? (
                          <span className="truncate font-mono text-[10px] text-ink-muted">
                            {item.section}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex h-36 items-center justify-center overflow-hidden rounded-lg border border-line bg-white p-2">
                        <img
                          src={item.dataUrl}
                          alt={item.label}
                          className="max-h-full w-auto max-w-full object-contain"
                        />
                      </div>
                      <p className="truncate text-xs font-medium text-ink">{item.label}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setRecropTarget(item)}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-subtle"
                      >
                        <Crop className="h-3.5 w-3.5 text-accent" /> Re-crop
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveDiagram(item)}
                        className="inline-flex items-center justify-center gap-1 rounded-lg border border-wrong-border/60 bg-wrong-bg px-2.5 py-1.5 text-xs font-medium text-wrong-text hover:opacity-90"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : null}

        {/* Re-crop Modal */}
        {recropTarget && diagramPreview?.highResPages[recropTarget.pageNumber] ? (
          <div
            className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-5"
            role="dialog"
            aria-modal="true"
          >
            <div className="max-h-[92vh] w-full max-w-3xl space-y-3 overflow-y-auto rounded-2xl border border-line bg-surface p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 border-b border-line pb-2.5">
                <div>
                  <h3 className="font-display text-sm font-bold text-ink">
                    Re-crop Diagram for Q{recropTarget.questionNumber} (Page {recropTarget.pageNumber})
                  </h3>
                  <p className="text-xs text-ink-secondary">{recropTarget.label}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setRecropTarget(null)}
                  className="rounded-lg border border-line p-1.5 text-ink-secondary hover:bg-subtle"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <DiagramCropper
                pageImageUrl={diagramPreview.highResPages[recropTarget.pageNumber]}
                onAttachCrop={(dataUrl) => handleApplyRecrop(dataUrl)}
              />
            </div>
          </div>
        ) : null}

        {/* v2 Resumable Parse Banner */}
        {pendingResume && !processing && pendingResume.nextPage <= pendingResume.toPage ? (
          <div className="flex flex-col gap-3 rounded-xl border border-pyq-border bg-pyq-bg p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs text-pyq-text sm:text-sm">
              <p className="font-display font-semibold">
                Paused upload found: {pendingResume.title}
              </p>
              <p className="mt-0.5 text-xs">
                {pendingResume.questions.length} Qs already extracted ({pendingResume.completedPages.length}/
                {pendingResume.toPage - pendingResume.fromPage + 1} pages done). Next page:{' '}
                <span className="font-mono font-semibold">Page {pendingResume.nextPage}</span>.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={handleDiscardResume}
                className="inline-flex items-center gap-1 rounded-lg border border-pyq-border bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary hover:bg-subtle hover:text-ink"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Discard
              </button>
              <button
                type="button"
                onClick={() => runParsing(pendingResume)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Resume from Page {pendingResume.nextPage}
              </button>
            </div>
          </div>
        ) : null}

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
                  Gemini 3.5 Flash Lite extracts clean PPT questions, KaTeX equations, PYQ tags,
                  topics, and unique NCERT explanations in 3–4 page resumable batches.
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

          {/* API Key reminder */}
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

            <div className="space-y-1.5 sm:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="block text-sm font-medium text-ink">
                  Subject Folder <span className="text-wrong-text">*</span>
                </span>
                {subjectAutoSuggested ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-accent/30 bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent">
                    <Sparkles className="h-3 w-3" /> Auto-suggested
                  </span>
                ) : null}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {SUBJECT_OPTIONS.map((opt) => {
                  const active = subject === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setSubject(opt.id);
                        setSubjectManuallyPicked(true);
                        setSubjectAutoSuggested(false);
                      }}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition sm:text-sm ${
                        active
                          ? opt.activeClass
                          : 'border-line bg-canvas text-ink-secondary hover:bg-subtle hover:text-ink'
                      }`}
                    >
                      <span
                        className={`h-2 w-2 rounded-full ${active ? opt.dotClass : 'bg-ink-muted/50'}`}
                        aria-hidden="true"
                      />
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 sm:col-span-2">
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
                  value={Math.min(2, batchSize)}
                  onChange={(e) => setBatchSize(Number(e.target.value))}
                  disabled={mode === 'omr'}
                  className="w-full rounded-lg border border-line bg-canvas px-2 py-2 font-mono text-sm text-ink focus:border-accent focus:outline-none disabled:opacity-50"
                >
                  <option value={1}>1p</option>
                  <option value={2}>2p</option>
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

          {/* Error banner + tiny muted diagnostic line + 1-tap Retry from failed batch */}
          {errorMsg ? (
            <div className="space-y-2 rounded-lg border border-wrong-border bg-wrong-bg px-3.5 py-3 text-xs text-wrong-text sm:text-sm">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-medium">{errorMsg}</p>
                  {errorDiagnostic ? (
                    <p className="font-mono text-[11px] text-wrong-text/75 opacity-80">
                      {errorDiagnostic}
                    </p>
                  ) : null}
                </div>
              </div>
              {pendingResume && pendingResume.nextPage <= pendingResume.toPage && !processing ? (
                <div className="flex justify-end pt-0.5">
                  <button
                    type="button"
                    onClick={() => runParsing(pendingResume)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-accent-hover"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Retry from failed batch (Pg {pendingResume.nextPage})
                  </button>
                </div>
              ) : null}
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

export default function UploadStudioPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-canvas text-sm text-ink-secondary">
          Loading Upload Studio...
        </div>
      }
    >
      <UploadStudioInner />
    </Suspense>
  );
}
