'use client';

import React, { useEffect, useState } from 'react';
import { Volume2, Square, Pause, Play } from 'lucide-react';
import { isSpeechSupported, speakText, stopSpeech } from '@/lib/speech';

interface VoiceReadAloudProps {
  text: string;
  compact?: boolean;
}

const SPEEDS = [0.9, 1.0, 1.25, 1.5] as const;

export function VoiceReadAloud({ text, compact = false }: VoiceReadAloudProps) {
  const [supported, setSupported] = useState(false);
  const [state, setState] = useState<'idle' | 'playing' | 'paused'>('idle');
  const [rate, setRate] = useState<number>(1.0);

  useEffect(() => {
    setSupported(isSpeechSupported());
    return () => stopSpeech();
  }, []);

  // Stop speech whenever slide text changes
  useEffect(() => {
    stopSpeech();
    setState('idle');
  }, [text]);

  if (!supported) return null;

  const handlePlayPause = () => {
    if (state === 'idle') {
      setState('playing');
      speakText(text, {
        rate,
        onEnd: () => setState('idle'),
        onError: () => setState('idle'),
      });
    } else if (state === 'playing') {
      try {
        window.speechSynthesis.pause();
        setState('paused');
      } catch {
        stopSpeech();
        setState('idle');
      }
    } else {
      try {
        window.speechSynthesis.resume();
        setState('playing');
      } catch {
        setState('idle');
      }
    }
  };

  const handleStop = () => {
    stopSpeech();
    setState('idle');
  };

  return (
    <div className="inline-flex items-center gap-1 rounded-lg border border-line bg-canvas px-1.5 py-0.5 text-xs">
      <button
        type="button"
        onClick={handlePlayPause}
        className="inline-flex items-center gap-1 rounded px-1.5 py-1 font-medium text-ink transition hover:bg-subtle"
        title="Read aloud using browser speech synthesis (zero API cost)"
      >
        {state === 'playing' ? (
          <Pause className="h-3.5 w-3.5 text-accent" />
        ) : state === 'paused' ? (
          <Play className="h-3.5 w-3.5 text-accent" />
        ) : (
          <Volume2 className="h-3.5 w-3.5 text-accent" />
        )}
        {!compact ? (
          <span>{state === 'playing' ? 'Pause' : state === 'paused' ? 'Resume' : 'Listen'}</span>
        ) : null}
      </button>

      {state !== 'idle' ? (
        <button
          type="button"
          onClick={handleStop}
          className="rounded p-1 text-ink-muted hover:bg-subtle hover:text-wrong-text"
          aria-label="Stop read-aloud"
        >
          <Square className="h-3 w-3 fill-current" />
        </button>
      ) : null}

      <select
        value={rate}
        onChange={(e) => {
          const nextRate = Number(e.target.value);
          setRate(nextRate);
          if (state === 'playing') {
            speakText(text, {
              rate: nextRate,
              onEnd: () => setState('idle'),
              onError: () => setState('idle'),
            });
          }
        }}
        className="bg-transparent font-mono text-[10px] font-semibold text-ink-secondary focus:outline-none"
        aria-label="Speech speed"
      >
        {SPEEDS.map((s) => (
          <option key={s} value={s}>
            {s}x
          </option>
        ))}
      </select>
    </div>
  );
}
