import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ElectronAPI } from '../types/editor';
import {
  detectWailsInitialLaunchFile,
  installWailsDesktopBridge,
  isWailsDesktopBridgeActive,
} from './wailsBridge';

describe('wailsBridge', () => {
  const originalElectronAPI = window.electronAPI;
  const originalGo = window.go;
  const originalRuntime = window.runtime;
  const originalActive = window.__WAILS_BRIDGE_ACTIVE__;
  const originalLaunchFile = window.__DESKTOP_LAUNCH_FILE__;

  afterEach(() => {
    window.electronAPI = originalElectronAPI;
    window.go = originalGo;
    window.runtime = originalRuntime;
    window.__WAILS_BRIDGE_ACTIVE__ = originalActive;
    window.__DESKTOP_LAUNCH_FILE__ = originalLaunchFile;
    vi.restoreAllMocks();
  });

  it('does nothing outside Wails and does not overwrite existing electronAPI', () => {
    window.electronAPI = undefined;
    window.go = undefined;
    window.__WAILS_BRIDGE_ACTIVE__ = false;

    expect(installWailsDesktopBridge()).toBe(false);
    expect(isWailsDesktopBridgeActive()).toBe(false);
    expect(window.electronAPI).toBeUndefined();

    const existing = { openFile: vi.fn() } as unknown as ElectronAPI;
    window.electronAPI = existing;
    window.go = { main: { App: { OpenFile: vi.fn() } } };

    expect(installWailsDesktopBridge()).toBe(false);
    expect(window.electronAPI).toBe(existing);
  });

  it('installs Wails adapter into window.electronAPI without savePdfFile and handles events/launch flags', async () => {
    window.electronAPI = undefined;
    window.__WAILS_BRIDGE_ACTIVE__ = false;
    window.__DESKTOP_LAUNCH_FILE__ = false;

    const unsubscribeMock = vi.fn();
    let registeredCb: ((...args: unknown[]) => void) | null = null;
    const appMock = {
      OpenFile: vi.fn().mockResolvedValue({ canceled: false, filePath: 'C:\\a.md', content: '# A' }),
      OpenRelativeFile: vi.fn().mockResolvedValue({ ok: true, filePath: 'C:\\b.md', content: '# B' }),
      SaveFile: vi.fn().mockResolvedValue({ canceled: false, filePath: 'C:\\a.md' }),
      SaveFileAs: vi.fn().mockResolvedValue({ canceled: false, filePath: 'C:\\as.md' }),
      SaveHtmlFile: vi.fn().mockResolvedValue({ canceled: false, filePath: 'C:\\a.html' }),
      ResetFileSession: vi.fn().mockResolvedValue(undefined),
      HasPendingExternalFiles: vi.fn().mockResolvedValue(true),
      ConsumePendingExternalFiles: vi.fn().mockResolvedValue([{ ok: true, filePath: 'C:\\a.md', content: '# A' }]),
      RemoteRequest: vi.fn().mockResolvedValue({ ok: true, status: 200, statusText: 'OK', bodyText: 'hi' }),
      OpenExternalURL: vi.fn().mockResolvedValue(undefined),
      SetHasUnsavedChanges: vi.fn().mockResolvedValue(undefined),
    };

    window.go = { main: { App: appMock } };
    window.runtime = {
      EventsOn: vi.fn((_name, cb) => {
        registeredCb = cb;
        return unsubscribeMock;
      }),
    };

    expect(installWailsDesktopBridge()).toBe(true);
    expect(isWailsDesktopBridgeActive()).toBe(true);
    const installedApi = (window as { electronAPI?: ElectronAPI }).electronAPI;
    expect(installedApi).toBeDefined();
    expect(installedApi?.savePdfFile).toBeUndefined();

    expect(await detectWailsInitialLaunchFile()).toBe(true);
    expect(window.__DESKTOP_LAUNCH_FILE__).toBe(true);

    await installedApi?.saveFile(null, 'hello');
    expect(appMock.SaveFile).toHaveBeenCalledWith('', 'hello');

    await installedApi?.openExternalUrl?.('https://example.com');
    expect(appMock.OpenExternalURL).toHaveBeenCalledWith('https://example.com');

    await installedApi?.setHasUnsavedChanges?.(true);
    expect(appMock.SetHasUnsavedChanges).toHaveBeenCalledWith(true);

    const listener = vi.fn();
    const unsub = installedApi?.onExternalFileOpened?.(listener);
    const emitExternal = registeredCb as ((...args: unknown[]) => void) | null;
    emitExternal?.({ ok: true, filePath: 'C:\\drop.md', content: '# Drop' });
    expect(listener).toHaveBeenCalledWith({ ok: true, filePath: 'C:\\drop.md', content: '# Drop' });
    unsub?.();
    expect(unsubscribeMock).toHaveBeenCalledTimes(1);
  });
});
