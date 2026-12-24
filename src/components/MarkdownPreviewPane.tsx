import {
  isValidElement,
  memo,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeHighlight from 'rehype-highlight';
import 'katex/dist/katex.min.css';
import { Check, Copy, Link2, Pencil, Unlink2 } from 'lucide-react';
import { useI18n } from '../i18n';
import { renderMermaidSvg } from '../utils/mermaidRender';
import { remarkTableCellBr } from '../utils/remarkTableCellBr';
import { remarkCjkFriendlyEmphasis } from '../utils/remarkCjkFriendlyEmphasis';
import {
  rehypeSourceLine,
  remarkExtendedInline,
  remarkGithubAlerts,
  remarkSafeDetails,
  remarkTocAndHeadingIds,
} from '../utils/remarkExtendedMarkdown';

type RemarkPlugins = ComponentProps<typeof ReactMarkdown>['remarkPlugins'];
type RehypePlugins = ComponentProps<typeof ReactMarkdown>['rehypePlugins'];

const REMARK_PLUGINS: RemarkPlugins = [
  [remarkGfm, { singleTilde: false }],
  remarkCjkFriendlyEmphasis,
  remarkMath,
  remarkTableCellBr,
  remarkGithubAlerts,
  remarkSafeDetails,
  remarkExtendedInline,
  remarkTocAndHeadingIds,
];

const REHYPE_PLUGINS: RehypePlugins = [
  rehypeSourceLine,
  [rehypeKatex, { strict: 'ignore', throwOnError: false }],
  [rehypeHighlight, { plainText: ['mermaid'], detect: false }],
];

let previewMermaidRenderSeq = 0;

function extractReactText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractReactText).join('');
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractReactText(node.props.children);
  }
  return '';
}

function getCodePreLanguage(children: ReactNode): string | null {
  if (!isValidElement<{ className?: string }>(children)) {
    return null;
  }
  const match = /language-([^\s]+)/.exec(children.props.className || '');
  return match ? match[1] : null;
}

function isMermaidPreChild(children: ReactNode): boolean {
  const lang = getCodePreLanguage(children);
  return Boolean(lang && lang.toLowerCase() === 'mermaid');
}

const CodeCopyButton = memo(function CodeCopyButton({ code }: { code: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = (): void => {
    void navigator.clipboard?.writeText?.(code);
    setCopied(true);
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
    }
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setCopied(false);
    }, 1800);
  };

  return (
    <button
      type="button"
      className={`markdown-code-copy-btn ${copied ? 'is-copied' : ''}`}
      onClick={handleCopy}
      aria-label={t.editor.codeCopyAria}
      title={t.editor.codeCopyAria}
    >
      {copied ? <Check size={12} /> : <Copy size={12} />}
      <span>{copied ? t.editor.codeCopiedLabel : t.editor.codeCopyLabel}</span>
    </button>
  );
});

interface MermaidPreviewBlockProps {
  code: string;
  blockIndex: number;
  onEdit: (blockIndex: number, code: string) => void;
  onRenderPendingChange?: (delta: 1 | -1) => void;
}

