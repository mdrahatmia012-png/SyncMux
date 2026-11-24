import React, {useState} from 'react';
import {Check, Copy, Terminal} from 'lucide-react';
import {ExportMode} from '../types/sync';
import {formatOffsetMs} from '../utils/formatters';
import {buildFfmpegSingleCommand, buildTermuxInteractiveScript} from '../utils/termuxScript';

interface TermuxCliViewProps {
  selectedFileName: string | null;
  offsetMs: number;
  exportMode: ExportMode;
  onChangeOffset: (ms: number) => void;
}

export const TermuxCliView: React.FC<TermuxCliViewProps> = ({
  selectedFileName,
  offsetMs,
  exportMode,
  onChangeOffset,
}) => {
  const [copiedSingle, setCopiedSingle] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);

  const singleCommand = buildFfmpegSingleCommand(
    selectedFileName || 'Screen_Recording.mp4',
    offsetMs,
    exportMode,
  );
  const termuxScript = buildTermuxInteractiveScript(offsetMs, exportMode);

  const copyText = async (text: string, which: 'single' | 'script') => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'single') {
        setCopiedSingle(true);
        setTimeout(() => setCopiedSingle(false), 1800);
      } else {
        setCopiedScript(true);
        setTimeout(() => setCopiedScript(false), 1800);
      }
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <div className="mx-auto max-w-[1120px] px-4 py-6 md:px-6 md:py-8 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-100">
            Termux & FFmpeg Command Companion
          </h1>
          <p className="text-sm text-slate-400">
            Use the Studio tab for direct browser-based lossless exports, or copy your calibrated offset ({formatOffsetMs(offsetMs)}) into Termux for multi-gigabyte clips.
          </p>
        </div>

        <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-[#101620] px-3 py-1.5 min-h-[44px]">
          <span className="text-xs text-slate-400">Offset</span>
          <input
            type="number"
            min={-2000}
            max={2000}
            step={5}
            value={offsetMs}
            onChange={(e) => {
              const parsed = parseInt(e.target.value, 10);
              onChangeOffset(
                Number.isNaN(parsed) ? 0 : Math.max(-2000, Math.min(2000, parsed)),
              );
            }}
            aria-label="Offset milliseconds for CLI"
            className="w-20 bg-transparent text-right font-mono text-sm font-semibold tabular-nums text-blue-400 focus:outline-none"
          />
          <span className="font-mono text-xs text-slate-400">ms</span>
        </div>
      </div>

      {/* Single File Command */}
      <section className="rounded-xl border border-white/[0.08] bg-[#101620] overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-3.5">
          <div className="space-y-0.5">
            <h2 className="font-display text-sm font-semibold text-slate-100">
              Single-File Lossless Command
            </h2>
            <p className="text-xs text-slate-400">
              {exportMode === 'stream-copy'
                ? 'Zero video or audio re-encoding (-c:v copy -c:a copy)'
                : 'Untouched video stream (-c:v copy) with padded audio track'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => copyText(singleCommand, 'single')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.04] px-3 py-2 min-h-[40px] text-xs font-medium text-slate-200 transition-colors hover:bg-white/[0.08] whitespace-nowrap"
          >
            {copiedSingle ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Copy Command</span>
              </>
            )}
          </button>
        </div>
        <pre className="overflow-x-auto bg-[#0B0F14] p-5 font-mono text-xs leading-relaxed text-slate-200">
          <code>{singleCommand}</code>
        </pre>
      </section>

      {/* Auto-Check Termux Bash Script */}
      <section className="rounded-xl border border-white/[0.08] bg-[#101620] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-3.5">
          <div className="space-y-0.5">
            <h2 className="font-display text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Terminal className="h-4 w-4 text-blue-400 shrink-0" aria-hidden="true" />
              <span>Auto-Detect Termux Script (sync_recordings.sh)</span>
            </h2>
            <p className="text-xs text-slate-400">
              Checks Android Screen recordings folders on launch, lets you pick a file, and exports a lossless copy.
            </p>
          </div>
          <button
            type="button"
            onClick={() => copyText(termuxScript, 'script')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 min-h-[40px] text-xs font-medium text-white transition-colors hover:bg-blue-500 whitespace-nowrap"
          >
            {copiedScript ? (
              <>
                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Script Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Copy Termux Script</span>
              </>
            )}
          </button>
        </div>
        <pre className="overflow-x-auto bg-[#0B0F14] p-5 font-mono text-xs leading-relaxed text-slate-300 max-h-[420px]">
          <code>{termuxScript}</code>
        </pre>
        <div className="border-t border-white/[0.08] px-5 py-3 text-xs text-slate-400">
          Setup in Termux once: <code className="font-mono text-slate-200">pkg update && pkg install ffmpeg && termux-setup-storage</code>
        </div>
      </section>
    </div>
  );
};
