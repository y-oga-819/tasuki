import React, { useEffect, useState } from "react";
import { highlightCode } from "../utils/shiki";

interface CodeSnippetProps {
  code: string;
  /** コードの言語を決めるための、ファイルのパス */
  filePath: string;
  className: string;
}

/** コメントが指すコードの引用。色が付くまでは、色なしで出しておく */
export const CodeSnippet: React.FC<CodeSnippetProps> = ({ code, filePath, className }) => {
  const [html, setHtml] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    highlightCode(code, filePath).then((highlighted) => {
      if (!cancelled) setHtml(highlighted);
    });
    return () => {
      cancelled = true;
    };
  }, [code, filePath]);

  if (html !== null) return <div className={className} dangerouslySetInnerHTML={{ __html: html }} />;
  return (
    <div className={className}>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  );
};
