import type {
  ElectronAPI,
  ExternalFileOpenPayload,
  FileOpenResult,
  FileSaveResult,
  RelativeFileOpenResult,
  RemoteRequestIpcResult,
  RemoteRequestPayload,
} from '../types/editor';

export interface WailsGoAppBinding {
  OpenFile?: () => Promise<FileOpenResult>;
  OpenRelativeFile?: (
    baseFilePath: string,
    relativeHref: string
  ) => Promise<RelativeFileOpenResult>;
  SaveFile?: (filePath: string, content: string) => Promise<FileSaveResult>;
  SaveFileAs?: (content: string) => Promise<FileSaveResult>;
  SaveHtmlFile?: (content: string, suggestedName: string) => Promise<FileSaveResult>;
  ResetFileSession?: () => Promise<void>;
  HasPendingExternalFiles?: () => Promise<boolean>;
  ConsumePendingExternalFiles?: () => Promise<ExternalFileOpenPayload[]>;
  RemoteRequest?: (payload: RemoteRequestPayload) => Promise<RemoteRequestIpcResult>;
  OpenExternalURL?: (rawURL: string) => Promise<void>;
  SetHasUnsavedChanges?: (dirty: boolean) => Promise<void>;
}

export interface WailsRuntimeBinding {
  EventsOn?: (
    eventName: string,
    callback: (...data: unknown[]) => void
  ) => () => void;
}

declare global {
  interface Window {
    go?: {
      main?: {
        App?: WailsGoAppBinding;
      };
    };
    runtime?: WailsRuntimeBinding;
    __WAILS_BRIDGE_ACTIVE__?: boolean;
    __DESKTOP_LAUNCH_FILE__?: boolean;
  }
}

/**
 * Wailsランタイムが注入されている場合のみ、既存のElectronAPI互換ブリッジをwindow.electronAPIへ接続する。
 * すでにElectron本体のpreloadが定義されている場合は上書きしない。
 */
export function installWailsDesktopBridge(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  if (window.electronAPI) {
    return false;
  }

  const app = window.go?.main?.App;
  const runtime = window.runtime;
  if (!app || typeof app.OpenFile !== 'function') {
    return false;
  }

  const bridge: ElectronAPI = {
    openFile: () => app.OpenFile!(),
    openRelativeFile: (baseFilePath: string, relativeHref: string) => {
      if (typeof app.OpenRelativeFile === 'function') {
        return app.OpenRelativeFile(baseFilePath, relativeHref);
      }
      return Promise.resolve({
        ok: false,
        errorCode: 'unauthorized',
        error: 'Unavailable.',
      });
    },
    saveFile: (filePath: string | null, content: string) => {
      if (typeof app.SaveFile === 'function') {
        return app.SaveFile(filePath ?? '', content);
      }
      return app.SaveFileAs ? app.SaveFileAs(content) : Promise.resolve({ canceled: true });
    },
    saveFileAs: (content: string) => {
      if (typeof app.SaveFileAs === 'function') {
        return app.SaveFileAs(content);
      }
      return Promise.resolve({ canceled: true });
    },
    saveHtmlFile: (content: string, suggestedName?: string) => {
      if (typeof app.SaveHtmlFile === 'function') {
        return app.SaveHtmlFile(content, suggestedName ?? '');
      }
      return Promise.resolve({ canceled: true });
    },
    resetFileSession: () => {
      if (typeof app.ResetFileSession === 'function') {
        return app.ResetFileSession();
      }
      return Promise.resolve();
    },
    consumePendingExternalFiles: () => {
      if (typeof app.ConsumePendingExternalFiles === 'function') {
        return app.ConsumePendingExternalFiles();
      }
      return Promise.resolve([]);
    },
    onExternalFileOpened: (listener: (payload: ExternalFileOpenPayload) => void) => {
      if (typeof runtime?.EventsOn !== 'function') {
        return () => {};
      }
      return runtime.EventsOn('file:openedExternally', (rawPayload: unknown) => {
        if (rawPayload && typeof rawPayload === 'object') {
          listener(rawPayload as ExternalFileOpenPayload);
        }
      });
    },
    remoteRequest: (payload: RemoteRequestPayload) => {
      if (typeof app.RemoteRequest === 'function') {
        return app.RemoteRequest(payload);
      }
      return Promise.resolve({
        ok: false,
        status: 0,
        statusText: 'Unavailable',
        error: 'Remote request is unavailable.',
      });
    },
    openExternalUrl: (url: string) => {
      if (typeof app.OpenExternalURL === 'function') {
        return app.OpenExternalURL(url);
      }
    },
    setHasUnsavedChanges: (dirty: boolean) => {
      if (typeof app.SetHasUnsavedChanges === 'function') {
        return app.SetHasUnsavedChanges(dirty);
      }
    },
  };

  window.electronAPI = bridge;
  window.__WAILS_BRIDGE_ACTIVE__ = true;
  return true;
}

/** Wailsデスクトップ版ブリッジが有効かどうかを返す */
export function isWailsDesktopBridgeActive(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.__WAILS_BRIDGE_ACTIVE__ && window.electronAPI)
  );
}

/** Wails起動時にコマンドライン引数由来の未消費ファイルがあるか問い合わせてフラグを同期する */
export async function detectWailsInitialLaunchFile(): Promise<boolean> {
  if (!isWailsDesktopBridgeActive()) {
    return false;
  }
  const hasPending = window.go?.main?.App?.HasPendingExternalFiles;
  if (typeof hasPending !== 'function') {
    return false;
  }
  try {
    const result = await hasPending();
    if (result) {
      window.__DESKTOP_LAUNCH_FILE__ = true;
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
