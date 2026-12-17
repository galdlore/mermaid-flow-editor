package main

import (
	"path/filepath"
	"reflect"
	"testing"
)

func TestExtractMarkdownFilePathsFromArgv(t *testing.T) {
	workDir := filepath.Join("C:", "workspace")
	if filepath.Separator != '\\' {
		workDir = "/workspace"
	}

	argv := []string{
		"mermaid-markdown-editor.exe",
		"--flag",
		`"notes/spec.md"`,
		"notes/SPEC.MD",
		"README.markdown",
		"image.png",
		"--",
		"-leading-dash.txt",
	}

	got := ExtractMarkdownFilePathsFromArgv(argv, workDir)
	want := []string{
		NormalizeAuthorizedPath(filepath.Join(workDir, "notes", "spec.md")),
		NormalizeAuthorizedPath(filepath.Join(workDir, "README.markdown")),
		NormalizeAuthorizedPath(filepath.Join(workDir, "-leading-dash.txt")),
	}

	if !reflect.DeepEqual(got, want) {
		t.Fatalf("ExtractMarkdownFilePathsFromArgv() = %v, want %v", got, want)
	}
}

func TestExtractMarkdownFilePathsFromArgs(t *testing.T) {
	workDir := filepath.Join("C:", "workspace")
	if filepath.Separator != '\\' {
		workDir = "/workspace"
	}

	single := ExtractMarkdownFilePathsFromArgs([]string{"notes/second.md"}, workDir)
	wantSingle := []string{
		NormalizeAuthorizedPath(filepath.Join(workDir, "notes", "second.md")),
	}
	if !reflect.DeepEqual(single, wantSingle) {
		t.Fatalf("single ExtractMarkdownFilePathsFromArgs() = %v, want %v", single, wantSingle)
	}

	multi := ExtractMarkdownFilePathsFromArgs(
		[]string{`"docs/first.md"`, "docs/SECOND.markdown", "ignored.png"},
		workDir,
	)
	wantMulti := []string{
		NormalizeAuthorizedPath(filepath.Join(workDir, "docs", "first.md")),
		NormalizeAuthorizedPath(filepath.Join(workDir, "docs", "SECOND.markdown")),
	}
	if !reflect.DeepEqual(multi, wantMulti) {
		t.Fatalf("multi ExtractMarkdownFilePathsFromArgs() = %v, want %v", multi, wantMulti)
	}
}

func TestExtractMarkdownFilePathsFromFileURL(t *testing.T) {
	if filepath.Separator != '\\' {
		t.Skip("Windows file:/// URL test")
	}

	argv := []string{
		"mermaid-markdown-editor.exe",
		"file:///C:/Users/tester/docs/hello%20world.md",
	}
	got := ExtractMarkdownFilePathsFromArgv(argv, "")
	want := []string{`C:\Users\tester\docs\hello world.md`}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}
}

func TestParseSafeRelativeSegments(t *testing.T) {
	segs, ok := ParseSafeRelativeSegments("./docs/sub%20dir/guide.md#sec?x=1")
	if !ok || !reflect.DeepEqual(segs, []string{".", "docs", "sub dir", "guide.md"}) {
		t.Fatalf("unexpected segments: %v, ok=%v", segs, ok)
	}

	invalid := []string{
		"",
		"/abs/path.md",
		`\win\path.md`,
		"C:/secret.md",
		"https://example.com/a.md",
		"foo/%2e%2e/a%5Cb.md",
		"foo%00bar.md",
	}
	for _, raw := range invalid {
		if got, ok := ParseSafeRelativeSegments(raw); ok {
			t.Fatalf("expected invalid for %q, got %v", raw, got)
		}
	}
}

func TestIsSafeExternalURL(t *testing.T) {
	if !IsSafeExternalURL("https://example.com/docs") {
		t.Fatal("expected https URL to be safe")
	}
	if !IsSafeExternalURL("http://localhost:8080") {
		t.Fatal("expected http URL to be safe")
	}
	for _, raw := range []string{"", "javascript:alert(1)", "file:///C:/a.md", "ftp://example.com"} {
		if IsSafeExternalURL(raw) {
			t.Fatalf("expected %q to be rejected", raw)
		}
	}
}

func TestResolveSafeDefaultFileName(t *testing.T) {
	if got := ResolveSafeDefaultFileName(`C:\dir\report.html`, "document.html"); got != "report.html" {
		t.Fatalf("got %q", got)
	}
	if got := ResolveSafeDefaultFileName("   ", "document.html"); got != "document.html" {
		t.Fatalf("got %q", got)
	}
}
