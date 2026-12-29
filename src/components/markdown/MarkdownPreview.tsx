"use client";

import {
  useRef,
  useState,
  type FormEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  defaultUrlTransform,
  type Components,
  type UrlTransform,
} from "react-markdown";
import ReactMarkdown from "react-markdown";
import type { PluggableList } from "unified";
import rehypeHighlight from "rehype-highlight";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { Loader2, LockKeyhole, Eye, EyeOff, ShieldCheck } from "lucide-react";
import { useVault } from "@/components/workspace/VaultProvider";
import { cryptoErrorMessage, decryptText } from "@/lib/crypto";
import { cn } from "@/lib/utils";
import { CodeBlock } from "./CodeBlock";
import { DreamTable } from "./DreamTable";
import { SpreadsheetPreview } from "@/components/spreadsheet/SpreadsheetPreview";
import { MermaidDiagram } from "./MermaidDiagram";
import rehypeCallouts from "./plugins/rehype-callouts";
import rehypeHeadingIds from "./plugins/rehype-heading-ids";
import remarkWikilinks from "./plugins/remark-wikilinks";

const remarkPlugins: PluggableList = [remarkGfm, remarkMath, remarkWikilinks];

const rehypePlugins: PluggableList = [
  rehypeKatex,
  [
    rehypeHighlight,
    {
      detect: false,
      plainText: ["mermaid", "mdenc", "dreamtable", "sheet", "text", "txt", "plaintext", "none"],
    },
  ],
  rehypeCallouts,
  rehypeHeadingIds,
];

const urlTransform: UrlTransform = (url) => {
  if (typeof url === "string" && url.startsWith("wikilink:")) return url;
  return defaultUrlTransform(url);
};

function extractText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map((child) => extractText(child)).join("");
  if (typeof node === "object" && node !== null && "props" in node) {
    const props = (node as { props?: { children?: ReactNode } }).props;
    return extractText(props?.children);
  }
  return "";
}

interface MarkdownPreviewProps {
  content: string;
  /** Path of the note being rendered; used for wikilink resolution + relative actions. */
  currentPath: string;
  className?: string;
}

/**
 * Obsidian-style Markdown renderer:
 * - GitHub-flavored Markdown + KaTeX math
 * - foldable callouts as <details>/<summary>
 * - syntax-highlighted code blocks with copy buttons
 * - client-side Mermaid diagrams
 * - read-only Dream Table blocks (`dreamtable` YAML)
 * - read-only Excel Lite blocks (`sheet` Univer JSON)
 * - clickable [[wikilinks]] (open an existing note or prompt to create it)
 * - inline encrypted `mdenc` snippets that decrypt only in memory
 */
