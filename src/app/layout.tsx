import type { Metadata, Viewport } from 'next';
import { AppProvider } from '@/components/AppProvider';
import { SettingsModal } from '@/components/SettingsModal';
import './globals.css';

export const metadata: Metadata = {
  title: 'NEETSlide Studio — Personal PDF-to-PPT Quiz Workspace',
  description:
    'Convert NEET coaching PDFs, DPPs, and PYQ sheets into distraction-free interactive PPT-style quizzes with +4/-1 marking, NCERT explanations, and negative-marking analytics.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#059669',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen bg-canvas font-sans text-ink antialiased">
        <AppProvider>
          {children}
          <SettingsModal />
        </AppProvider>
      </body>
    </html>
  );
}
