'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Home, ClipboardCheck, FileUp, BookOpen } from 'lucide-react';

const ITEMS = [
  { href: '/', label: 'Library', match: (p: string) => p === '/' || p === '', icon: Home },
  {
    href: '/tests/',
    label: 'Tests',
    match: (p: string) => p.startsWith('/tests') || p.startsWith('/mock-builder'),
    icon: ClipboardCheck,
  },
  {
    href: '/upload/',
    label: 'Upload',
    match: (p: string) => p.startsWith('/upload') || p.startsWith('/verify'),
    icon: FileUp,
  },
  {
    href: '/mistakes/',
    label: 'Mistakes',
    match: (p: string) => p.startsWith('/mistakes') || p.startsWith('/revision'),
    icon: BookOpen,
  },
];

export function MobileBottomNav() {
  const pathname = usePathname() || '/';

  // Hide bottom bar inside distraction-free PPT Quiz Player & print views
  if (pathname.startsWith('/quiz')) return null;

  return (
    <>
      <div className="h-16 shrink-0 md:hidden print:hidden" aria-hidden="true" />
      <nav
        aria-label="Primary mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 backdrop-blur-md md:hidden print:hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="mx-auto grid h-14 max-w-md grid-cols-4">
          {ITEMS.map((item) => {
            const active = item.match(pathname);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition ${
                  active ? 'text-accent' : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Icon className={`h-[18px] w-[18px] ${active ? 'stroke-[2.4]' : ''}`} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
