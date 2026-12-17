package main

import (
	"net/url"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
)

// SupportedMarkdownExtensions は本アプリで開けるローカルMarkdown系拡張子の一覧。
var SupportedMarkdownExtensions = map[string]bool{
	".md":       true,
	".markdown": true,
	".txt":      true,
}

var (
	drivePrefixRe = regexp.MustCompile(`^[a-zA-Z]:`)
	urlSchemeRe   = regexp.MustCompile(`^[a-zA-Z][a-zA-Z0-9+.-]*:`)
)

func isASCIIAlpha(b byte) bool {
	return (b >= 'a' && b <= 'z') || (b >= 'A' && b <= 'Z')
}

// NormalizeAuthorizedPath はファイルパスを正規化して絶対パスへ揃える。
func NormalizeAuthorizedPath(filePath string) string {
	abs, err := filepath.Abs(filepath.Clean(filePath))
	if err != nil {
		return filepath.Clean(filePath)
	}
	return abs
}

// NormalizePathDedupeKey はOSに応じた重複排除キー（Windowsは小文字化）を返す。
func NormalizePathDedupeKey(filePath string) string {
	if runtime.GOOS == "windows" {
		return strings.ToLower(filePath)
	}
	return filePath
}

func fileURLToLocalPath(rawURL string) (string, bool) {
	u, err := url.Parse(rawURL)
	if err != nil || !strings.EqualFold(u.Scheme, "file") {
		return "", false
	}

	unescapedPath, err := url.PathUnescape(u.Path)
	if err != nil {
		return "", false
	}

	if runtime.GOOS == "windows" {
		if u.Host != "" && !strings.EqualFold(u.Host, "localhost") {
			return `\\` + u.Host + filepath.FromSlash(unescapedPath), true
		}
		if len(unescapedPath) >= 3 && unescapedPath[0] == '/' && isASCIIAlpha(unescapedPath[1]) && unescapedPath[2] == ':' {
			unescapedPath = unescapedPath[1:]
		}
		return filepath.FromSlash(unescapedPath), true
	}

	return filepath.FromSlash(unescapedPath), true
}

// ExtractMarkdownFilePathsFromArgs は実行ファイル名を含まない引数スライスから対応拡張子のMarkdownファイルパスを抽出して正規化する。
func ExtractMarkdownFilePathsFromArgs(args []string, workingDir string) []string {
	if len(args) == 0 {
		return nil
	}

	var results []string
	seen := make(map[string]struct{})
	afterDoubleDash := false

	for _, rawArg := range args {
		candidate := strings.TrimSpace(rawArg)
		if candidate == "" {
			continue
		}
		if !afterDoubleDash && candidate == "--" {
			afterDoubleDash = true
			continue
		}
		if !afterDoubleDash && strings.HasPrefix(candidate, "-") {
			continue
		}

		if len(candidate) >= 2 && strings.HasPrefix(candidate, `"`) && strings.HasSuffix(candidate, `"`) {
			candidate = strings.TrimSpace(candidate[1 : len(candidate)-1])
			if candidate == "" {
				continue
			}
		}

		if strings.HasPrefix(strings.ToLower(candidate), "file://") {
			localPath, ok := fileURLToLocalPath(candidate)
			if !ok {
				continue
			}
			candidate = localPath
		}

		ext := strings.ToLower(filepath.Ext(candidate))
		if !SupportedMarkdownExtensions[ext] {
			continue
		}

		var resolved string
		if !filepath.IsAbs(candidate) && workingDir != "" {
			resolved = NormalizeAuthorizedPath(filepath.Join(workingDir, candidate))
		} else {
			resolved = NormalizeAuthorizedPath(candidate)
		}

		dedupeKey := NormalizePathDedupeKey(resolved)
		if _, exists := seen[dedupeKey]; exists {
			continue
		}
		seen[dedupeKey] = struct{}{}
		results = append(results, resolved)
	}

	return results
}

// ExtractMarkdownFilePathsFromArgv はコマンドライン引数から対応拡張子のMarkdownファイルパスを抽出して正規化する。
func ExtractMarkdownFilePathsFromArgv(argv []string, workingDir string) []string {
	if len(argv) <= 1 {
		return nil
	}
	return ExtractMarkdownFilePathsFromArgs(argv[1:], workingDir)
}

// ParseSafeRelativeSegments は相対パスのMarkdownリンクを安全に分解・検証する。
func ParseSafeRelativeSegments(rawRelativeHref string) ([]string, bool) {
	trimmed := strings.TrimSpace(rawRelativeHref)
	if trimmed == "" || strings.ContainsRune(trimmed, '\x00') {
		return nil, false
	}

	beforeHash := trimmed
	if hashIdx := strings.IndexByte(trimmed, '#'); hashIdx >= 0 {
		beforeHash = trimmed[:hashIdx]
	}
	cleanHref := beforeHash
	if queryIdx := strings.IndexByte(beforeHash, '?'); queryIdx >= 0 {
		cleanHref = beforeHash[:queryIdx]
	}
	cleanHref = strings.TrimSpace(cleanHref)

	if cleanHref == "" ||
		strings.HasPrefix(cleanHref, "/") ||
		strings.HasPrefix(cleanHref, `\`) ||
		drivePrefixRe.MatchString(cleanHref) ||
		urlSchemeRe.MatchString(cleanHref) {
		return nil, false
	}

	var decodedSegments []string
	for _, rawSeg := range strings.Split(cleanHref, "/") {
		if rawSeg == "" {
			continue
		}
		decoded, err := url.PathUnescape(rawSeg)
		if err != nil {
			return nil, false
		}
		if decoded == "" ||
			strings.ContainsRune(decoded, '\x00') ||
			strings.Contains(decoded, "/") ||
			strings.Contains(decoded, `\`) ||
			drivePrefixRe.MatchString(decoded) {
			return nil, false
		}
		decodedSegments = append(decodedSegments, decoded)
	}

	if len(decodedSegments) == 0 {
		return nil, false
	}
	return decodedSegments, true
}

// IsSafeExternalURL は http:// および https:// の外部URLのみを許可する。
func IsSafeExternalURL(rawURL string) bool {
	trimmed := strings.TrimSpace(rawURL)
	if trimmed == "" {
		return false
	}
	u, err := url.Parse(trimmed)
	if err != nil {
		return false
	}
	scheme := strings.ToLower(u.Scheme)
	return (scheme == "http" || scheme == "https") && u.Host != ""
}

// ResolveSafeDefaultFileName は保存ダイアログ向けの既定ファイル名からディレクトリ要素を除去する。
func ResolveSafeDefaultFileName(suggestedName, fallbackName string) string {
	trimmed := strings.TrimSpace(suggestedName)
	if trimmed == "" {
		return fallbackName
	}
	normalized := strings.ReplaceAll(trimmed, `\`, "/")
	base := strings.TrimSpace(filepath.Base(filepath.FromSlash(normalized)))
	if base == "" || base == "." || base == ".." {
		return fallbackName
	}
	return base
}
