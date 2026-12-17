package main

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/wailsapp/wails/v2/pkg/options"
	wailsRuntime "github.com/wailsapp/wails/v2/pkg/runtime"
)

const maxMarkdownFileBytes int64 = 10 * 1024 * 1024

var allowedRemoteMethods = map[string]bool{
	"GET":      true,
	"PUT":      true,
	"POST":     true,
	"OPTIONS":  true,
	"HEAD":     true,
	"PROPFIND": true,
	"MKCOL":    true,
}

// FileOpenResult はファイル開くダイアログの応答を表す。
type FileOpenResult struct {
	Canceled bool   `json:"canceled"`
	FilePath string `json:"filePath,omitempty"`
	Content  string `json:"content,omitempty"`
}

// RelativeFileOpenResult は相対パスリンク読み込みの応答を表す。
type RelativeFileOpenResult struct {
	Ok        bool   `json:"ok"`
	FilePath  string `json:"filePath,omitempty"`
	Content   string `json:"content,omitempty"`
	NotFound  bool   `json:"notFound,omitempty"`
	ErrorCode string `json:"errorCode,omitempty"`
	Error     string `json:"error,omitempty"`
}

// FileSaveResult はファイル保存ダイアログおよび上書き保存の応答を表す。
type FileSaveResult struct {
	Canceled bool   `json:"canceled"`
	FilePath string `json:"filePath,omitempty"`
}

// ExternalFileOpenPayload は起動引数・二重起動・ドロップで渡されたファイル読込結果を表す。
type ExternalFileOpenPayload struct {
	Ok        bool   `json:"ok"`
	FilePath  string `json:"filePath"`
	Content   string `json:"content,omitempty"`
	ErrorCode string `json:"errorCode,omitempty"`
	Error     string `json:"error,omitempty"`
}

// RemoteRequestPayload はWebDAV/OpenCloud向けプロキシHTTPリクエストの入力を表す。
type RemoteRequestPayload struct {
	URL              string            `json:"url"`
	Method           string            `json:"method"`
	Headers          map[string]string `json:"headers"`
	Body             string            `json:"body,omitempty"`
	ReadResponseBody bool              `json:"readResponseBody,omitempty"`
}

// RemoteRequestIpcResult はWebDAV/OpenCloud向けプロキシHTTPレスポンスを表す。
type RemoteRequestIpcResult struct {
	Ok         bool   `json:"ok"`
	Status     int    `json:"status"`
	StatusText string `json:"statusText"`
	BodyText   string `json:"bodyText,omitempty"`
	Error      string `json:"error,omitempty"`
}

// App はWailsフロントエンドへバインドするデスクトップ橋渡し本体。
type App struct {
	mu                       sync.Mutex
	ctx                      context.Context
	authorizedFilePaths      map[string]struct{}
	pendingExternalFilePaths []string
	rendererReady            bool
	hasUnsavedChanges        bool
}

// NewApp は初期起動時ファイル一覧を受け取ってAppを生成する。
func NewApp(initialFilePaths []string) *App {
	app := &App{
		authorizedFilePaths: make(map[string]struct{}),
	}
	app.enqueueExternalFilePaths(initialFilePaths)
	return app
}

func (a *App) authorizePath(resolvedPath string) {
	key := NormalizePathDedupeKey(resolvedPath)
	a.mu.Lock()
	a.authorizedFilePaths[key] = struct{}{}
	a.mu.Unlock()
}

func (a *App) isAuthorizedPath(resolvedPath string) bool {
	key := NormalizePathDedupeKey(resolvedPath)
	a.mu.Lock()
	_, ok := a.authorizedFilePaths[key]
	a.mu.Unlock()
	return ok
}

func (a *App) enqueueExternalFilePaths(filePaths []string) {
	if len(filePaths) == 0 {
		return
	}
	a.mu.Lock()
	defer a.mu.Unlock()

	existing := make(map[string]struct{}, len(a.pendingExternalFilePaths))
	for _, p := range a.pendingExternalFilePaths {
		existing[NormalizePathDedupeKey(p)] = struct{}{}
	}
	for _, rawPath := range filePaths {
		resolved := NormalizeAuthorizedPath(rawPath)
		key := NormalizePathDedupeKey(resolved)
		if _, dup := existing[key]; dup {
			continue
		}
		existing[key] = struct{}{}
		a.pendingExternalFilePaths = append(a.pendingExternalFilePaths, resolved)
	}
}