const MermaidPreviewBlock = memo(function MermaidPreviewBlock({
  code,
  blockIndex,
  onEdit,
  onRenderPendingChange,
}: MermaidPreviewBlockProps) {
  const { t } = useI18n();
  const reactId = useId();
  const [svg, setSvg] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const hasRenderedOnceRef = useRef(false);
  const onRenderPendingChangeRef = useRef(onRenderPendingChange);
  onRenderPendingChangeRef.current = onRenderPendingChange;

  useEffect(() => {
    let cancelled = false;
    let inFlight = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const markStart = (): void => {
      if (!inFlight) {
        inFlight = true;
        onRenderPendingChangeRef.current?.(1);
      }
    };

    const markEnd = (): void => {
      if (inFlight) {
        inFlight = false;
        onRenderPendingChangeRef.current?.(-1);
      }
    };

    if (!code.trim()) {
      hasRenderedOnceRef.current = true;
      setSvg('');
      setError(t.editor.emptyMermaidError);
      return () => {
        cancelled = true;
        markEnd();
      };
    }

    previewMermaidRenderSeq += 1;
    const renderId = `mermaid_svg_${reactId.replace(/[^a-zA-Z0-9_]/g, '_')}_${Date.now()}_${previewMermaidRenderSeq}`;
    const delayMs = hasRenderedOnceRef.current ? 200 : 0;
    markStart();

    const renderDiagram = async (): Promise<void> => {
      try {
        const result = await renderMermaidSvg(renderId, code);
        if (!cancelled) {
          hasRenderedOnceRef.current = true;
          setSvg(result.svg);
          setError(result.error);
        }
      } finally {
        markEnd();
      }
    };

    if (delayMs === 0) {
      void renderDiagram();
    } else {
      timer = setTimeout(() => {
        timer = null;
        void renderDiagram();
      }, delayMs);
    }

    return () => {
      cancelled = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      markEnd();
    };
  }, [code, reactId, t.editor.emptyMermaidError]);

  return (
    <div className="mermaid-preview-card" data-mermaid-block="true">
      <button
        type="button"
        className="mermaid-edit-float-btn"
        onClick={() => onEdit(blockIndex, code)}
        title={t.editor.editDiagramTitle}
      >
        <Pencil size={14} />
        <span>{t.editor.editDiagramLabel}</span>
      </button>

      {error ? (
        <div className="mermaid-error-box">
          <strong>{t.editor.renderErrorTitle}</strong>
          <pre>{error}</pre>
        </div>
      ) : (
        <div className="mermaid-svg-container" dangerouslySetInnerHTML={{ __html: svg }} />
      )}
    </div>
  );
});

export interface MarkdownPreviewPaneProps {
  value: string;
  previewBodyRef: RefObject<HTMLDivElement>;
  previewScrollRef?: RefObject<HTMLDivElement>;
  onPreviewScroll?: () => void;
  onPreviewUserInteract?: () => void;
  scrollSyncEnabled?: boolean;
  onToggleScrollSync?: () => void;
  resolveBlockIndex: (startLine: number | undefined, codeText: string) => number;
  onEditMermaid: (blockIndex: number, code: string) => void;
  onOpenMarkdownLink?: (href: string) => void;
  isDocumentLink?: (href: string) => boolean;
  onRenderPendingChange?: (delta: 1 | -1) => void;
}

