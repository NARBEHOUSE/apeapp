import { useState } from 'react';
import { CloudOff, CloudDownload, RefreshCw, Trash2 } from 'lucide-react';
import { useGoogleAuth } from '../../contexts/GoogleAuthContext';

const MESSAGES = {
  pending: { title: 'Not backed up to Google Drive yet', detail: 'Your changes are saved on this device. Tap to back them up.' },
  error: { title: "Couldn't back up to Google Drive", detail: 'Your changes are saved on this device. Tap to back them up.' },
  behind: { title: 'Newer changes from your other device', detail: 'Tap to load them. Changes you made here are kept.' },
};

// Shown whenever this device and Google Drive are out of step, so a stalled
// backup (or another device's newer upload) is never silent.
export function SyncBanner() {
  const { isSignedIn, syncStatus, syncNow, heldRemovals, resolveHeldRemovals } = useGoogleAuth();
  const [answering, setAnswering] = useState(false);
  if (!isSignedIn) return null;

  // Another device removed a lot at once. Backups wait for an answer, because
  // uploading first would put the items back on Drive.
  if (heldRemovals) {
    const answer = (remove: boolean) => {
      setAnswering(true);
      resolveHeldRemovals(remove).finally(() => setAnswering(false));
    };
    return (
      <div data-sync-action className="bg-surface rounded-2xl p-4 mb-3 w-full border border-warning/40 space-y-3">
        <div className="flex items-start gap-3">
          <Trash2 size={16} className="text-warning shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <div className="text-sm font-medium">Your other device removed {heldRemovals.summary}</div>
            <div className="text-[0.6875rem] text-text-muted">
              Remove them here too? If you remove them, you can bring any back from Settings for 30 days. Backups wait until you choose.
            </div>
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={() => answer(false)} disabled={answering} className="btn-secondary flex-1 text-sm disabled:opacity-50">
            Keep them
          </button>
          <button onClick={() => answer(true)} disabled={answering} className="btn-secondary flex-1 text-sm text-danger disabled:opacity-50">
            Remove them
          </button>
        </div>
      </div>
    );
  }

  if (syncStatus !== 'pending' && syncStatus !== 'error' && syncStatus !== 'behind') return null;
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
