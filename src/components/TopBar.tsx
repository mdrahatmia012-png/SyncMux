import React from 'react';
import {FolderOpen, Info, Plus} from 'lucide-react';
import {AppView} from '../types/sync';

interface TopBarProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  onPrimaryAction: () => void;
  onOpenAbout: () => void;
  supportsFolderPicker: boolean;
}

const NAV_ITEMS: {id: AppView; label: string}[] = [
  {id: 'studio', label: 'Studio'},
  {id: 'presets', label: 'Presets'},
];

export const TopBar: React.FC<TopBarProps> = ({
  activeView,
  onNavigate,
  onPrimaryAction,
  onOpenAbout,
  supportsFolderPicker,
}) => {
  return (
    <header className="sticky top-0 z-30 h-14 border-b border-white/[0.08] bg-[#090D12]/90 backdrop-blur-md">
      <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-4 px-4 md:gap-8 md:px-6">
        <button
          type="button"
          onClick={() => onNavigate('studio')}
          className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-500"
        >
          SyncMux
        </button>

        <nav aria-label="Primary" className="flex items-center gap-5 md:gap-8 text-sm font-medium">
          {NAV_ITEMS.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`relative py-2 min-h-[40px] transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 ${
                  isActive ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-blue-500"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenAbout}
            title="About & License Info"
            aria-label="About and license info"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300 transition-colors hover:bg-white/[0.08] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
          >
            <Info className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onPrimaryAction}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 min-h-[40px] text-xs md:text-sm font-medium text-white transition-colors duration-150 hover:bg-blue-500 active:scale-[0.98] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
          >
            {supportsFolderPicker ? (
              <FolderOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">
              {supportsFolderPicker ? 'Open Folder' : 'Select Video'}
            </span>
            <span className="sm:hidden">{supportsFolderPicker ? 'Folder' : 'Add'}</span>
          </button>
        </div>
      </div>
    </header>
  );
};