export default function MarkdownPreviewPane({
  value,
  previewBodyRef,
  previewScrollRef,
  onPreviewScroll,
  onPreviewUserInteract,
  scrollSyncEnabled = true,
  onToggleScrollSync,
  resolveBlockIndex,
  onEditMermaid,
  onOpenMarkdownLink,
  isDocumentLink,
  onRenderPendingChange,
}: MarkdownPreviewPaneProps) {
  const { t } = useI18n();
  const onEditMermaidRef = useRef(onEditMermaid);
  onEditMermaidRef.current = onEditMermaid;
  const onOpenMarkdownLinkRef = useRef(onOpenMarkdownLink);
  onOpenMarkdownLinkRef.current = onOpenMarkdownLink;
  const isDocumentLinkRef = useRef(isDocumentLink);
  isDocumentLinkRef.current = isDocumentLink;

  const handleEditMermaidStable = useRef((blockIndex: number, code: string) => {
    onEditMermaidRef.current(blockIndex, code);
  }).current;

  const markdownComponents = useMemo<Components>(
    () => ({
      a({ node: _node, href, children, className, title, onClick, ...rest }) {
        const rawHref = typeof href === 'string' ? href : '';
        const isInAppDocLink = rawHref
          ? (isDocumentLinkRef.current?.(rawHref) ?? false)
          : false;
        const isExternalHttp =
          !isInAppDocLink && /^https?:\/\//i.test(rawHref);
        const isHashAnchor = rawHref.startsWith('#');
        const combinedClassName = isInAppDocLink
          ? [className, 'markdown-doc-link'].filter(Boolean).join(' ')
          : className;

        return (
          <a
            {...rest}
            href={rawHref || undefined}
            className={combinedClassName}
            target={isExternalHttp ? '_blank' : undefined}
            rel={isExternalHttp ? 'noopener noreferrer' : undefined}
            title={isInAppDocLink ? t.editor.openLinkedDocTitle : title}
            onClick={(event) => {
              onClick?.(event);
              if (!rawHref) {
                event.preventDefault();
                return;
              }
              if (isHashAnchor) {
                let targetId = rawHref.slice(1);
                try {
                  targetId = decodeURIComponent(targetId);
                } catch {
                  // 不正なエンコード時は生の文字列で一致要素を探す
                }
                if (targetId && previewBodyRef.current) {
                  const targetEl = Array.from(
                    previewBodyRef.current.querySelectorAll('[id]')
                  ).find((el) => el.id === targetId);
                  if (targetEl) {
                    event.preventDefault();
                    targetEl.scrollIntoView?.({ block: 'start' });
                  }
                }
                return;
              }
              if (isInAppDocLink && onOpenMarkdownLinkRef.current) {
                event.preventDefault();
                onOpenMarkdownLinkRef.current(rawHref);
                return;
              }
              if (!isExternalHttp) {
                event.preventDefault();
                onOpenMarkdownLinkRef.current?.(rawHref);
              }
            }}
          >
            {children}
          </a>
        );
      },
      pre({ node, children, ...rest }) {
        const rawSourceLine =
          (rest as Record<string, unknown>)['data-source-line'] ??
          node?.position?.start?.line;
        const sourceLine =
          typeof rawSourceLine === 'number' || typeof rawSourceLine === 'string'
            ? rawSourceLine
            : undefined;
        if (isMermaidPreChild(children)) {
          return (
            <div className="mermaid-pre-container" data-source-line={sourceLine}>
              {children}
            </div>
          );
        }
        const lang = getCodePreLanguage(children);
        const rawCode = extractReactText(children).replace(/\n$/, '');
        return (
          <div className="markdown-code-block" data-source-line={sourceLine}>
            <div className="markdown-code-header">
              {lang ? <span className="markdown-code-lang-badge">{lang}</span> : <span />}
              <CodeCopyButton code={rawCode} />
            </div>
            <pre className="markdown-code-pre">{children}</pre>
          </div>
        );
      },
      code({ node, className, children, ...rest }) {
        const match = /language-(\w+)/.exec(className || '');
        if (match && match[1].toLowerCase() === 'mermaid') {
          const codeText = extractReactText(children).replace(/\n$/, '');
          const blockIndex = resolveBlockIndex(
            node?.position?.start.line,
            codeText
          );
          return (
            <MermaidPreviewBlock
              code={codeText}
              blockIndex={blockIndex}
              onEdit={handleEditMermaidStable}
              onRenderPendingChange={onRenderPendingChange}
            />
          );
        }
        return (
          <code className={className} {...rest}>
            {children}
          </code>
        );
      },
    }),
    [
      t.editor.openLinkedDocTitle,
      previewBodyRef,
      resolveBlockIndex,
      handleEditMermaidStable,
      onRenderPendingChange,
    ]
  );

  return (
    <section className="editor-pane-right">
      <div className="pane-header">
        <span>{t.editor.previewPaneHeader}</span>
        {onToggleScrollSync && (
          <button
            type="button"
            className={`split-scroll-sync-btn ${scrollSyncEnabled ? 'is-active' : ''}`}
            aria-pressed={scrollSyncEnabled}
            title={
              scrollSyncEnabled
                ? t.editor.scrollSyncOnTitle
                : t.editor.scrollSyncOffTitle
            }
            onClick={onToggleScrollSync}
          >
            {scrollSyncEnabled ? <Link2 size={12} /> : <Unlink2 size={12} />}
            <span>{t.editor.scrollSyncLabel}</span>
          </button>
        )}
      </div>
      <div
        ref={previewScrollRef}
        className="markdown-preview-scroll"
        onScroll={onPreviewScroll}
        onWheel={onPreviewUserInteract}
        onPointerDown={onPreviewUserInteract}
        onTouchStart={onPreviewUserInteract}
      >
        <div ref={previewBodyRef} className="markdown-preview-body">
          <ReactMarkdown
            remarkPlugins={REMARK_PLUGINS}
            rehypePlugins={REHYPE_PLUGINS}
            components={markdownComponents}
          >
            {value}
          </ReactMarkdown>
        </div>
      </div>
    </section>
  );
}
