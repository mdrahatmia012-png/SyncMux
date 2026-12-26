import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {AboutModal} from './components/AboutModal';
import {OffsetDeck} from './components/OffsetDeck';
import {PresetsView} from './components/PresetsView';
import {RecordingsQueue} from './components/RecordingsQueue';
import {SyncPlayer} from './components/SyncPlayer';
import {TopBar} from './components/TopBar';
import {
  AppView,
  ExportHistoryEntry,
  ExportMode,
  ExportResult,
  OffsetPreset,
  RecordingItem,
  SilenceRange,
} from './types/sync';
import {
  buildRecordingItems,
  ensureDirectoryPermission,
  FileSystemDirectoryHandleLike,
  getSavedDirectoryHandle,
  isFileSystemAccessSupported,
  pickRecordingsFolder,
  scanDirectoryForRecordings,
  writeBlobCopyToFolder,
} from './utils/folderStore';
import {generateCalibrationSampleFile, processWithMediabunny} from './utils/mediabunnySync';
import {
  appendExportHistory,
  clearExportHistory,
  loadExportHistory,
  loadPresets,
  savePresets,
} from './utils/presetsStore';
import {cleanupOpfsTempFiles} from './utils/storageQuota';

export default function App() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const supportsFolderPicker = useMemo(() => isFileSystemAccessSupported(), []);

  const [activeView, setActiveView] = useState<AppView>('studio');
  const [recordings, setRecordings] = useState<RecordingItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [offsetMs, setOffsetMs] = useState<number>(0);
  const [exportMode, setExportMode] = useState<ExportMode>('stream-copy');
  const [silenceRanges, setSilenceRanges] = useState<SilenceRange[]>([]);
  const [currentTimeSec, setCurrentTimeSec] = useState<number>(0);
  const [isAboutOpen, setIsAboutOpen] = useState<boolean>(false);

  const [presets, setPresets] = useState<OffsetPreset[]>(() => loadPresets());
  const [history, setHistory] = useState<ExportHistoryEntry[]>(() => loadExportHistory());

  const [folderHandle, setFolderHandle] = useState<FileSystemDirectoryHandleLike | null>(null);
  const [savedFolderName, setSavedFolderName] = useState<string | null>(null);
  const [isScanningFolder, setIsScanningFolder] = useState(false);
  const [isGeneratingSample, setIsGeneratingSample] = useState(false);

  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportStatus, setExportStatus] = useState('');
  const [batchLabel, setBatchLabel] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [lastExport, setLastExport] = useState<ExportResult | null>(null);

  const selectedRecording = useMemo(
    () => recordings.find((r) => r.id === selectedId) ?? null,
    [recordings, selectedId],
  );

  // Clean up any leftover temporary browser storage files from earlier interrupted exports
  useEffect(() => {
    void cleanupOpfsTempFiles();
  }, []);

  // Check IndexedDB on mount for a previously linked Screen recordings folder
  useEffect(() => {
    if (!supportsFolderPicker) return;
    let active = true;
    getSavedDirectoryHandle().then(async (handle) => {
      if (!active || !handle) return;
      setFolderHandle(handle);
      setSavedFolderName(handle.name);
      // If browser already retained permission for this session, scan silently right away
      try {
        const perm = await handle.queryPermission?.({mode: 'read'});
        if (perm === 'granted') {
          setIsScanningFolder(true);
          const found = await scanDirectoryForRecordings(handle);
          if (active && found.length > 0) {
            setRecordings(found);
            setSelectedId((prev) => prev ?? found[0].id);
          }
          setIsScanningFolder(false);
        }
      } catch {
        setIsScanningFolder(false);
      }
    });
    return () => {
      active = false;
    };
  }, [supportsFolderPicker]);

  const addFilesToQueue = useCallback((files: File[], source: RecordingItem['source'] = 'picker') => {
    const added = buildRecordingItems(files, source);
    if (added.length === 0) return;

    setRecordings((prev) => {
      const existingIds = new Set(prev.map((item) => item.id));
      const uniqueNew = added.filter((item) => {
        if (existingIds.has(item.id)) {
          URL.revokeObjectURL(item.objectUrl);
          return false;
        }
        return true;
      });
      return [...uniqueNew, ...prev];
    });
    setSelectedId(added[0].id);
    setSilenceRanges([]);
    setCurrentTimeSec(0);
    setLastExport(null);
    setExportError(null);
    setActiveView('studio');
  }, []);

  const handlePickFiles = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files ? Array.from(e.target.files) : [];
      if (files.length > 0) {
        addFilesToQueue(files, 'picker');
      }
      e.target.value = '';
    },
    [addFilesToQueue],
  );

  const handlePickFolder = useCallback(async () => {
    if (!supportsFolderPicker) {
      handlePickFiles();
      return;
    }
    try {
      setIsScanningFolder(true);
      setExportError(null);
      const handle = await pickRecordingsFolder();
      if (!handle) return;
      setFolderHandle(handle);
      setSavedFolderName(handle.name);
      const scanned = await scanDirectoryForRecordings(handle);
      setRecordings((prev) => {
        for (const item of prev) {
          if (item.source === 'folder') URL.revokeObjectURL(item.objectUrl);
        }
        const manual = prev.filter((item) => item.source !== 'folder');
        return [...scanned, ...manual];
      });
      if (scanned.length > 0) {
        setSelectedId(scanned[0].id);
      }
      setActiveView('studio');
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        setExportError(
          err instanceof Error ? err.message : 'Unable to scan selected folder.',
        );
      }
    } finally {
      setIsScanningFolder(false);
    }
  }, [supportsFolderPicker, handlePickFiles]);

  const handleRescanSavedFolder = useCallback(async () => {
    if (!folderHandle) return;
    try {
      setIsScanningFolder(true);
      setExportError(null);
      const granted = await ensureDirectoryPermission(folderHandle, 'read');
      if (!granted) return;
      const scanned = await scanDirectoryForRecordings(folderHandle);
      setRecordings((prev) => {
        for (const item of prev) {
          if (item.source === 'folder') URL.revokeObjectURL(item.objectUrl);
        }
        const manual = prev.filter((item) => item.source !== 'folder');
        return [...scanned, ...manual];
      });
      if (scanned.length > 0) {
        setSelectedId(scanned[0].id);
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Failed to rescan folder.');
    } finally {
      setIsScanningFolder(false);
    }
  }, [folderHandle]);

  const handleLoadSampleClip = useCallback(async () => {
    try {
      setIsGeneratingSample(true);
      setExportError(null);
      const sampleFile = await generateCalibrationSampleFile();
      addFilesToQueue([sampleFile], 'sample');
      setOffsetMs(0);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'Could not build sample calibration clip.',
      );
    } finally {
      setIsGeneratingSample(false);
    }
  }, [addFilesToQueue]);

  const handleRemoveRecording = useCallback(
    (id: string) => {
      setRecordings((prev) => {
        const target = prev.find((r) => r.id === id);
        if (target) URL.revokeObjectURL(target.objectUrl);
        const remaining = prev.filter((r) => r.id !== id);
        if (selectedId === id) {
          setSelectedId(remaining[0]?.id ?? null);
          setSilenceRanges([]);
          setCurrentTimeSec(0);
        }
        return remaining;
      });
    },
    [selectedId],
  );

  const handleMetadataLoaded = useCallback(
    (id: string, durationSec: number, width: number, height: number) => {
      setRecordings((prev) =>
        prev.map((item) =>
          item.id === id ? {...item, durationSec, width, height} : item,
        ),
      );
    },
    [],
  );

  const handleAddPreset = useCallback(
    (label: string, deviceOrGame: string, ms: number, mode: ExportMode) => {
      const nextPreset: OffsetPreset = {
        id: `preset-${Date.now()}`,
        label,
        deviceOrGame,
        offsetMs: ms,
        mode,
        createdAt: Date.now(),
      };
      setPresets((prev) => {
        const updated = [nextPreset, ...prev];
        savePresets(updated);
        return updated;
      });
    },
    [],
  );

  const handleDeletePreset = useCallback((id: string) => {
    setPresets((prev) => {
      const updated = prev.filter((p) => p.id !== id);
      savePresets(updated);
      return updated;
    });
  }, []);

  const handleApplyPreset = useCallback((preset: OffsetPreset) => {
    setOffsetMs(preset.offsetMs);
    setExportMode(preset.mode);
  }, []);

  const handleAddSilenceRange = useCallback((startSec: number, endSec: number) => {
    const start = Math.max(0, startSec);
    const end = Math.max(0, endSec);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return;
    setSilenceRanges((prev) =>
      [...prev, {id: `sil-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, startSec: start, endSec: end}].sort(
        (a, b) => a.startSec - b.startSec,
      ),
    );
  }, []);

  const handleRemoveSilenceRange = useCallback((id: string) => {
    setSilenceRanges((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const handleClearSilenceRanges = useCallback(() => {
    setSilenceRanges([]);
  }, []);

  const handleExportCurrent = useCallback(async () => {
    if (!selectedRecording || isExporting) return;

    setIsExporting(true);
    setExportProgress(0);
    setExportStatus('Preparing your synced video...');
    setBatchLabel(null);
    setExportError(null);

    if (lastExport?.downloadUrl) {
      URL.revokeObjectURL(lastExport.downloadUrl);
    }

    try {
      const saveDirectlyToFolder = Boolean(folderHandle && selectedRecording.source === 'folder');
      const result = await processWithMediabunny(
        selectedRecording.file,
        offsetMs,
        exportMode,
        silenceRanges,
        {
          folderHandle,
          saveToFolder: saveDirectlyToFolder,
          onProgress: (ratio) => setExportProgress(ratio),
          onStatus: (status) => setExportStatus(status),
        },
      );

      let savedToFolder = result.savedToFolder;
      if (saveDirectlyToFolder && !savedToFolder && folderHandle) {
        try {
          savedToFolder = await writeBlobCopyToFolder(
            folderHandle,
            result.outputName,
            result.blob,
          );
        } catch {
          savedToFolder = false;
        }
      }

      const downloadUrl = URL.createObjectURL(result.blob);
      const exportResult: ExportResult = {
        recordingId: selectedRecording.id,
        sourceName: selectedRecording.name,
        outputName: result.outputName,
        offsetMs,
        mode: exportMode,
        silenceCount: silenceRanges.length,
        engine: result.engine,
        storageBackend: result.storageBackend,
        blob: result.blob,
        downloadUrl,
        sizeBytes: result.blob.size,
        elapsedMs: result.elapsedMs,
        savedToFolder,
        createdAt: Date.now(),
      };

      setLastExport(exportResult);
      setRecordings((prev) =>
        prev.map((item) =>
          item.id === selectedRecording.id ? {...item, hasSyncedSibling: true} : item,
        ),
      );
      setHistory(
        appendExportHistory({
          id: `exp-${Date.now()}`,
          sourceName: selectedRecording.name,
          outputName: result.outputName,
          offsetMs,
          mode: exportMode,
          silenceCount: silenceRanges.length,
          sizeBytes: result.blob.size,
          elapsedMs: result.elapsedMs,
          createdAt: Date.now(),
        }),
      );
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : 'Could not save the video. Try switching to Compatibility Fix under Save New Copy.',
      );
    } finally {
      setIsExporting(false);
    }
  }, [selectedRecording, isExporting, offsetMs, exportMode, silenceRanges, folderHandle, lastExport]);

  const handleBatchExportAll = useCallback(async () => {
    if (recordings.length === 0 || isExporting) return;

    setIsExporting(true);
    setExportError(null);

    try {
      for (let i = 0; i < recordings.length; i++) {
        const item = recordings[i];
        setBatchLabel(`Clip ${i + 1} of ${recordings.length}`);
        setExportProgress(0);

        const saveDirectlyToFolder = Boolean(folderHandle && item.source === 'folder');
        // Only apply silence ranges to the currently selected clip during batch export
        // so unrelated clips aren't accidentally muted at the wrong timestamps.
        const itemSilence = item.id === selectedId ? silenceRanges : [];

        const result = await processWithMediabunny(
          item.file,
          offsetMs,
          exportMode,
          itemSilence,
          {
            folderHandle,
            saveToFolder: saveDirectlyToFolder,
            onProgress: (ratio) => setExportProgress(ratio),
            onStatus: (status) => setExportStatus(status),
          },
        );

        let savedToFolder = result.savedToFolder;
        if (saveDirectlyToFolder && !savedToFolder && folderHandle) {
          try {
            savedToFolder = await writeBlobCopyToFolder(
              folderHandle,
              result.outputName,
              result.blob,
            );
          } catch {
            savedToFolder = false;
          }
        }

        const url = URL.createObjectURL(result.blob);
        if (!savedToFolder) {
          const anchor = document.createElement('a');
          anchor.href = url;
          anchor.download = result.outputName;
          anchor.click();
        }

        setRecordings((prev) =>
          prev.map((rec) =>
            rec.id === item.id ? {...rec, hasSyncedSibling: true} : rec,
          ),
        );
        setHistory(
          appendExportHistory({
            id: `exp-${Date.now()}-${i}`,
            sourceName: item.name,
            outputName: result.outputName,
            offsetMs,
            mode: exportMode,
            silenceCount: itemSilence.length,
            sizeBytes: result.blob.size,
            elapsedMs: result.elapsedMs,
            createdAt: Date.now(),
          }),
        );

        if (i === recordings.length - 1) {
          setLastExport({
            recordingId: item.id,
            sourceName: item.name,
            outputName: result.outputName,
            offsetMs,
            mode: exportMode,
            silenceCount: itemSilence.length,
            engine: result.engine,
            storageBackend: result.storageBackend,
            blob: result.blob,
            downloadUrl: url,
            sizeBytes: result.blob.size,
            elapsedMs: result.elapsedMs,
            savedToFolder,
            createdAt: Date.now(),
          });
        } else {
          setTimeout(() => URL.revokeObjectURL(url), 10000);
        }
      }
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'Saving all clips stopped because of an error.',
      );
    } finally {
      setIsExporting(false);
      setBatchLabel(null);
    }
  }, [recordings, selectedId, isExporting, offsetMs, exportMode, silenceRanges, folderHandle]);

  const handleSaveLastExportToFolder = useCallback(async () => {
    if (!lastExport || !folderHandle) return;
    try {
      const ok = await writeBlobCopyToFolder(
        folderHandle,
        lastExport.outputName,
        lastExport.blob,
      );
      if (ok) {
        setLastExport((prev) => (prev ? {...prev, savedToFolder: true} : null));
      }
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'Could not write copy to folder.',
      );
    }
  }, [lastExport, folderHandle]);

  return (
    <div className="min-h-screen bg-[#090D12] text-slate-100 flex flex-col">
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*"
        multiple
        onChange={handleFileInputChange}
        className="hidden"
      />

      <TopBar
        activeView={activeView}
        onNavigate={setActiveView}
        onPrimaryAction={supportsFolderPicker ? handlePickFolder : handlePickFiles}
        onOpenAbout={() => setIsAboutOpen(true)}
        supportsFolderPicker={supportsFolderPicker}
      />

      <main className="flex-1">
        {activeView === 'studio' && (
          <div className="mx-auto max-w-[1440px] lg:grid lg:grid-cols-[296px_minmax(0,1fr)]">
            <RecordingsQueue
              recordings={recordings}
              selectedId={selectedId}
              onSelect={(id) => {
                setSelectedId(id);
                setSilenceRanges([]);
                setCurrentTimeSec(0);
                setLastExport(null);
                setExportError(null);
              }}
              onPickFiles={handlePickFiles}
              onPickFolder={handlePickFolder}
              onRescanSavedFolder={handleRescanSavedFolder}
              onLoadSampleClip={handleLoadSampleClip}
              onRemoveRecording={handleRemoveRecording}
              savedFolderName={savedFolderName}
              supportsFolderPicker={supportsFolderPicker}
              isScanningFolder={isScanningFolder}
              isGeneratingSample={isGeneratingSample}
            />

            <div className="p-4 md:p-6 space-y-5 min-w-0">
              <SyncPlayer
                recording={selectedRecording}
                offsetMs={offsetMs}
                silenceRanges={silenceRanges}
                onMetadataLoaded={handleMetadataLoaded}
                onTimeChange={setCurrentTimeSec}
                onPickFiles={handlePickFiles}
                onPickFolder={handlePickFolder}
                onLoadSampleClip={handleLoadSampleClip}
                supportsFolderPicker={supportsFolderPicker}
                isGeneratingSample={isGeneratingSample}
                onDropFiles={(files) => addFilesToQueue(files, 'picker')}
              />

              <OffsetDeck
                recording={selectedRecording}
                totalQueueCount={recordings.length}
                currentTimeSec={currentTimeSec}
                offsetMs={offsetMs}
                onChangeOffset={setOffsetMs}
                silenceRanges={silenceRanges}
                onAddSilenceRange={handleAddSilenceRange}
                onRemoveSilenceRange={handleRemoveSilenceRange}
                onClearSilenceRanges={handleClearSilenceRanges}
                exportMode={exportMode}
                onChangeExportMode={setExportMode}
                presets={presets}
                onApplyPreset={handleApplyPreset}
                onSavePreset={(label, game) =>
                  handleAddPreset(label, game, offsetMs, exportMode)
                }
                onExportCurrent={handleExportCurrent}
                onBatchExportAll={handleBatchExportAll}
                isExporting={isExporting}
                exportProgress={exportProgress}
                exportStatus={exportStatus}
                batchLabel={batchLabel}
                exportError={exportError}
                lastExport={lastExport}
                hasWritableFolder={Boolean(folderHandle)}
                onSaveLastExportToFolder={handleSaveLastExportToFolder}
              />
            </div>
          </div>
        )}

        {activeView === 'presets' && (
          <PresetsView
            presets={presets}
            history={history}
            currentOffsetMs={offsetMs}
            currentMode={exportMode}
            onApplyAndOpenStudio={(preset) => {
              handleApplyPreset(preset);
              setActiveView('studio');
            }}
            onAddPreset={handleAddPreset}
            onDeletePreset={handleDeletePreset}
            onClearHistory={() => setHistory(clearExportHistory())}
          />
        )}
      </main>

      <AboutModal isOpen={isAboutOpen} onClose={() => setIsAboutOpen(false)} />
    </div>
  );
}
