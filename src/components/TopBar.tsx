import React from 'react';
import {FolderOpen, Plus} from 'lucide-react';
import {AppView} from '../types/sync';

interface TopBarProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  onPrimaryAction: () => void;
  supportsFolderPicker: boolean;
}

const NAV_ITEMS: {id: AppView; label: string}[] = [
  {id: 'studio', label: 'Studio'},
  {id: 'presets', label: 'Presets'},
  {id: 'termux', label: 'Termux CLI'},
];

export const TopBar: React.FC<TopBarProps> = ({
  activeView,
  onNavigate,
  onPrimaryAction,
  supportsFolderPicker,
}) => {
  return (
    <header className="sticky top-0 z-30 h-14 border-b border-white/[0.08] bg-[#0B0F14]/95 backdrop-blur-md">
      <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-4 px-4 md:gap-8 md:px-6">
        <button
          type="button"
          onClick={() => onNavigate('studio')}
          className="font-display text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-500"
        >
          SyncMux
        </button>

        <nav
          aria-label="Primary"
          className="flex items-center gap-4 md:gap-7 text-sm font-medium"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`relative py-2 min-h-[40px] transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 ${
                  isActive
                    ? 'text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-500"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center shrink-0">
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
            <span>{supportsFolderPicker ? 'Open Folder' : 'Select Video'}</span>
          </button>
        </div>
      </div>
    </header>
  );
};
