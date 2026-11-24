import React, {useState} from 'react';
import {CheckCircle2, Download, Smartphone, WifiOff} from 'lucide-react';
import {useOnlineStatus} from '../hooks/useOnlineStatus';
import {usePWAInstall} from '../hooks/usePWAInstall';

export const PWAInstallPanel: React.FC = () => {
  const {isInstallable, isInstalled, isIOS, offlineReady, install} = usePWAInstall();
  const isOnline = useOnlineStatus();
  const [showManualGuide, setShowManualGuide] = useState(false);

  return (
    <div className="border-t border-white/[0.08] p-4 space-y-3">
      {/* Real connectivity & offline cache state */}
      <div className="flex items-center justify-between gap-2 text-xs">
        {!isOnline ? (
          <span className="inline-flex items-center gap-1.5 text-amber-300">
            <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Offline mode active</span>
          </span>
        ) : offlineReady ? (
          <span className="inline-flex items-center gap-1.5 text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Ready for offline use</span>
          </span>
        ) : (
          <span className="text-slate-400">Caching offline FFmpeg engine...</span>
        )}
      </div>

      {/* Install prompt UI when not already running as installed standalone app */}
      {!isInstalled && (
        <>
          {isInstallable ? (
            <button
              type="button"
              onClick={install}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold text-white transition-colors hover:bg-blue-500 active:scale-[0.98]"
            >
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Install App for Offline Use</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowManualGuide((v) => !v)}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/[0.04] px-3.5 py-2.5 min-h-[44px] text-xs font-medium text-slate-200 transition-colors hover:bg-white/[0.08]"
            >
              <Smartphone className="h-4 w-4 shrink-0 text-blue-400" aria-hidden="true" />
              <span>{isIOS ? 'Install on iPhone / iPad' : 'Add to Home Screen'}</span>
            </button>
          )}

          {showManualGuide && !isInstallable && (
            <div className="rounded-lg border border-white/10 bg-[#0B0F14] p-3 text-[11px] leading-relaxed text-slate-300 space-y-1">
              {isIOS ? (
                <>
                  <p className="font-medium text-slate-100">Install on iOS Safari:</p>
                  <p>1. Tap the Share button in Safari.</p>
                  <p>2. Select Add to Home Screen.</p>
                </>
              ) : (
                <>
                  <p className="font-medium text-slate-100">Install on Android Chrome:</p>
                  <p>1. Open the browser menu (three dots).</p>
                  <p>2. Tap Install app or Add to Home screen.</p>
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
