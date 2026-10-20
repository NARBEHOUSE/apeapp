import { FolderX, RefreshCw } from 'lucide-react';
import { useLocalBackup } from '../../contexts/useLocalBackup';

// Shown when a local-only profile's automatic folder backup has stalled, so it's
// never silent. Google-linked profiles never see it (see LocalBackupContext).
export function LocalBackupBanner() {
  const { enabled, folderName, folderStatus, reconnectFolder } = useLocalBackup();
  if (!enabled || !folderName || (folderStatus !== 'needs-permission' && folderStatus !== 'error')) return null;

  return (
    <button
      onClick={() => reconnectFolder()}
      className="bg-surface rounded-2xl p-4 mb-3 flex items-center gap-3 w-full text-left border border-warning/40 active:scale-[0.98] transition-transform"
    >
      <FolderX size={16} className="text-warning shrink-0" />
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium">
          {folderStatus === 'error' ? "Couldn't save your backup file" : 'Backups to your folder are paused'}
        </div>
        <div className="text-[0.6875rem] text-text-muted">
          {folderStatus === 'error'
            ? 'Your data is still on this device. Tap to try again.'
            : `Your browser needs your OK to keep saving to “${folderName}”. Tap to allow.`}
        </div>
      </div>
      <RefreshCw size={14} className="text-text-muted shrink-0" />
    </button>
  );
}
