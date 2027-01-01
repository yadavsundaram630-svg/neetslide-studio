'use client';

import React from 'react';
import { parseQuestionBlocks } from '@/lib/format-question';

interface FormattedQuestionProps {
  text: string;
  className?: string;
}

export function FormattedQuestion({ text, className = '' }: FormattedQuestionProps) {
  const blocks = parseQuestionBlocks(text);

  return (
    <div className={`space-y-3 text-[15px] leading-[1.65] text-ink sm:text-[17px] ${className}`}>
      {blocks.map((block, idx) => {
        if (block.type === 'statement') {
          return (
            <div
              key={idx}
              className="rounded-lg border border-line bg-canvas px-3.5 py-2.5 text-[14.5px] leading-[1.6] sm:text-[15.5px]"
            >
              <span className="mr-1.5 font-display font-semibold text-ink">{block.label}:</span>
              <span className="text-ink-secondary dark:text-slate-200">{block.text}</span>
            </div>
          );
        }

        if (block.type === 'match_table') {
          return (
            <div key={idx} className="overflow-x-auto rounded-lg border border-line">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-line bg-subtle">
                    <th className="w-1/2 border-r border-line px-3.5 py-2 font-display text-xs font-semibold uppercase tracking-wide text-ink-secondary">
                      {block.leftHeader}
                    </th>
                    <th className="w-1/2 px-3.5 py-2 font-display text-xs font-semibold uppercase tracking-wide text-ink-secondary">
                      {block.rightHeader}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map(([left, right], rIdx) => (
                    <tr key={rIdx} className="border-b border-line last:border-b-0 bg-surface">
                      <td className="border-r border-line px-3.5 py-2 text-ink">{left}</td>
                      <td className="px-3.5 py-2 text-ink">{right}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }

        return (
          <p key={idx} className="font-medium text-ink">
            {block.text}
          </p>
        );
      })}
    </div>
  );
}
