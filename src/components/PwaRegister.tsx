'use client';

import { useEffect } from 'react';
import { publicAssetPath } from '@/lib/settings';

export function PwaRegister() {
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    // Register only in production / https or localhost
    const isLocalhost =
      window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    if (window.location.protocol !== 'https:' && !isLocalhost) return;

    const swUrl = publicAssetPath('/sw.js');
    navigator.serviceWorker.register(swUrl).catch(() => {
      // ignore registration errors on restricted preview contexts
    });
  }, []);

  return null;
}
