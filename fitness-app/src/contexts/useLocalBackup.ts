import { createContext, useContext } from 'react';

// 'off': no folder chosen. 'ok': backing up to the folder. 'needs-permission':
// the browser wants a tap to allow folder access again. 'error': a write failed.
export type FolderStatus = 'off' | 'ok' | 'needs-permission' | 'error';

export interface LocalBackupContextType {
  // Only local-only profiles get local backups and reminders. Google-linked
  // profiles back up to Drive, so none of this applies to them.
  enabled: boolean;
  folderSupported: boolean;
  folderName: string | null;
  folderStatus: FolderStatus;
  lastBackup: string | null;
  chooseFolder: () => Promise<void>;
  reconnectFolder: () => Promise<void>;
  stopFolderBackup: () => Promise<void>;
  downloadBackup: () => Promise<void>;
}

export const LocalBackupContext = createContext<LocalBackupContextType>({
  enabled: false,
  folderSupported: false,
  folderName: null,
  folderStatus: 'off',
  lastBackup: null,
  chooseFolder: async () => {},
  reconnectFolder: async () => {},
  stopFolderBackup: async () => {},
  downloadBackup: async () => {},
});

export function useLocalBackup() {
  return useContext(LocalBackupContext);
}
