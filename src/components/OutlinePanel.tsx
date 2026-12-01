import { memo } from 'react';
import { ListTree, X } from 'lucide-react';
import { useI18n } from '../i18n';
import type { MarkdownHeadingItem } from '../utils/markdownOutline';

export interface OutlinePanelProps {
  headings: MarkdownHeadingItem[];
  onSelectHeading: (item: MarkdownHeadingItem, index: number) => void;
  onInsertToc: () => void;
  onClose: () => void;
}

const OutlinePanel = memo(function OutlinePanel({
  headings,
  onSelectHeading,
  onInsertToc,
  onClose,
}: OutlinePanelProps) {
  const { t } = useI18n();

  return (
    <aside className="outline-panel" aria-label={t.editor.outlineAriaLabel}>
      <div className="outline-panel-header">
        <div className="outline-panel-title-group">
          <ListTree size={14} />
          <span className="outline-panel-title">{t.editor.outlineTitle}</span>
        </div>
        <div className="outline-panel-actions">
          <button
            type="button"
            className="outline-insert-toc-btn"
            onClick={onInsertToc}
            title={t.toolbar.extToc}
          >
            {t.editor.outlineInsertTocBtn}
          </button>
          <button
            type="button"
            className="outline-close-btn"
            onClick={onClose}
            aria-label={t.editor.outlineCloseAria}
            title={t.editor.outlineCloseAria}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="outline-panel-body">
        {headings.length === 0 ? (
          <div className="outline-empty">{t.editor.outlineEmpty}</div>
        ) : (
          <ul className="outline-list">
            {headings.map((item, index) => (
              <li key={`${item.id}-${item.lineIndex}`} className="outline-list-row">
                <button
                  type="button"
                  className="outline-item-btn"
                  style={{ paddingLeft: `${8 + (item.level - 1) * 12}px` }}
                  onClick={() => onSelectHeading(item, index)}
                  title={item.text}
                >
                  <span className="outline-level-badge">H{item.level}</span>
                  <span className="outline-item-text">{item.text}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
});

export default OutlinePanel;