func (a *App) startup(ctx context.Context) {
	a.mu.Lock()
	a.ctx = ctx
	a.mu.Unlock()

	wailsRuntime.OnFileDrop(ctx, func(_ int, _ int, paths []string) {
		go a.handleDroppedFiles(paths)
	})
}

func (a *App) beforeClose(ctx context.Context) bool {
	a.mu.Lock()
	dirty := a.hasUnsavedChanges
	a.mu.Unlock()
	if !dirty || ctx == nil {
		return false
	}

	choice, err := wailsRuntime.MessageDialog(ctx, wailsRuntime.MessageDialogOptions{
		Type:          wailsRuntime.QuestionDialog,
		Title:         "確認",
		Message:       "未保存の変更があります。保存せずにウィンドウを閉じると編集内容が失われます。よろしいですか？",
		Buttons:       []string{"保存せずに閉じる", "キャンセル"},
		DefaultButton: "No",
		CancelButton:  "No",
	})
	if err != nil {
		return false
	}
	return choice != "Yes" && choice != "保存せずに閉じる"
}

func (a *App) onSecondInstanceLaunch(data options.SecondInstanceData) {
	filePaths := ExtractMarkdownFilePathsFromArgs(data.Args, data.WorkingDirectory)
	a.mu.Lock()
	ctx := a.ctx
	a.mu.Unlock()

	if ctx != nil {
		if wailsRuntime.WindowIsMinimised(ctx) {
			wailsRuntime.WindowUnminimise(ctx)
		}
		wailsRuntime.WindowShow(ctx)
	}
	a.dispatchExternalFilePaths(filePaths)
}

func (a *App) handleDroppedFiles(paths []string) {
	if len(paths) == 0 {
		return
	}
	a.mu.Lock()
	ctx := a.ctx
	ready := a.rendererReady
	a.mu.Unlock()

	if ctx == nil || !ready {
		validPaths := make([]string, 0, len(paths))
		for _, p := range paths {
			ext := strings.ToLower(filepath.Ext(p))
			if SupportedMarkdownExtensions[ext] {
				validPaths = append(validPaths, NormalizeAuthorizedPath(p))
			}
		}
		a.enqueueExternalFilePaths(validPaths)
		return
	}

	for _, rawPath := range paths {
		payload := a.readExternalMarkdownFile(rawPath)
		wailsRuntime.EventsEmit(ctx, "file:openedExternally", payload)
	}
}

func (a *App) dispatchExternalFilePaths(filePaths []string) {
	if len(filePaths) == 0 {
		return
	}
	a.mu.Lock()
	ctx := a.ctx
	ready := a.rendererReady
	a.mu.Unlock()

	if ctx != nil && ready {
		for _, rawPath := range filePaths {
			payload := a.readExternalMarkdownFile(rawPath)
			wailsRuntime.EventsEmit(ctx, "file:openedExternally", payload)
		}
		return
	}
	a.enqueueExternalFilePaths(filePaths)
}

func (a *App) readExternalMarkdownFile(rawPath string) ExternalFileOpenPayload {
	resolvedPath := NormalizeAuthorizedPath(rawPath)
	ext := strings.ToLower(filepath.Ext(resolvedPath))
	if !SupportedMarkdownExtensions[ext] {
		return ExternalFileOpenPayload{
			Ok:        false,
			FilePath:  resolvedPath,
			ErrorCode: "unsupported-ext",
			Error:     "Only .md, .markdown, and .txt files can be opened.",
		}
	}

	info, err := os.Stat(resolvedPath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return ExternalFileOpenPayload{
				Ok:        false,
				FilePath:  resolvedPath,
				ErrorCode: "not-found",
				Error:     "File not found.",
			}
		}
		return ExternalFileOpenPayload{
			Ok:        false,
			FilePath:  resolvedPath,
			ErrorCode: "read-error",
			Error:     err.Error(),
		}
	}
	if info.IsDir() {
		return ExternalFileOpenPayload{
			Ok:        false,
			FilePath:  resolvedPath,
			ErrorCode: "not-found",
			Error:     "Target is not a file.",
		}
	}
	if info.Size() > maxMarkdownFileBytes {
		return ExternalFileOpenPayload{
			Ok:        false,
			FilePath:  resolvedPath,
			ErrorCode: "too-large",
			Error:     "File size exceeds 10MB limit.",
		}
	}

	data, err := os.ReadFile(resolvedPath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return ExternalFileOpenPayload{
				Ok:        false,
				FilePath:  resolvedPath,
				ErrorCode: "not-found",
				Error:     "File not found.",
			}
		}
		return ExternalFileOpenPayload{
			Ok:        false,
			FilePath:  resolvedPath,
			ErrorCode: "read-error",
			Error:     err.Error(),
		}
	}

	a.authorizePath(resolvedPath)
	return ExternalFileOpenPayload{
		Ok:       true,
		FilePath: resolvedPath,
		Content:  string(data),
	}
}