export function MarkdownPreview({ content, currentPath, className }: MarkdownPreviewProps) {
  const { openWikilink } = useVault();

  const components: Components = {
    pre: ({ children }) => (
      <PreviewPre currentPath={currentPath} onOpenWikilink={openWikilink}>
        {children}
      </PreviewPre>
    ),
    a: ({ href, children, node: _node, ...props }) => {
      if (typeof href === "string" && href.startsWith("wikilink:")) {
        const encoded = href.slice("wikilink:".length);
        let inner = encoded;
        try {
          inner = decodeURIComponent(encoded);
        } catch {
          // Keep the encoded text if it was malformed.
        }
        return (
          <a
            href="#"
            className="wikilink"
            title={`Open [[${inner}]]`}
            onClick={(event) => {
              event.preventDefault();
              void openWikilink(inner, currentPath);
            }}
          >
            {children}
          </a>
        );
      }
      const isExternal = typeof href === "string" && /^https?:\/\//i.test(href);
      return (
        <a
          href={href}
          {...props}
          {...(isExternal ? { target: "_blank", rel: "noopener noreferrer" } : {})}
        >
          {children}
        </a>
      );
    },
  };

  return (
    <div className={cn("markdown-body", className)}>
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        rehypePlugins={rehypePlugins}
        urlTransform={urlTransform}
        components={components}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                         Custom fenced code blocks                         */
/* -------------------------------------------------------------------------- */

interface PreviewPreProps {
  children: ReactNode;
  currentPath: string;
  onOpenWikilink: (inner: string, fromPath: string) => Promise<void>;
}

/**
 * react-markdown v10 no longer passes an `inline` prop to `code`. Handling
 * fenced/indented blocks at the `pre` level lets us read the language class and
 * extract the raw source (even after rehype-highlight wraps tokens in spans).
 */
function PreviewPre({ children, currentPath, onOpenWikilink }: PreviewPreProps) {
  const childList = Array.isArray(children) ? children : [children];
  const codeElement = childList.find(
    (child): child is ReactElement<{ className?: string; children?: ReactNode }> =>
      typeof child === "object" && child !== null && "props" in child,
  );

  if (!codeElement) {
    return <pre>{children}</pre>;
  }

  const className =
    typeof codeElement.props.className === "string" ? codeElement.props.className : "";
  const languageMatch = /(?:^|\s)language-([\w+#.-]+)/i.exec(className);
  const language = languageMatch?.[1]?.toLowerCase();
  const rawText = extractText(codeElement.props.children).replace(/\n$/, "");

  if (language === "mermaid") {
    return <MermaidDiagram code={rawText} />;
  }
  if (language === "mdenc") {
    // Keyed by payload so an edited/remounted ciphertext re-locks the widget.
    return (
      <EncryptedSnippet key={rawText} payload={rawText} currentPath={currentPath} />
    );
  }
  if (language === "dreamtable") {
    // Read-only Dream Table compatibility. Keyed by source so collapse state
    // resets when the note is edited.
    return (
      <DreamTable
        key={rawText}
        source={rawText}
        currentPath={currentPath}
        onOpenWikilink={onOpenWikilink}
      />
    );
  }
  if (language === "sheet") {
    // Read-only Excel Lite / Univer workbook preview for `sheet` fenced blocks.
    return (
      <SpreadsheetPreview
        key={rawText}
        source={rawText}
        currentPath={currentPath}
      />
    );
  }

  return (
    <CodeBlock code={rawText} language={language} className={className}>
      {codeElement.props.children}
    </CodeBlock>
  );
}

/* -------------------------------------------------------------------------- */
/*                        Inline encrypted mdenc snippet                      */
/* -------------------------------------------------------------------------- */

interface EncryptedSnippetProps {
  payload: string;
  currentPath: string;
}

/**
 * Preview widget for an inline ` ```mdenc ` fenced block. The payload JSON is
 * never shown by default: visitors must enter the password, after which the
 * plaintext exists only in this component's memory until they lock it.
 */
function EncryptedSnippet({ payload, currentPath }: EncryptedSnippetProps) {
  const [plaintext, setPlaintext] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const handleUnlock = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (!password) {
      setError("Enter the password to decrypt this snippet.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const text = await decryptText(payload, password);
      setPlaintext(text);
      setPassword("");
    } catch (caught) {
      setError(cryptoErrorMessage(caught));
      setPassword("");
      inputRef.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  const handleLock = () => {
    setPlaintext(null);
    setPassword("");
    setError(null);
    setShowPassword(false);
  };

  if (plaintext !== null) {
    return (
      <div className="encrypted-snippet encrypted-snippet-unlocked">
        <div className="encrypted-snippet-banner">
          <span className="flex min-w-0 items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#86efac]" />
            <span className="truncate">Decrypted in memory — Lock when done</span>
          </span>
          <button type="button" onClick={handleLock} className="encrypted-snippet-lock">
            <LockKeyhole className="h-3 w-3" />
            Lock
          </button>
        </div>
        <div className="encrypted-snippet-content">
          <MarkdownPreview content={plaintext} currentPath={currentPath} />
        </div>
      </div>
    );
  }

  return (
    <div className="encrypted-snippet encrypted-snippet-locked">
      <div className="encrypted-snippet-banner">
        <span className="flex min-w-0 items-center gap-1.5">
          <LockKeyhole className="h-3.5 w-3.5 shrink-0 text-[#a78bfa]" />
          <span className="truncate">Encrypted snippet · AES-256-GCM</span>
        </span>
        <span className="shrink-0 text-[10px] uppercase tracking-wider text-[#7466a8]">
          zero-knowledge
        </span>
      </div>
      <form onSubmit={(event) => void handleUnlock(event)} className="p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[170px] flex-1">
            <input
              ref={inputRef}
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Password to unlock this snippet"
              aria-label="Password to decrypt encrypted snippet"
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
              className="ow-input h-8 pr-9 text-[12.5px]"
            />
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              className="absolute right-1 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-[#8a8a8a] hover:bg-[#2a2a2a] hover:text-[#dadada]"
              title={showPassword ? "Hide password" : "Show password"}
              aria-label={showPassword ? "Hide password" : "Show password"}
              tabIndex={-1}
            >
              {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
          </div>
          <button type="submit" className="ow-btn ow-btn-primary ow-btn-sm h-8" disabled={busy}>
            {busy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <LockKeyhole className="h-3.5 w-3.5" />
            )}
            Unlock
          </button>
        </div>
        {error && (
          <p className="ow-error mt-2.5" role="alert">
            {error}
          </p>
        )}
        <p className="mt-2.5 text-[11px] leading-relaxed text-[#7e7e7e]">
          The plaintext is decrypted locally in this browser and is never sent to the server.
        </p>
      </form>
    </div>
  );
}
