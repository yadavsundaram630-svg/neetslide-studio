'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  BookOpenCheck,
  Moon,
  Sun,
  Settings,
  LogOut,
  ArrowLeft,
  Cloud,
  HardDrive,
  Download,
} from 'lucide-react';
import { useApp } from '@/components/AppProvider';

interface TopNavProps {
  backHref?: string;
  backLabel?: string;
  rightSlot?: React.ReactNode;
}

const DESKTOP_NAV = [
  { href: '/', label: 'Library', match: (p: string) => p === '/' || p === '' },
  {
    href: '/tests/',
    label: 'Tests',
    match: (p: string) => p.startsWith('/tests') || p.startsWith('/mock-builder'),
  },
  {
    href: '/upload/',
    label: 'Upload',
    match: (p: string) => p.startsWith('/upload') || p.startsWith('/verify'),
  },
  {
    href: '/mistakes/',
    label: 'Mistakes',
    match: (p: string) => p.startsWith('/mistakes') || p.startsWith('/revision'),
  },
];

export function TopNav({ backHref, backLabel, rightSlot }: TopNavProps) {
  const pathname = usePathname() || '/';
  const isQuizStage = pathname.startsWith('/quiz');
  const {
    user,
    theme,
    toggleTheme,
    setSettingsOpen,
    signOut,
    canInstallPwa,
    promptInstallPwa,
  } = useApp();

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3 sm:px-5">
        {/* Left: Brand or Back */}
        <div className="flex min-w-0 items-center gap-2.5">
          {backHref ? (
            <Link
              href={backHref}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium text-ink-secondary transition hover:bg-subtle hover:text-ink"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{backLabel || 'Library'}</span>
            </Link>
          ) : null}

          <Link href="/" className="flex shrink-0 items-center gap-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-white">
              <BookOpenCheck className="h-4 w-4" />
            </span>
            <span
              className={`whitespace-nowrap font-display text-sm font-semibold tracking-tight text-ink sm:text-[15px] ${
                backHref ? 'hidden sm:inline' : ''
              }`}
            >
              NEETSlide<span className="hidden text-accent sm:inline"> Studio</span>
            </span>
          </Link>

          {user && !backHref ? (
            <span
              className="hidden items-center gap-1 rounded-md border border-line bg-canvas px-2 py-0.5 text-[11px] font-medium text-ink-muted lg:inline-flex"
              title={
                user.mode === 'firebase'
                  ? 'Synced with Firebase Cloud Firestore'
                  : 'Stored locally in IndexedDB'
              }
            >
              {user.mode === 'firebase' ? (
                <>
                  <Cloud className="h-3 w-3 text-accent" />
                  Cloud Sync
                </>
              ) : (
                <>
                  <HardDrive className="h-3 w-3 text-ink-muted" />
                  Local Mode
                </>
              )}
            </span>
          ) : null}

          {/* Standalone Desktop Primary Navigation (hidden on distraction-free Quiz Player) */}
          {user && !isQuizStage ? (
            <nav
              aria-label="Primary navigation"
              className="ml-2 hidden items-center gap-1 md:flex"
            >
              {DESKTOP_NAV.map((item) => {
                const active = item.match(pathname);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                      active
                        ? 'bg-accent-soft text-accent'
                        : 'text-ink-secondary hover:bg-subtle hover:text-ink'
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          ) : null}
        </div>

        {/* Right: Single-row controls */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {rightSlot}

          {canInstallPwa ? (
            <button
              type="button"
              onClick={promptInstallPwa}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-accent/35 bg-accent-soft px-2.5 text-xs font-semibold text-accent transition hover:opacity-90"
              aria-label="Install NEETSlide Studio app"
              title="Install App"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Install App</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={toggleTheme}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-surface text-ink-secondary transition hover:bg-subtle hover:text-ink"
            aria-label="Toggle night mode"
            title={theme === 'light' ? 'Deep Charcoal Night Mode' : 'Light Study Mode'}
          >
            {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-surface text-ink-secondary transition hover:bg-subtle hover:text-ink"
            aria-label="Open settings"
            title="API Key & Studio Settings"
          >
            <Settings className="h-4 w-4" />
          </button>

          {user ? (
            <button
              type="button"
              onClick={signOut}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-xs font-medium text-ink-secondary transition hover:bg-subtle hover:text-ink"
              aria-label="Sign out"
              title="Sign Out"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          ) : null}
        </div>
      </div>
    </header>
  );
}