// OpenFile はファイル選択ダイアログを開き、選択されたMarkdownファイルを読み込む。
func (a *App) OpenFile() (FileOpenResult, error) {
	a.mu.Lock()
	ctx := a.ctx
	a.mu.Unlock()

	chosen, err := wailsRuntime.OpenFileDialog(ctx, wailsRuntime.OpenDialogOptions{
		Title: "Markdownファイルを開く",
		Filters: []wailsRuntime.FileFilter{
			{DisplayName: "Markdown (*.md;*.markdown;*.txt)", Pattern: "*.md;*.markdown;*.txt"},
			{DisplayName: "すべてのファイル (*.*)", Pattern: "*.*"},
		},
	})
	if err != nil {
		return FileOpenResult{Canceled: true}, err
	}
	if strings.TrimSpace(chosen) == "" {
		return FileOpenResult{Canceled: true}, nil
	}

	resolvedPath := NormalizeAuthorizedPath(chosen)
	data, err := os.ReadFile(resolvedPath)
	if err != nil {
		return FileOpenResult{Canceled: true}, err
	}
	a.authorizePath(resolvedPath)
	return FileOpenResult{
		Canceled: false,
		FilePath: resolvedPath,
		Content:  string(data),
	}, nil
}

// OpenRelativeFile は許可済みの親ファイルパスを基準に相対パスのMarkdownファイルを読み込む。
func (a *App) OpenRelativeFile(baseFilePath, relativeHref string) RelativeFileOpenResult {
	if strings.TrimSpace(baseFilePath) == "" || strings.TrimSpace(relativeHref) == "" {
		return RelativeFileOpenResult{
			Ok:        false,
			ErrorCode: "invalid-path",
			Error:     "Invalid path arguments.",
		}
	}

	resolvedBase := NormalizeAuthorizedPath(baseFilePath)
	if !a.isAuthorizedPath(resolvedBase) {
		return RelativeFileOpenResult{
			Ok:        false,
			ErrorCode: "unauthorized",
			Error:     "Base file is not authorized.",
		}
	}

	segments, ok := ParseSafeRelativeSegments(relativeHref)
	if !ok {
		return RelativeFileOpenResult{
			Ok:        false,
			ErrorCode: "invalid-path",
			Error:     "Only relative paths are allowed.",
		}
	}

	joinParts := append([]string{filepath.Dir(resolvedBase)}, segments...)
	targetPath := NormalizeAuthorizedPath(filepath.Join(joinParts...))
	ext := strings.ToLower(filepath.Ext(targetPath))
	if !SupportedMarkdownExtensions[ext] {
		return RelativeFileOpenResult{
			Ok:        false,
			ErrorCode: "unsupported-ext",
			Error:     "Only .md, .markdown, and .txt files can be opened.",
		}
	}

	info, err := os.Stat(targetPath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return RelativeFileOpenResult{
				Ok:        false,
				NotFound:  true,
				ErrorCode: "not-found",
				Error:     "Linked file not found.",
			}
		}
		return RelativeFileOpenResult{
			Ok:        false,
			ErrorCode: "read-error",
			Error:     err.Error(),
		}
	}
	if info.IsDir() {
		return RelativeFileOpenResult{
			Ok:        false,
			NotFound:  true,
			ErrorCode: "not-found",
			Error:     "Target is not a file.",
		}
	}
	if info.Size() > maxMarkdownFileBytes {
		return RelativeFileOpenResult{
			Ok:        false,
			ErrorCode: "too-large",
			Error:     "File size exceeds 10MB limit.",
		}
	}

	data, err := os.ReadFile(targetPath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return RelativeFileOpenResult{
				Ok:        false,
				NotFound:  true,
				ErrorCode: "not-found",
				Error:     "Linked file not found.",
			}
		}
		return RelativeFileOpenResult{
			Ok:        false,
			ErrorCode: "read-error",
			Error:     err.Error(),
		}
	}

	a.authorizePath(targetPath)
	return RelativeFileOpenResult{
		Ok:       true,
		FilePath: targetPath,
		Content:  string(data),
	}
}

