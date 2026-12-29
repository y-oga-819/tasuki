import React, { useEffect, useRef, useState, useCallback } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSlug from "rehype-slug";
import rehypeRaw from "rehype-raw";
import GithubSlugger from "github-slugger";
import { renderMermaid, THEMES } from "beautiful-mermaid";
import { useUiStore } from "../store/uiStore";
import { useDocStore } from "../store/docStore";
import { useDiffStore } from "../store/diffStore";
import { useBlockedStore } from "../store/blockedStore";
import { BlockedNotice } from "./BlockedNotice";
import { HtmlDocument } from "./HtmlDocument";
import { MermaidZoomModal } from "./MermaidZoomModal";
import * as api from "../utils/tauri-api";
import { rehypeReplaceHidden } from "../utils/markdown-elements";
import s from "./MarkdownViewer.module.css";

function isHtmlFile(filename: string | null): boolean {
  return filename != null && /\.html$/i.test(filename);
}

export const MarkdownViewer: React.FC = () => {
  const { tocOpen, setTocOpen, markdownViewMode, setMarkdownViewMode } = useUiStore();
  const { selectedDoc, docContent, setDocContent, docSource } = useDocStore();
  // 差分が更新されたら、開いている文書も読み直す
  const diffResult = useDiffStore((s) => s.diffResult);
  const hasBlocked = useBlockedStore((s) => s.blocked.length > 0);
  const [tocItems, setTocItems] = useState<
    { id: string; text: string; level: number }[]
  >([]);
  const tocRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!selectedDoc) {
      setDocContent(null);
      return;
    }

    // 読み込み中に別の文書へ切り替わったら、遅れて届いた中身は使わない
    let cancelled = false;

    (async () => {
      try {
        let content: string;
        if (docSource === "design") {
          content = await api.readDesignDoc(selectedDoc.replace("design:", ""));
        } else if (docSource === "review") {
          content = await api.readReviewDoc(selectedDoc.replace("review:", ""));
        } else if (docSource === "external") {
          // external:{フォルダ}/{相対パス} を絶対パスにする
          const absPath = selectedDoc.replace("external:", "");
          content = await api.readExternalFile(absPath);
        } else {
          content = await api.readFile(selectedDoc);
        }
        if (cancelled) return;
        setDocContent(content);
        // 見出しから目次を作る(HTML ファイルでは作らない)
        if (isHtmlFile(selectedDoc)) {
          setTocItems([]);
        } else {
          const slugger = new GithubSlugger();
          const headingRegex = /^(#{1,6})\s+(.+)$/gm;
          const items: { id: string; text: string; level: number }[] = [];
          let match;
          while ((match = headingRegex.exec(content)) !== null) {
            const level = match[1].length;
            const text = match[2].trim();
            const id = slugger.slug(text);
            items.push({ id, text, level });
          }
          setTocItems(items);
        }
      } catch (err) {
        if (cancelled) return;
        setDocContent(`*Error loading document: ${err}*`);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedDoc, docSource, setDocContent, diffResult]);

  // 目次の外を押すと閉じる
  useEffect(() => {
    if (!tocOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (tocRef.current && !tocRef.current.contains(e.target as Node)) {
        setTocOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [tocOpen, setTocOpen]);

  const handleTocClick = useCallback(
    (e: React.MouseEvent, id: string) => {
      e.preventDefault();
      const el = document.getElementById(id);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
      setTocOpen(false);
    },
    [setTocOpen],
  );

  if (!selectedDoc) {
    return (
      <div className={`${s.viewer} ${s.empty}`} role="article" aria-label="Document">
        <p>Select a document from the sidebar to view.</p>
      </div>
    );
  }

  if (!docContent) {
    return (
      <div className={`${s.viewer} ${s.loading}`} role="article" aria-label="Document">
        <p>Loading...</p>
      </div>
    );
  }

  const isHtml = isHtmlFile(selectedDoc);

  return (
    <div className={s.viewer} role="article" aria-label="Document">
      {!isHtml && (
        <header className={s.toolbar}>
          {tocItems.length > 3 && (
            <div className={s.tocContainer} ref={tocRef}>
              <button
                className={s.tocToggleBtn}
                onClick={() => setTocOpen(!tocOpen)}
                title="Table of Contents"
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                  <path d="M1 2.75A.75.75 0 0 1 1.75 2h12.5a.75.75 0 0 1 0 1.5H1.75A.75.75 0 0 1 1 2.75zm0 5A.75.75 0 0 1 1.75 7h12.5a.75.75 0 0 1 0 1.5H1.75A.75.75 0 0 1 1 7.75zM1.75 12a.75.75 0 0 0 0 1.5h12.5a.75.75 0 0 0 0-1.5H1.75z" />
                </svg>
              </button>
              {tocOpen && (
                <nav className={s.tocDropdown}>
                  <h4 className={s.tocTitle}>Table of Contents</h4>
                  <ul className={s.tocList}>
                    {tocItems.map((item, i) => {
                      const levelClass = item.level >= 4 ? s.tocLevel4
                        : item.level === 3 ? s.tocLevel3
                        : item.level === 2 ? s.tocLevel2
                        : s.tocItem;
                      return (
                        <li
                          key={`${item.id}-${i}`}
                          className={levelClass}
                        >
                          <a
                            href={`#${item.id}`}
                            onClick={(e) => handleTocClick(e, item.id)}
                          >
                            {item.text}
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                </nav>
              )}
            </div>
          )}
          <div className={s.viewToggle}>
            <button
              className={`layout-btn ${markdownViewMode === "preview" ? "active" : ""}`}
              onClick={() => setMarkdownViewMode("preview")}
            >
              Preview
            </button>
            <button
              className={`layout-btn ${markdownViewMode === "raw" ? "active" : ""}`}
              onClick={() => setMarkdownViewMode("raw")}
            >
              Raw
            </button>
          </div>
          <BlockedNotice />
        </header>
      )}
      {isHtml && hasBlocked && (
        <header className={s.toolbar}>
          <BlockedNotice />
        </header>
      )}
      {isHtml ? (
        <HtmlDocument
          key={docContent}
          className={s.htmlFrame}
          html={docContent}
          title={selectedDoc}
        />
      ) : (
        <div className={s.scroll}>
        {markdownViewMode === "raw" ? (
          <pre className={s.raw}>{docContent}</pre>
        ) : (
        <article className={s.content}>
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            rehypePlugins={[rehypeSlug, rehypeRaw, rehypeReplaceHidden]}
            components={{
              code({ className, children, ...props }) {
                const match = /language-(\w+)/.exec(className || "");
                const language = match ? match[1] : "";

                // Mermaid の図
                if (language === "mermaid") {
                  return (
                    <MermaidBlock
                      code={String(children).replace(/\n$/, "")}
                    />
                  );
                }

                // 文の中のコード
                if (!className) {
                  return (
                    <code className={s.inlineCode} {...props}>
                      {children}
                    </code>
                  );
                }

                // 色付きのコードブロック
                return (
                  <pre className={`${s.codeBlock} ${className || ""}`}>
                    <code className={className} {...props}>
                      {children}
                    </code>
                  </pre>
                );
              },
              table({ children }) {
                return (
                  <div className={s.tableWrapper}>
                    <table>{children}</table>
                  </div>
                );
              },
            }}
          >
            {docContent}
          </ReactMarkdown>
        </article>
        )}
        </div>
      )}
    </div>
  );
};

const MermaidBlock: React.FC<{ code: string }> = ({ code }) => {
  const [state, setState] = useState<
    { status: "loading" } | { status: "ok"; svg: string } | { status: "error"; message: string }
  >({ status: "loading" });
  const [zoomOpen, setZoomOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;

    renderMermaid(code, THEMES["github-dark"])
      .then((result) => {
        // 図のフォントを Google Fonts から読む指定が入ってくる。画面の制限で止まるので、OS のフォントで出す
        const svg = result.replace(/@import url\('https:\/\/fonts\.googleapis\.com[^)]*\);/g, "");
        if (!cancelled) setState({ status: "ok", svg });
      })
      .catch((e) => {
        if (!cancelled) setState({ status: "error", message: e instanceof Error ? e.message : String(e) });
      });

    return () => {
      cancelled = true;
    };
  }, [code]);

  if (state.status === "error") {
    return (
      <div className={`${s.mermaidBlock} ${s.mermaidError}`} role="figure" aria-label="Mermaid diagram">
        <div className={s.mermaidLabel}>Mermaid Diagram (Error)</div>
        <pre className={s.mermaidSource}>
          <code>{code}</code>
        </pre>
      </div>
    );
  }

  if (state.status === "loading") {
    return (
      <div className={`${s.mermaidBlock} ${s.mermaidLoading}`} role="figure" aria-label="Mermaid diagram">
        <div className={s.mermaidLabel}>Mermaid Diagram</div>
        <div className={s.mermaidRenderArea}>Loading...</div>
      </div>
    );
  }

  return (
    <div className={s.mermaidBlock} role="figure" aria-label="Mermaid diagram">
      <button
        className={s.zoomBtn}
        onClick={() => setZoomOpen(true)}
        title="Zoom diagram"
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <path d="M1.5 1h4a.5.5 0 0 1 0 1H2.707l3.147 3.146a.5.5 0 1 1-.708.708L2 2.707V5.5a.5.5 0 0 1-1 0v-4a.5.5 0 0 1 .5-.5zm13 0a.5.5 0 0 1 .5.5v4a.5.5 0 0 1-1 0V2.707l-3.146 3.147a.5.5 0 1 1-.708-.708L13.293 2H10.5a.5.5 0 0 1 0-1h4zM1.5 15a.5.5 0 0 1-.5-.5v-4a.5.5 0 0 1 1 0v2.793l3.146-3.147a.5.5 0 1 1 .708.708L2.707 14H5.5a.5.5 0 0 1 0 1h-4zm13 0h-4a.5.5 0 0 1 0-1h2.793l-3.147-3.146a.5.5 0 0 1 .708-.708L14 13.293V10.5a.5.5 0 0 1 1 0v4a.5.5 0 0 1-.5.5z" />
        </svg>
      </button>
      <div
        ref={containerRef}
        className={s.mermaidRenderArea}
        dangerouslySetInnerHTML={{ __html: state.svg }}
      />
      {zoomOpen && (
        <MermaidZoomModal svg={state.svg} onClose={() => setZoomOpen(false)} />
      )}
    </div>
  );
};
