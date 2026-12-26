import React, { useState } from 'react';
import { Download, PlusSquare, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall.ts';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handlePress = () => {
    if (isInstallable) {
      void install();
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handlePress}
        className={
          compact
            ? 'min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-lg bg-emerald-800 text-white whitespace-nowrap shrink-0'
            : 'w-full min-h-[40px] inline-flex items-center justify-center gap-2 px-3.5 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-xl transition-colors whitespace-nowrap'
        }
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>{isIOS ? 'Install iOS App' : isAndroid ? 'Install Android App' : 'Install App'}</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm bg-white border border-neutral-200 rounded-2xl p-5 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-800">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-display text-sm font-bold text-neutral-950">
                    {isIOS ? 'Install UniLink on iPhone / iPad' : 'Install UniLink Mobile App'}
                  </h3>
                  <p className="text-[11px] text-neutral-500">Full-screen, offline-ready, tiny size — no app store needed</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100"
                aria-label="Close install guide"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2.5 text-xs text-neutral-700 bg-neutral-50 border border-neutral-200 rounded-xl p-3.5">
                <li className="flex items-start gap-2">
                  <span className="font-bold text-emerald-800">1.</span>
                  <span>
                    Open this site in <strong>Safari</strong> and tap the{' '}
                    <Share className="inline w-3.5 h-3.5 mx-0.5 text-emerald-800" /> <strong>Share</strong> button.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-bold text-emerald-800">2.</span>
                  <span>
                    Scroll down and tap <PlusSquare className="inline w-3.5 h-3.5 mx-0.5 text-emerald-800" />{' '}
                    <strong>Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-bold text-emerald-800">3.</span>
                  <span>
                    Tap <strong>Add</strong> in the top corner to launch UniLink from your home screen.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-2.5 text-xs text-neutral-700 bg-neutral-50 border border-neutral-200 rounded-xl p-3.5">
                <li className="flex items-start gap-2">
                  <span className="font-bold text-emerald-800">1.</span>
                  <span>
                    Open UniLink in <strong>Chrome</strong> or <strong>Edge</strong> (outside embedded preview windows).
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-bold text-emerald-800">2.</span>
                  <span>
                    Tap the browser menu (<strong>⋮</strong>) or install icon in the address bar.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-bold text-emerald-800">3.</span>
                  <span>
                    Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                  </span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full min-h-[42px] bg-neutral-950 text-white text-xs font-semibold rounded-xl"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const PWAInstallCard: React.FC = () => {
  const { isInstalled } = usePWAInstall();
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem('unilink_pwa_banner_dismissed') === '1';
    } catch {
      return false;
    }
  });

  if (isInstalled || dismissed) {
    return null;
  }

  return (
    <div className="bg-white border border-neutral-200 rounded-2xl p-4 space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <img src="/pwa-192x192.png" alt="UniLink app icon" className="w-8 h-8 rounded-lg shrink-0" />
          <div>
            <p className="text-xs font-semibold text-neutral-950">Install Free App</p>
            <p className="text-[11px] text-neutral-500">Full-screen · No store needed</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setDismissed(true);
            try {
              localStorage.setItem('unilink_pwa_banner_dismissed', '1');
            } catch {
              // Ignore storage quota errors
            }
          }}
          className="text-neutral-400 hover:text-neutral-700 p-1"
          aria-label="Dismiss install card"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <PWAInstallButton />
    </div>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-20 lg:bottom-5 left-4 z-50 flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Offline mode — cached campus data active</span>
    </div>
  );
};
