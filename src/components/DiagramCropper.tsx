'use client';

import React, { useRef, useState } from 'react';
import { Crop, Check, RotateCcw } from 'lucide-react';
import { cropDataUrlToWebP, dataUriByteSize } from '@/lib/pdf';

interface DiagramCropperProps {
  pageImageUrl: string;
  onAttachCrop: (webpDataUri: string, byteSize: number) => void;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function DiagramCropper({ pageImageUrl, onAttachCrop }: DiagramCropperProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);

  const [dragging, setDragging] = useState(false);
  const [startPt, setStartPt] = useState<{ x: number; y: number } | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [cropping, setCropping] = useState(false);

  const getRelativePoint = (clientX: number, clientY: number) => {
    const el = imgRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, clientY - rect.top));
    return { x, y };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!imgRef.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getRelativePoint(e.clientX, e.clientY);
    setDragging(true);
    setStartPt(pt);
    setBox({ x: pt.x, y: pt.y, w: 0, h: 0 });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || !startPt) return;
    const pt = getRelativePoint(e.clientX, e.clientY);
    const x = Math.min(startPt.x, pt.x);
    const y = Math.min(startPt.y, pt.y);
    const w = Math.abs(pt.x - startPt.x);
    const h = Math.abs(pt.y - startPt.y);
    setBox({ x, y, w, h });
  };

  const handlePointerUp = () => {
    setDragging(false);
  };

  const handleApplyCrop = async () => {
    if (!box || !imgRef.current || box.w < 12 || box.h < 12) return;
    setCropping(true);
    try {
      const img = imgRef.current;
      const scaleX = img.naturalWidth / Math.max(img.clientWidth, 1);
      const scaleY = img.naturalHeight / Math.max(img.clientHeight, 1);

      const webpUri = await cropDataUrlToWebP(pageImageUrl, {
        x: box.x * scaleX,
        y: box.y * scaleY,
        width: box.w * scaleX,
        height: box.h * scaleY,
      });
      onAttachCrop(webpUri, dataUriByteSize(webpUri));
      setBox(null);
    } finally {
      setCropping(false);
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 text-ink-secondary">
          <Crop className="h-3.5 w-3.5 text-accent" />
          Drag any rectangle on the page to crop & attach diagram (&lt;45 KB WebP)
        </span>
        {box && box.w >= 12 && box.h >= 12 ? (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setBox(null)}
              className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 font-medium text-ink-secondary hover:bg-subtle"
            >
              <RotateCcw className="h-3 w-3" /> Clear
            </button>
            <button
              type="button"
              disabled={cropping}
              onClick={handleApplyCrop}
              className="inline-flex items-center gap-1 rounded-md bg-accent px-2.5 py-1 font-medium text-white hover:bg-accent-hover disabled:opacity-60"
            >
              <Check className="h-3 w-3" />
              {cropping ? 'Compressing...' : 'Attach Crop'}
            </button>
          </div>
        ) : null}
      </div>

      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        className="relative select-none overflow-hidden rounded-lg border border-line bg-white touch-none cursor-crosshair"
      >
        <img
          ref={imgRef}
          src={pageImageUrl}
          alt="PDF page for diagram cropping"
          draggable={false}
          className="block h-auto w-full pointer-events-none"
        />

        {box && box.w > 2 && box.h > 2 ? (
          <div
            className="pointer-events-none absolute border-2 border-accent bg-accent/15"
            style={{
              left: box.x,
              top: box.y,
              width: box.w,
              height: box.h,
            }}
          />
        ) : null}
      </div>
    </div>
  );
}
