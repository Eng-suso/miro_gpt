import { memo, useState, type ComponentProps } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { closeOpenMarkdown } from "../lib/markdown";
import { IconCheck, IconCopy } from "./Icons";

export function useCopy(timeout = 1600) {
  const [copied, setCopied] = useState(false);
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), timeout);
    } catch {
      /* clipboard blocked */
    }
  };
  return { copied, copy };
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const { copied, copy } = useCopy();
  return (
    <div className="code">
      <div className="code-head">
        <span>{lang || "testo"}</span>
        <button type="button" className="code-copy" onClick={() => copy(code)} aria-label="Copia codice">
          {copied ? <IconCheck width={16} height={16} /> : <IconCopy width={16} height={16} />}
          <span>{copied ? "Copiato" : "Copia"}</span>
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  );
}

const components: ComponentProps<typeof ReactMarkdown>["components"] = {
  pre: ({ children }) => <>{children}</>,
  code({ className, children }) {
    const text = String(children ?? "");
    const lang = /language-(\w+)/.exec(className ?? "")?.[1];
    if (!lang && !text.includes("\n")) return <code className="inline-code">{children}</code>;
    return <CodeBlock lang={lang ?? ""} code={text.replace(/\n$/, "")} />;
  },
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noreferrer noopener">
      {children}
    </a>
  ),
  table: ({ children }) => (
    <div className="table-wrap">
      <table>{children}</table>
    </div>
  ),
};

export const Markdown = memo(function Markdown({ text, streaming = false }: { text: string; streaming?: boolean }) {
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {streaming ? closeOpenMarkdown(text) : text}
      </ReactMarkdown>
    </div>
  );
});
