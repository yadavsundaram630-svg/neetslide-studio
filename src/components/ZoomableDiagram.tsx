'use client';

import React, { useEffect, useState } from 'react';
import { X, ZoomIn, ZoomOut } from 'lucide-react';

interface ZoomableDiagramProps {
  src: string;
  alt: string;
  className?: string;
  containerClassName?: string;
}

/**
 * Renders a cropped MCQ diagram with a crisp tap-to-zoom lightbox modal for mobile & desktop.
 */
export function ZoomableDiagram({
  src,
  alt,
  className = 'max-h-80 w-auto max-w-full rounded object-contain',
  containerClassName = 'mb-5 flex justify-center rounded-xl border border-line bg-white p-3',
}: ZoomableDiagramProps) {
  const [open, setOpen] = useState(false);
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      <div className={containerClassName}>
        <button
          type="button"
          onClick={() => {
            setZoomed(false);
            setOpen(true);
          }}
          className="group relative flex max-w-full cursor-zoom-in items-center justify-center focus:outline-none"
          aria-label={`Zoom diagram: ${alt}`}
        >
          <img src={src} alt={alt} className={className} />
          <span className="pointer-events-none absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 rounded-md bg-slate-900/75 px-1.5 py-0.5 text-[10px] font-medium text-white opacity-90 transition group-hover:opacity-100">
            <ZoomIn className="h-3 w-3" /> Zoom
          </span>
        </button>
      </div>

      {open ? (
        <div
          className="fixed inset-0 z-[70] flex flex-col items-center justify-center bg-black/85 p-3 backdrop-blur-sm sm:p-6"
          onClick={() => setOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label={alt}
        >
          <div
            className="mb-3 flex w-full max-w-4xl items-center justify-between gap-2 text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="truncate text-xs font-medium text-white/85 sm:text-sm">{alt}</p>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setZoomed((z) => !z)}
                className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
              >
                {zoomed ? (
                  <>
                    <ZoomOut className="h-3.5 w-3.5" /> Fit
                  </>
                ) : (
                  <>
                    <ZoomIn className="h-3.5 w-3.5" /> 1.8×
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/15 text-white hover:bg-white/25"
                aria-label="Close diagram preview"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div
            className="max-h-[82vh] w-full max-w-4xl overflow-auto rounded-xl bg-white p-3"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={src}
              alt={alt}
              onClick={() => setZoomed((z) => !z)}
              className={`mx-auto block rounded transition-all duration-200 ${
                zoomed
                  ? 'w-[180%] max-w-none cursor-zoom-out'
                  : 'max-h-[76vh] w-auto max-w-full cursor-zoom-in object-contain'
              }`}
            />
          </div>
        </div>
      ) : null}
    </>
  );
}
