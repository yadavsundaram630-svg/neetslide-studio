'use client';

import React, { useMemo } from 'react';
import katex from 'katex';

interface FormattedStemProps {
  text: string;
  highlightTraps?: boolean;
  className?: string;
}

const TRAP_WORD_REGEX =
  /\b(NOT|INCORRECT|EXCEPT|WRONG|FALSE|ONLY|PROKARYOTES|EUKARYOTES|LEAST|HIGHEST)\b/gi;

// Matches display $$...$$ first, then inline $...$ (non-empty, no leading/trailing space trap)
const MATH_SEGMENT_REGEX = /(\$\$[\s\S]+?\$\$|\$(?!\s)(?:\\.|[^$\\\n])+?(?<!\s)\$)/g;

type Segment =
  | { type: 'text'; value: string }
  | { type: 'inline_math'; value: string }
  | { type: 'display_math'; value: string };

function splitMathSegments(input: string): Segment[] {
  const segments: Segment[] = [];
  let lastIndex = 0;

  MATH_SEGMENT_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = MATH_SEGMENT_REGEX.exec(input)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: 'text', value: input.slice(lastIndex, match.index) });
    }
    const token = match[0];
    if (token.startsWith('$$') && token.endsWith('$$')) {
      segments.push({ type: 'display_math', value: token.slice(2, -2).trim() });
    } else if (token.startsWith('$') && token.endsWith('$')) {
      segments.push({ type: 'inline_math', value: token.slice(1, -1).trim() });
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < input.length) {
    segments.push({ type: 'text', value: input.slice(lastIndex) });
  }

  return segments;
}

function renderTextWithTraps(text: string, highlightTraps: boolean, keyPrefix: string) {
  if (!highlightTraps) return text;

  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  TRAP_WORD_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = TRAP_WORD_REGEX.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    nodes.push(
      <mark
        key={`${keyPrefix}-${match.index}`}
        className="rounded-sm bg-amber-100/90 px-0.5 font-semibold text-amber-900 underline decoration-amber-500 decoration-2 underline-offset-2 dark:bg-amber-950/80 dark:text-amber-200 dark:decoration-amber-400"
      >
        {match[0]}
      </mark>,
    );
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes.length > 0 ? nodes : text;
}

function safeRenderKatex(latex: string, displayMode: boolean): string | null {
  try {
    return katex.renderToString(latex, {
      displayMode,
      throwOnError: false,
      strict: 'ignore',
      trust: false,
    });
  } catch {
    return null;
  }
}

/**
 * Reusable textbook-grade stem/option/explanation renderer:
 * - Safely renders inline `$...$` and display `$$...$$` LaTeX via KaTeX
 * - Falls back cleanly to plain text on malformed LaTeX (never crashes a slide)
 * - Optionally highlights high-risk NEET exam trap words in subtle amber
 */
export function FormattedStem({
  text,
  highlightTraps = false,
  className = '',
}: FormattedStemProps) {
  const segments = useMemo(() => splitMathSegments(text || ''), [text]);

  if (!text) return null;

  return (
    <span className={className}>
      {segments.map((seg, idx) => {
        if (seg.type === 'display_math') {
          const html = safeRenderKatex(seg.value, true);
          if (!html) {
            return (
              <code key={idx} className="my-1 block overflow-x-auto font-mono text-sm">
                {`$$${seg.value}$$`}
              </code>
            );
          }
          return (
            <span
              key={idx}
              className="my-2 block overflow-x-auto text-center"
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        }

        if (seg.type === 'inline_math') {
          const html = safeRenderKatex(seg.value, false);
          if (!html) {
            return (
              <code key={idx} className="font-mono text-[0.92em]">
                {`$${seg.value}$`}
              </code>
            );
          }
          return (
            <span
              key={idx}
              className="inline-block align-middle"
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        }

        return (
          <React.Fragment key={idx}>
            {renderTextWithTraps(seg.value, highlightTraps, `t-${idx}`)}
          </React.Fragment>
        );
      })}
    </span>
  );
}
