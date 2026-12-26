import React, {useEffect, useState} from 'react';
import {
  CheckCircle2,
  ExternalLink,
  HardDrive,
  Scale,
  ShieldCheck,
  X,
} from 'lucide-react';
import {StorageQuotaInfo} from '../types/sync';
import {formatBytes} from '../utils/formatters';
import {getDynamicStorageQuota, requestPersistentStorage} from '../utils/storageQuota';

interface AboutModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AboutModal: React.FC<AboutModalProps> = ({isOpen, onClose}) => {
  const [quota, setQuota] = useState<StorageQuotaInfo | null>(null);
  const [isRequestingPersist, setIsRequestingPersist] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    getDynamicStorageQuota().then((info) => {
      if (active) setQuota(info);
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleRequestPersist = async () => {
    setIsRequestingPersist(true);
    await requestPersistentStorage();
    const updated = await getDynamicStorageQuota();
    setQuota(updated);
    setIsRequestingPersist(false);
  };

  const usedPercent =
    quota && quota.quotaBytes > 0
      ? Math.min(100, Math.round((quota.usageBytes / quota.quotaBytes) * 100))
      : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="about-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-xl max-h-[88vh] overflow-y-auto rounded-2xl border border-white/10 bg-[#101620] text-slate-100 shadow-2xl">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-white/[0.08] bg-[#101620]/95 px-5 py-4 backdrop-blur-md">
          <div>
            <h2 id="about-modal-title" className="font-display text-lg font-semibold text-white">
              About SyncMux
            </h2>
            <p className="text-xs text-slate-400">
              Privacy, browser storage, and open-source licenses
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close about dialog"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300 transition-colors hover:bg-white/[0.08] hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-6 text-sm leading-relaxed">
          {/* Privacy & How it Works */}
          <section className="space-y-2.5">
            <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-white">
              <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <span>100% On-Device & Private</span>
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              SyncMux fixes audio delay and mutes selected sections directly on your phone or computer. Your video frames stay untouched so quality is preserved, your original file is never overwritten, and no video is ever uploaded to any server.
            </p>
          </section>

          {/* Dynamic Browser Storage */}
          <section className="space-y-3 border-t border-white/[0.08] pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-white">
                <HardDrive className="h-4 w-4 text-blue-400 shrink-0" aria-hidden="true" />
                <span>Browser Storage Limit (Dynamic)</span>
              </h3>
              {quota?.persisted ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Protected storage active</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={handleRequestPersist}
                  disabled={isRequestingPersist}
                  className="text-xs font-medium text-blue-400 hover:text-blue-300 disabled:opacity-60"
                >
                  {isRequestingPersist ? 'Requesting...' : 'Protect Storage'}
                </button>
              )}
            </div>

            {quota ? (
              <div className="rounded-xl border border-white/[0.08] bg-[#090D12] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-xs tabular-nums">
                  <span className="text-slate-400">Available for exports</span>
                  <span className="font-mono font-semibold text-white">
                    {formatBytes(quota.availableBytes)} of {formatBytes(quota.quotaBytes)}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full bg-blue-500 transition-[width] duration-200"
                    style={{width: `${Math.max(2, usedPercent)}%`}}
                  />
                </div>
                <p className="text-[11px] text-slate-400">
                  Storage scales automatically to whatever your browser allows
                  {quota.opfsSupported ? ' (disk-backed streaming supported).' : '.'}
                  {quota.deviceMemoryGb ? ` Reported device memory: ${quota.deviceMemoryGb} GB.` : ''}
                </p>
              </div>
            ) : (
              <p className="text-xs text-slate-400">Checking available browser storage...</p>
            )}
          </section>

          {/* Engine & Open Source Copyright Notice */}
          <section className="space-y-3 border-t border-white/[0.08] pt-5">
            <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-white">
              <Scale className="h-4 w-4 text-amber-400 shrink-0" aria-hidden="true" />
              <span>Engine, Copyright & License Notice</span>
            </h3>

            <div className="rounded-xl border border-white/[0.08] bg-[#090D12] p-4 space-y-3 text-xs text-slate-300">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-slate-100">Mediabunny</strong>
                  <span className="font-mono text-[11px] text-amber-300">MPL-2.0 License</span>
                </div>
                <p className="text-[11px] leading-relaxed text-slate-400">
                  Copyright © Vanilagy and contributors. Powered by Mediabunny, a pure TypeScript browser media toolkit used unmodified as an npm dependency. Under the Mozilla Public License 2.0, you may use and host this app freely; keep this attribution notice intact, and if you ever modify Mediabunny&apos;s own source files, publish those modified library files under MPL-2.0.
                </p>
                <div className="flex flex-wrap items-center gap-4 pt-1 text-[11px]">
                  <a
                    href="https://github.com/Vanilagy/mediabunny"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-blue-400 hover:text-blue-300"
                  >
                    <span>Source Code</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                  <a
                    href="https://mozilla.org/MPL/2.0/"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-blue-400 hover:text-blue-300"
                  >
                    <span>MPL-2.0 License Text</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </div>
              </div>

              <div className="border-t border-white/[0.08] pt-3 space-y-1 text-[11px] text-slate-400">
                <p>
                  <strong className="text-slate-200">Other libraries:</strong> React, Vite, Tailwind CSS, and vite-plugin-pwa (MIT License); Lucide Icons (ISC License). No FFmpeg or GPL/LGPL binaries are bundled.
                </p>
                <p>
                  <strong className="text-slate-200">Your media & trademarks:</strong> Only process recordings you own or have permission to edit. &ldquo;Mediabunny&rdquo; is a name belonging to its author; SyncMux is an independent app built with Mediabunny.
                </p>
              </div>
            </div>
          </section>
        </div>

        <div className="border-t border-white/[0.08] px-5 py-3.5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-blue-600 px-4 py-2 min-h-[40px] text-xs font-semibold text-white transition-colors hover:bg-blue-500"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
