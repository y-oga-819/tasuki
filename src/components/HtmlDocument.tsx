import React, { useRef } from "react";

const FRAME_URL = `${import.meta.env.BASE_URL}doc-frame.html`;

/**
 * .html の文書を、tasuki の画面から切り離して表示する。
 *
 * 文書の中のスクリプトは動くが、sandbox があるので、tasuki の画面や
 * 命令(ファイルを読むなど)には触れない。
 */
export const HtmlDocument: React.FC<{ html: string; title: string; className?: string }> = ({
  html,
  title,
  className,
}) => {
  // 文書を渡すと、その文書の読み込みが終わったときにも onLoad が呼ばれる
  const sent = useRef(false);

  return (
    <iframe
      className={className}
      sandbox="allow-scripts"
      src={FRAME_URL}
      title={title}
      onLoad={(e) => {
        if (sent.current) return;
        sent.current = true;
        // sandbox の中は送り先の名前を持たないので、"*" でしか渡せない
        e.currentTarget.contentWindow?.postMessage(html, "*");
      }}
    />
  );
};
