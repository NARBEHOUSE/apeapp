import { CloudOff, CloudDownload, RefreshCw } from 'lucide-react';
import { useGoogleAuth } from '../../contexts/GoogleAuthContext';

const MESSAGES = {
  pending: { title: 'Not backed up to Google Drive yet', detail: 'Your changes are saved on this device. Tap to back them up.' },
  error: { title: "Couldn't back up to Google Drive", detail: 'Your changes are saved on this device. Tap to back them up.' },
  behind: { title: 'Newer changes from your other device', detail: 'Tap to load them. Nothing on this device is lost.' },
};

// Shown whenever this device and Google Drive are out of step, so a stalled
// backup (or another device's newer upload) is never silent.
export function SyncBanner() {
  const { isSignedIn, syncStatus, syncNow } = useGoogleAuth();
  if (!isSignedIn || (syncStatus !== 'pending' && syncStatus !== 'error' && syncStatus !== 'behind')) return null;
  const { title, detail } = MESSAGES[syncStatus];
  const Icon = syncStatus === 'behind' ? CloudDownload : CloudOff;

  return (
    <button
      data-sync-action
      onClick={() => syncNow()}
      className="bg-surface rounded-2xl p-4 mb-3 flex items-center gap-3 w-full text-left border border-warning/40 active:scale-[0.98] transition-transform"
    >
      <Icon size={16} className="text-warning shrink-0" />
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium">{title}</div>
        <div className="text-[0.6875rem] text-text-muted">{detail}</div>
      </div>
      <RefreshCw size={14} className="text-text-muted shrink-0" />
    </button>
  );
}