// SaveFile は許可済みパスがあれば直接上書き保存し、なければ別名保存ダイアログを開く。
func (a *App) SaveFile(filePath, content string) (FileSaveResult, error) {
	if strings.TrimSpace(filePath) == "" {
		return a.SaveFileAs(content)
	}
	resolvedPath := NormalizeAuthorizedPath(filePath)
	if !a.isAuthorizedPath(resolvedPath) {
		return a.SaveFileAs(content)
	}

	if err := os.WriteFile(resolvedPath, []byte(content), 0o644); err != nil {
		return FileSaveResult{Canceled: true}, err
	}
	return FileSaveResult{
		Canceled: false,
		FilePath: resolvedPath,
	}, nil
}

// SaveFileAs は保存先ダイアログを開いてMarkdownファイルを書き出す。
func (a *App) SaveFileAs(content string) (FileSaveResult, error) {
	a.mu.Lock()
	ctx := a.ctx
	a.mu.Unlock()

	chosen, err := wailsRuntime.SaveFileDialog(ctx, wailsRuntime.SaveDialogOptions{
		Title:           "名前を付けてMarkdownを保存",
		DefaultFilename: "document.md",
		Filters: []wailsRuntime.FileFilter{
			{DisplayName: "Markdown (*.md;*.markdown)", Pattern: "*.md;*.markdown"},
			{DisplayName: "すべてのファイル (*.*)", Pattern: "*.*"},
		},
	})
	if err != nil {
		return FileSaveResult{Canceled: true}, err
	}
	if strings.TrimSpace(chosen) == "" {
		return FileSaveResult{Canceled: true}, nil
	}

	resolvedPath := NormalizeAuthorizedPath(chosen)
	if err := os.WriteFile(resolvedPath, []byte(content), 0o644); err != nil {
		return FileSaveResult{Canceled: true}, err
	}
	a.authorizePath(resolvedPath)
	return FileSaveResult{
		Canceled: false,
		FilePath: resolvedPath,
	}, nil
}

// SaveHtmlFile は保存先ダイアログを開いてHTMLファイルを書き出す。
func (a *App) SaveHtmlFile(content, suggestedName string) (FileSaveResult, error) {
	a.mu.Lock()
	ctx := a.ctx
	a.mu.Unlock()

	defaultName := ResolveSafeDefaultFileName(suggestedName, "document.html")
	chosen, err := wailsRuntime.SaveFileDialog(ctx, wailsRuntime.SaveDialogOptions{
		Title:           "HTMLファイルとして保存",
		DefaultFilename: defaultName,
		Filters: []wailsRuntime.FileFilter{
			{DisplayName: "HTML (*.html;*.htm)", Pattern: "*.html;*.htm"},
			{DisplayName: "すべてのファイル (*.*)", Pattern: "*.*"},
		},
	})
	if err != nil {
		return FileSaveResult{Canceled: true}, err
	}
	if strings.TrimSpace(chosen) == "" {
		return FileSaveResult{Canceled: true}, nil
	}

	resolvedPath := NormalizeAuthorizedPath(chosen)
	if err := os.WriteFile(resolvedPath, []byte(content), 0o644); err != nil {
		return FileSaveResult{Canceled: true}, err
	}
	return FileSaveResult{
		Canceled: false,
		FilePath: resolvedPath,
	}, nil
}

// ResetFileSession は許可済みファイルパス一覧を初期化する。
func (a *App) ResetFileSession() {
	a.mu.Lock()
	a.authorizedFilePaths = make(map[string]struct{})
	a.mu.Unlock()
}

// HasPendingExternalFiles は起動時に未消費の外部ファイルがあるか返す。
func (a *App) HasPendingExternalFiles() bool {
	a.mu.Lock()
	has := len(a.pendingExternalFilePaths) > 0
	a.mu.Unlock()
	return has
}

