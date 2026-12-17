package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/wailsapp/wails/v2/pkg/options"
)

func TestConsumePendingAndOpenRelativeAndSaveFile(t *testing.T) {
	dir := t.TempDir()
	mainPath := filepath.Join(dir, "main.md")
	subDir := filepath.Join(dir, "sub")
	if err := os.MkdirAll(subDir, 0o755); err != nil {
		t.Fatal(err)
	}
	linkedPath := filepath.Join(subDir, "linked.md")
	imgPath := filepath.Join(dir, "photo.png")

	if err := os.WriteFile(mainPath, []byte("# Main"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(linkedPath, []byte("# Linked"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(imgPath, []byte("png"), 0o644); err != nil {
		t.Fatal(err)
	}

	app := NewApp([]string{mainPath})
	if !app.HasPendingExternalFiles() {
		t.Fatal("expected pending external files")
	}

	pending := app.ConsumePendingExternalFiles()
	if len(pending) != 1 || !pending[0].Ok || pending[0].Content != "# Main" {
		t.Fatalf("unexpected pending payloads: %+v", pending)
	}
	if app.HasPendingExternalFiles() {
		t.Fatal("expected pending external files to be drained")
	}

	rel := app.OpenRelativeFile(mainPath, "./sub/linked.md#heading")
	if !rel.Ok || rel.Content != "# Linked" {
		t.Fatalf("OpenRelativeFile failed: %+v", rel)
	}

	badExt := app.OpenRelativeFile(mainPath, "./photo.png")
	if badExt.Ok || badExt.ErrorCode != "unsupported-ext" {
		t.Fatalf("expected unsupported-ext, got %+v", badExt)
	}

	badScheme := app.OpenRelativeFile(mainPath, "https://example.com/a.md")
	if badScheme.Ok || badScheme.ErrorCode != "invalid-path" {
		t.Fatalf("expected invalid-path, got %+v", badScheme)
	}

	missing := app.OpenRelativeFile(mainPath, "./missing.md")
	if missing.Ok || !missing.NotFound || missing.ErrorCode != "not-found" {
		t.Fatalf("expected not-found, got %+v", missing)
	}

	saveRes, err := app.SaveFile(linkedPath, "# Updated Linked")
	if err != nil || saveRes.Canceled || saveRes.FilePath != NormalizeAuthorizedPath(linkedPath) {
		t.Fatalf("SaveFile failed: %+v, err=%v", saveRes, err)
	}
	savedBytes, err := os.ReadFile(linkedPath)
	if err != nil || string(savedBytes) != "# Updated Linked" {
		t.Fatalf("unexpected saved content: %q, err=%v", string(savedBytes), err)
	}

	app.ResetFileSession()
	afterReset := app.OpenRelativeFile(mainPath, "./sub/linked.md")
	if afterReset.Ok || afterReset.ErrorCode != "unauthorized" {
		t.Fatalf("expected unauthorized after ResetFileSession, got %+v", afterReset)
	}
}

func TestOnSecondInstanceLaunchQueuesSingleArgFile(t *testing.T) {
	dir := t.TempDir()
	secondPath := filepath.Join(dir, "second.md")
	relativePath := filepath.Join(dir, "relative.md")

	if err := os.WriteFile(secondPath, []byte("# Second"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(relativePath, []byte("# Relative"), 0o644); err != nil {
		t.Fatal(err)
	}

	app := NewApp(nil)
	app.onSecondInstanceLaunch(options.SecondInstanceData{
		Args:             []string{secondPath},
		WorkingDirectory: dir,
	})
	app.onSecondInstanceLaunch(options.SecondInstanceData{
		Args:             []string{"relative.md"},
		WorkingDirectory: dir,
	})

	pending := app.ConsumePendingExternalFiles()
	if len(pending) != 2 {
		t.Fatalf("expected 2 pending external files, got %d (%+v)", len(pending), pending)
	}
	if !pending[0].Ok || pending[0].FilePath != NormalizeAuthorizedPath(secondPath) || pending[0].Content != "# Second" {
		t.Fatalf("unexpected first payload: %+v", pending[0])
	}
	if !pending[1].Ok || pending[1].FilePath != NormalizeAuthorizedPath(relativePath) || pending[1].Content != "# Relative" {
		t.Fatalf("unexpected second payload: %+v", pending[1])
	}
}

func TestRemoteRequest(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == "GET" && r.URL.Path == "/note.md":
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("hello remote"))
		case r.Method == "PUT" && r.URL.Path == "/note.md":
			w.WriteHeader(http.StatusNoContent)
		case r.Method == "GET" && r.URL.Path == "/huge":
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(strings.Repeat("a", int(maxMarkdownFileBytes)+10)))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	app := NewApp(nil)

	resGet := app.RemoteRequest(RemoteRequestPayload{
		URL:              srv.URL + "/note.md",
		Method:           "GET",
		ReadResponseBody: true,
	})
	if !resGet.Ok || resGet.Status != 200 || resGet.BodyText != "hello remote" {
		t.Fatalf("unexpected GET result: %+v", resGet)
	}

	resPut := app.RemoteRequest(RemoteRequestPayload{
		URL:    srv.URL + "/note.md",
		Method: "PUT",
		Body:   "updated",
	})
	if !resPut.Ok || resPut.Status != 204 {
		t.Fatalf("unexpected PUT result: %+v", resPut)
	}

	resHuge := app.RemoteRequest(RemoteRequestPayload{
		URL:              srv.URL + "/huge",
		Method:           "GET",
		ReadResponseBody: true,
	})
	if resHuge.Ok || resHuge.Status != http.StatusRequestEntityTooLarge {
		t.Fatalf("expected 413 for oversized response, got %+v", resHuge)
	}

	resBadURL := app.RemoteRequest(RemoteRequestPayload{
		URL:    "file:///C:/secret.txt",
		Method: "GET",
	})
	if resBadURL.Ok || resBadURL.Status != 0 {
		t.Fatalf("expected bad scheme rejection, got %+v", resBadURL)
	}

	resBadMethod := app.RemoteRequest(RemoteRequestPayload{
		URL:    srv.URL + "/note.md",
		Method: "TRACE",
	})
	if resBadMethod.Ok || resBadMethod.Status != 0 {
		t.Fatalf("expected bad method rejection, got %+v", resBadMethod)
	}
}
