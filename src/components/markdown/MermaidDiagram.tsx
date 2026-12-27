"use client";

import { useEffect, useId, useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";

interface MermaidDiagramProps {
  code: string;
}

/**
 * Client-side Mermaid renderer. Mermaid is loaded dynamically the first time a
 * diagram is encountered (it needs DOM APIs and is fairly large). Errors are
 * shown gracefully with the diagram source so a typo doesn't break the note.
 */
export function MermaidDiagram({ code }: MermaidDiagramProps) {
  // Stable per-instance DOM id for Mermaid (React's useId is hydration-safe).
  const reactId = useId();
  const renderId = `mermaid-${reactId.replace(/[^a-zA-Z0-9_-]/g, "") || "diagram"}`;
  const [rendered, setRendered] = useState<{
    code: string;
    svg: string;
    error: string | null;
  } | null>(null);

  // Any result for a different diagram source is treated as stale/loading.
  const current = rendered && rendered.code === code ? rendered : null;
  const loading = current === null;
  const error = current?.error ?? null;
  const svg = current?.svg ?? null;

  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      try {
        const mermaidModule = await import("mermaid");
        const mermaid = mermaidModule.default;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: "dark",
          fontFamily:
            'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
          themeVariables: {
            background: "#181818",
            primaryColor: "#2a2342",
            primaryTextColor: "#e8e4ff",
            primaryBorderColor: "#7c3aed",
            lineColor: "#8b7cf6",
            secondaryColor: "#262626",
            tertiaryColor: "#1e1e1e",
            clusterBkg: "#1c1c1c",
            clusterBorder: "#3b3b3b",
            edgeLabelBackground: "#181818",
            fontSize: "14px",
          },
        });

        const trimmed = code.trim();
        if (!trimmed) {
          throw new Error("This Mermaid block is empty.");
        }
        if (typeof document !== "undefined") {
          // Some Mermaid error paths append a temporary node with the render
          // id; make sure a previous attempt can't leave a duplicate around.
          document.getElementById(`d${renderId}`)?.remove();
        }
        const result = await mermaid.render(renderId, trimmed);
        if (!cancelled) {
          setRendered({ code, svg: result.svg, error: null });
        }
      } catch (caught) {
        if (!cancelled) {
          const message =
            caught instanceof Error ? caught.message : "Could not render this Mermaid diagram.";
          setRendered({ code, svg: "", error: message });
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [code, renderId]);

  return (
    <div className="mermaid-diagram">
      <div className="mermaid-diagram-header">
        <span>mermaid</span>
        <span className="text-[10px] uppercase tracking-wider text-[#666]">diagram</span>
      </div>
      <div className="mermaid-diagram-body">
        {loading && (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-[#8a8a8a]">
            <Loader2 className="h-4 w-4 animate-spin" />
            Rendering diagram…
          </div>
        )}
        {!loading && error && (
          <div className="p-3.5">
            <div className="flex items-start gap-2 text-xs text-[#fca5a5]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="min-w-0 break-words">
                Mermaid could not render this diagram. {error}
              </span>
            </div>
            <pre className="mt-3 overflow-x-auto rounded-md border border-[#2f2f2f] bg-[#141414] p-3 font-mono text-[11.5px] leading-relaxed text-[#9f9f9f]">
              <code>{code.trim()}</code>
            </pre>
          </div>
        )}
        {!loading && !error && svg && (
          <div
            className="mermaid-svg flex justify-center"
            // Mermaid output is sanitized by its strict security level.
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        )}
      </div>
    </div>
  );
}
