import type { Metadata, Viewport } from 'next';
import 'katex/dist/katex.min.css';
import { AppProvider } from '@/components/AppProvider';
import { SettingsModal } from '@/components/SettingsModal';
import { PwaRegister } from '@/components/PwaRegister';
import { MobileBottomNav } from '@/components/MobileBottomNav';
import { publicAssetPath } from '@/lib/settings';
import './globals.css';

export const metadata: Metadata = {
  title: 'NEETSlide Studio — Personal PDF-to-PPT Quiz Workspace',
  description:
    'Convert NEET coaching PDFs, DPPs, and PYQ sheets into distraction-free interactive PPT-style quizzes with +4/-1 marking, NCERT explanations, Hinglish AI tutor, and negative-marking analytics.',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'NEETSlide Studio',
  },
  other: {
    'mobile-web-app-capable': 'yes',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#10b981',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link
          rel="manifest"
          href={publicAssetPath('/manifest.webmanifest')}
          crossOrigin="use-credentials"
        />
        <link rel="apple-touch-icon" href={publicAssetPath('/icons/icon-192.png')} />
        <meta name="theme-color" content="#10b981" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen bg-canvas font-sans text-ink antialiased">
        <AppProvider>
          <PwaRegister />
          {children}
          <MobileBottomNav />
          <SettingsModal />
        </AppProvider>
      </body>
    </html>
  );
}