// ConsumePendingExternalFiles は待機中の外部ファイル群を読み込んで返し、フロントエンド準備完了とする。
func (a *App) ConsumePendingExternalFiles() []ExternalFileOpenPayload {
	a.mu.Lock()
	a.rendererReady = true
	queued := append([]string(nil), a.pendingExternalFilePaths...)
	a.pendingExternalFilePaths = nil
	a.mu.Unlock()

	results := make([]ExternalFileOpenPayload, 0, len(queued))
	for _, filePath := range queued {
		results = append(results, a.readExternalMarkdownFile(filePath))
	}
	return results
}

// RemoteRequest はWebDAV/OpenCloud連携向けのHTTP通信をバックエンド経由で実行する。
func (a *App) RemoteRequest(payload RemoteRequestPayload) RemoteRequestIpcResult {
	rawURL := strings.TrimSpace(payload.URL)
	if !IsSafeExternalURL(rawURL) {
		return RemoteRequestIpcResult{
			Ok:         false,
			Status:     0,
			StatusText: "Bad Request",
			Error:      "Only http:// and https:// URLs are allowed.",
		}
	}

	method := strings.ToUpper(strings.TrimSpace(payload.Method))
	if !allowedRemoteMethods[method] {
		return RemoteRequestIpcResult{
			Ok:         false,
			Status:     0,
			StatusText: "Bad Request",
			Error:      "Unsupported HTTP method.",
		}
	}

	var bodyReader io.Reader
	if method == "PUT" || method == "POST" || method == "PROPFIND" {
		bodyReader = bytes.NewBufferString(payload.Body)
	}

	reqCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, method, rawURL, bodyReader)
	if err != nil {
		return RemoteRequestIpcResult{
			Ok:         false,
			Status:     0,
			StatusText: "Bad Request",
			Error:      err.Error(),
		}
	}

	for key, val := range payload.Headers {
		req.Header.Set(key, val)
	}

	client := &http.Client{Timeout: 15 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return RemoteRequestIpcResult{
			Ok:         false,
			Status:     0,
			StatusText: "Network Error",
			Error:      err.Error(),
		}
	}
	defer resp.Body.Close()

	ok := resp.StatusCode >= 200 && resp.StatusCode < 300
	statusText := strings.TrimSpace(http.StatusText(resp.StatusCode))
	if statusText == "" {
		statusText = resp.Status
	}

	var bodyText string
	if payload.ReadResponseBody && ok {
		if resp.ContentLength > maxMarkdownFileBytes {
			return RemoteRequestIpcResult{
				Ok:         false,
				Status:     http.StatusRequestEntityTooLarge,
				StatusText: "Payload Too Large",
				Error:      "File size exceeds 10MB limit.",
			}
		}
		limited := io.LimitReader(resp.Body, maxMarkdownFileBytes+1)
		buf, readErr := io.ReadAll(limited)
		if readErr != nil {
			return RemoteRequestIpcResult{
				Ok:         false,
				Status:     0,
				StatusText: "Network Error",
				Error:      readErr.Error(),
			}
		}
		if int64(len(buf)) > maxMarkdownFileBytes {
			return RemoteRequestIpcResult{
				Ok:         false,
				Status:     http.StatusRequestEntityTooLarge,
				StatusText: "Payload Too Large",
				Error:      "File size exceeds 10MB limit.",
			}
		}
		bodyText = string(buf)
	}

	var errMsg string
	if !ok {
		errMsg = strings.TrimSpace("HTTP " + resp.Status)
	}

	return RemoteRequestIpcResult{
		Ok:         ok,
		Status:     resp.StatusCode,
		StatusText: statusText,
		BodyText:   bodyText,
		Error:      errMsg,
	}
}

// OpenExternalURL は安全な http/https URL のみをOSの既定ブラウザで開く。
func (a *App) OpenExternalURL(rawURL string) {
	if !IsSafeExternalURL(rawURL) {
		return
	}
	a.mu.Lock()
	ctx := a.ctx
	a.mu.Unlock()
	if ctx != nil {
		wailsRuntime.BrowserOpenURL(ctx, strings.TrimSpace(rawURL))
	}
}

// SetHasUnsavedChanges はウィンドウ終了確認用に未保存タブの有無を保持する。
func (a *App) SetHasUnsavedChanges(dirty bool) {
	a.mu.Lock()
	a.hasUnsavedChanges = dirty
	a.mu.Unlock()
}
