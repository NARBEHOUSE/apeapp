import { CloudOff, RefreshCw } from 'lucide-react';
import { useGoogleAuth } from '../../contexts/GoogleAuthContext';

// Shown whenever this device holds changes Google Drive doesn't, so a stalled
// backup is never silent.
export function SyncBanner() {
  const { isSignedIn, syncStatus, syncNow } = useGoogleAuth();
  if (!isSignedIn || (syncStatus !== 'pending' && syncStatus !== 'error')) return null;

  return (
    <button
      data-sync-action
      onClick={() => syncNow()}
      className="bg-surface rounded-2xl p-4 mb-3 flex items-center gap-3 w-full text-left border border-warning/40 active:scale-[0.98] transition-transform"
    >
      <CloudOff size={16} className="text-warning shrink-0" />
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium">
          {syncStatus === 'error' ? "Couldn't back up to Google Drive" : 'Not backed up to Google Drive yet'}
        </div>
        <div className="text-[0.6875rem] text-text-muted">
          Your changes are saved on this device. Tap to back them up.
        </div>
      </div>
      <RefreshCw size={14} className="text-text-muted shrink-0" />
    </button>
  );
}
