"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Loader2,
  Network,
  RefreshCw,
} from "lucide-react";
import { useVault } from "@/components/workspace/VaultProvider";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { formatCount } from "@/lib/utils";
import type { GraphLink, GraphNode, GraphResponse } from "@/types/vault";
import { Modal } from "./Modal";

const GRAPH_WIDTH = 1000;
const GRAPH_HEIGHT = 680;
const GRAPH_PADDING_X = 74;
const GRAPH_PADDING_Y = 54;

interface LaidOutNode extends GraphNode {
  x: number;
  y: number;
  degree: number;
  radius: number;
}

interface LaidOutLink {
  source: string;
  target: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface GraphLayout {
  nodes: LaidOutNode[];
  links: LaidOutLink[];
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Deterministic force-directed layout (Fruchterman–Reingold style) computed
 * synchronously on the client. No randomness: identical graph data always
 * produces the identical picture, so re-opening the graph is stable.
 */
function layoutGraph(nodes: GraphNode[], links: GraphLink[]): GraphLayout {
  const count = nodes.length;
  if (count === 0) return { nodes: [], links: [] };

  const centerX = GRAPH_WIDTH / 2;
  const centerY = GRAPH_HEIGHT / 2;
  const indexById = new Map<string, number>();
  nodes.forEach((node, index) => indexById.set(node.id, index));

  const validLinks: Array<{ source: number; target: number }> = [];
  const degree = new Array<number>(count).fill(0);
  const neighborSets = new Set<string>();
  for (const link of links) {
    const source = indexById.get(link.source);
    const target = indexById.get(link.target);
    if (source === undefined || target === undefined || source === target) continue;
    // Avoid drawing duplicate undirected edges twice.
    const key = source < target ? `${source}:${target}` : `${target}:${source}`;
    if (neighborSets.has(key)) continue;
    neighborSets.add(key);
    validLinks.push({ source, target });
    degree[source] = (degree[source] ?? 0) + 1;
    degree[target] = (degree[target] ?? 0) + 1;
  }

  const maxRadius = Math.min(GRAPH_WIDTH, GRAPH_HEIGHT) * 0.36;
  const x = new Float64Array(count);
  const y = new Float64Array(count);

  if (count === 1) {
    x[0] = centerX;
    y[0] = centerY;
  } else {
    for (let i = 0; i < count; i += 1) {
      const node = nodes[i] as GraphNode;
      const hash = hashString(node.id);
      const angle = ((hash % 10_000) / 10_000) * Math.PI * 2 + i * 0.61803398875;
      const radius = 34 + Math.sqrt((i + 0.5) / count) * maxRadius;
      x[i] = centerX + Math.cos(angle) * radius * 1.28;
      y[i] = centerY + Math.sin(angle) * radius * 0.78;
    }
  }

  const usableWidth = GRAPH_WIDTH - GRAPH_PADDING_X * 2;
  const usableHeight = GRAPH_HEIGHT - GRAPH_PADDING_Y * 2;
  const idealDistance = Math.sqrt((usableWidth * usableHeight) / Math.max(count, 1)) * 0.46;
  const kSquared = idealDistance * idealDistance;
  const iterations = count > 120 ? 190 : 260;
  let temperature = 86;

  const dispX = new Float64Array(count);
  const dispY = new Float64Array(count);

  for (let iteration = 0; iteration < iterations; iteration += 1) {
    dispX.fill(0);
    dispY.fill(0);

    // Repulsion between every pair of nodes.
    for (let i = 0; i < count; i += 1) {
      const xi = x[i] as number;
      const yi = y[i] as number;
      for (let j = i + 1; j < count; j += 1) {
        let dx = xi - (x[j] as number);
        let dy = yi - (y[j] as number);
        let distance = Math.sqrt(dx * dx + dy * dy);
        if (distance < 0.05) {
          // Deterministic tiny nudge for perfectly overlapping nodes.
          dx = ((i + 1) % 7) - 3 || 1;
          dy = ((j + 2) % 5) - 2 || -1;
          distance = Math.sqrt(dx * dx + dy * dy);
        }
        const force = kSquared / distance;
        const fx = (dx / distance) * force;
        const fy = (dy / distance) * force;
        dispX[i] = (dispX[i] as number) + fx;
        dispY[i] = (dispY[i] as number) + fy;
        dispX[j] = (dispX[j] as number) - fx;
        dispY[j] = (dispY[j] as number) - fy;
      }
    }

    // Hooke attraction along wikilink edges.
    for (const link of validLinks) {
      const s = link.source;
      const t = link.target;
      let dx = (x[t] as number) - (x[s] as number);
      let dy = (y[t] as number) - (y[s] as number);
      let distance = Math.sqrt(dx * dx + dy * dy);
      if (distance < 0.05) {
        dx = 0.5;
        dy = 0.5;
        distance = Math.sqrt(0.5);
      }
      const force = (distance * distance) / idealDistance;
      const fx = (dx / distance) * force;
      const fy = (dy / distance) * force;
      dispX[s] = (dispX[s] as number) + fx;
      dispY[s] = (dispY[s] as number) + fy;
      dispX[t] = (dispX[t] as number) - fx;
      dispY[t] = (dispY[t] as number) - fy;
    }

    // Gentle gravity keeps disconnected components from drifting away.
    for (let i = 0; i < count; i += 1) {
      const gravity = 0.035;
      dispX[i] = (dispX[i] as number) + (centerX - (x[i] as number)) * gravity;
      dispY[i] = (dispY[i] as number) + (centerY - (y[i] as number)) * gravity;
    }

    // Limit displacement by the current temperature and stay inside the frame.
    for (let i = 0; i < count; i += 1) {
      const dfx = dispX[i] as number;
      const dfy = dispY[i] as number;
      const magnitude = Math.sqrt(dfx * dfx + dfy * dfy);
      if (magnitude > 0.0001) {
        const step = Math.min(magnitude, temperature) / magnitude;
        const nextX = (x[i] as number) + dfx * step;
        const nextY = (y[i] as number) + dfy * step;
        x[i] = Math.min(GRAPH_WIDTH - GRAPH_PADDING_X, Math.max(GRAPH_PADDING_X, nextX));
        y[i] = Math.min(GRAPH_HEIGHT - GRAPH_PADDING_Y, Math.max(GRAPH_PADDING_Y, nextY));
      }
    }

    temperature = Math.max(0.6, temperature * 0.975);
  }

  const laidOutNodes: LaidOutNode[] = nodes.map((node, index) => {
    const deg = degree[index] ?? 0;
    return {
      ...node,
      x: x[index] as number,
      y: y[index] as number,
      degree: deg,
      radius: 4.6 + Math.min(8.2, Math.sqrt(deg) * 2.75),
    };
  });

  const positionById = new Map<string, LaidOutNode>();
  for (const node of laidOutNodes) positionById.set(node.id, node);

  const laidOutLinks: LaidOutLink[] = [];
  for (const link of validLinks) {
    const sourceNode = laidOutNodes[link.source];
    const targetNode = laidOutNodes[link.target];
    if (!sourceNode || !targetNode) continue;
    laidOutLinks.push({
      source: sourceNode.id,
      target: targetNode.id,
      x1: sourceNode.x,
      y1: sourceNode.y,
      x2: targetNode.x,
      y2: targetNode.y,
    });
  }

  return { nodes: laidOutNodes, links: laidOutLinks };
}

function truncateLabel(value: string, maxLength = 22): string {
  const characters = Array.from(value);
  if (characters.length <= maxLength) return value;
  return `${characters.slice(0, maxLength - 1).join("")}…`;
}

/** Vault graph modal: fetches wikilink graph and renders an interactive SVG. */
export function GraphModal() {
  const { closeModal, openFile } = useVault();
  const [result, setResult] = useState<{
    nonce: number;
    data: GraphResponse | null;
    error: string | null;
  } | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  // A result for an older reload nonce is stale, so refreshing or retrying
  // immediately shows the loading state without resetting state in the effect.
  const current = result && result.nonce === reloadNonce ? result : null;
  const loading = current === null;
  const data = current?.data ?? null;
  const error = current?.error ?? null;

  useEffect(() => {
    const controller = new AbortController();

    apiFetch<GraphResponse>("/api/search?graph=1", { signal: controller.signal })
      .then((response) => {
        if (controller.signal.aborted) return;
        setResult({ nonce: reloadNonce, data: response, error: null });
      })
      .catch((caught) => {
        if (controller.signal.aborted) return;
        setResult({
          nonce: reloadNonce,
          data: null,
          error: errorMessage(caught, "Could not build the vault graph."),
        });
      });

    return () => controller.abort();
  }, [reloadNonce]);

  const layout = useMemo<GraphLayout | null>(
    () => (data ? layoutGraph(data.nodes, data.links) : null),
    [data],
  );

  const neighbors = useMemo<Set<string>>(() => {
    const set = new Set<string>();
    if (!hoveredId || !data) return set;
    for (const link of data.links) {
      if (link.source === hoveredId) set.add(link.target);
      else if (link.target === hoveredId) set.add(link.source);
    }
    return set;
  }, [data, hoveredId]);

  const handleOpenNode = (node: GraphNode) => {
    closeModal();
    void openFile(node.id);
  };

  const nodeCount = layout?.nodes.length ?? 0;
  const linkCount = layout?.links.length ?? 0;
  const denseGraph = nodeCount > 85;

  return (
    <Modal
      title="Graph view"
      description="Wikilink connections between the Markdown notes in your vault."
      icon={<Network className="h-4 w-4" />}
      onClose={closeModal}
      size="xl"
      bodyClassName="p-0"
    >
      <div className="relative h-[min(62vh,580px)] min-h-[340px] w-full overflow-hidden bg-[#131313]">
        {/* Subtle dotted canvas backdrop */}
        <div
          className="pointer-events-none absolute inset-0 opacity-60"
          style={{
            backgroundImage:
              "radial-gradient(circle at 1px 1px, rgba(255,255,255,0.055) 1px, transparent 0)",
            backgroundSize: "22px 22px",
          }}
          aria-hidden="true"
        />

        {/* Loading */}
        {loading && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2.5 bg-[#131313]/85 text-[12.5px] text-[#a8a8a8] backdrop-blur-[1px]">
            <Loader2 className="h-6 w-6 animate-spin text-[#a78bfa]" />
            Scanning notes for wikilinks…
            <span className="text-[11px] text-[#6f6f6f]">
              Files are read from GitHub and cached briefly
            </span>
          </div>
        )}

        {/* Error */}
        {!loading && error && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 px-6 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#4a2a2a] bg-[#2a1818]">
              <AlertTriangle className="h-5 w-5 text-[#f87171]" />
            </div>
            <div>
              <p className="text-[13.5px] font-medium text-[#f0f0f0]">
                Could not load the graph
              </p>
              <p className="mt-1 max-w-md break-words text-[12px] leading-relaxed text-[#9a9a9a]">
                {error}
              </p>
            </div>
            <button
              type="button"
              className="ow-btn ow-btn-secondary"
              onClick={() => setReloadNonce((value) => value + 1)}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Try again
            </button>
          </div>
        )}

        {/* Empty vault */}
        {!loading && !error && data && nodeCount === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center">
            <Network className="h-7 w-7 text-[#5c5c5c]" />
            <p className="text-[13.5px] font-medium text-[#dedede]">
              No Markdown notes to graph yet
            </p>
            <p className="max-w-sm text-[12px] leading-relaxed text-[#8a8a8a]">
              Create a few notes and connect them with{" "}
              <code className="rounded bg-[#242424] px-1 py-0.5 font-mono text-[11px] text-[#c4b5fd]">
                [[wikilinks]]
              </code>{" "}
              to see them here.
            </p>
          </div>
        )}

        {/* Graph */}
        {!loading && !error && data && layout && nodeCount > 0 && (
          <svg
            viewBox={`0 0 ${GRAPH_WIDTH} ${GRAPH_HEIGHT}`}
            className="relative z-[1] h-full w-full"
            role="img"
            aria-label={`Graph of ${nodeCount} notes connected by ${linkCount} wikilinks`}
            preserveAspectRatio="xMidYMid meet"
          >
            {/* Links */}
            <g aria-hidden="true">
              {layout.links.map((link, index) => {
                const highlighted =
                  hoveredId !== null &&
                  (link.source === hoveredId || link.target === hoveredId);
                const dimmed =
                  hoveredId !== null && !highlighted;
                return (
                  <line
                    key={`${link.source}->${link.target}-${index}`}
                    x1={link.x1}
                    y1={link.y1}
                    x2={link.x2}
                    y2={link.y2}
                    stroke={highlighted ? "#a78bfa" : "#7c3aed"}
                    strokeOpacity={highlighted ? 0.9 : dimmed ? 0.08 : 0.27}
                    strokeWidth={highlighted ? 1.8 : 1.05}
                    strokeLinecap="round"
                  />
                );
              })}
            </g>

            {/* Nodes */}
            <g>
              {layout.nodes.map((node) => {
                const hovered = node.id === hoveredId;
                const neighbor = hoveredId !== null && neighbors.has(node.id);
                const dimmed = hoveredId !== null && !hovered && !neighbor;
                const showLabel =
                  !denseGraph ||
                  hovered ||
                  neighbor ||
                  node.degree >= 2 ||
                  hoveredId === null;
                const labelY = Math.min(GRAPH_HEIGHT - 14, node.y + node.radius + 13);
                const safeCenterLabelY = Math.max(18, labelY);

                return (
                  <g
                    key={node.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`Open ${node.title}`}
                    className="cursor-pointer outline-none"
                    opacity={dimmed ? 0.24 : 1}
                    onMouseEnter={() => setHoveredId(node.id)}
                    onMouseLeave={() =>
                      setHoveredId((current) => (current === node.id ? null : current))
                    }
                    onFocus={() => setHoveredId(node.id)}
                    onBlur={() =>
                      setHoveredId((current) => (current === node.id ? null : current))
                    }
                    onClick={() => handleOpenNode(node)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        handleOpenNode(node);
                      }
                    }}
                  >
                    <title>
                      {node.title}
                      {"\n"}
                      {node.id}
                      {"\n"}
                      {node.degree} link{node.degree === 1 ? "" : "s"} — click to open
                    </title>

                    {(hovered || neighbor) && (
                      <circle
                        cx={node.x}
                        cy={node.y}
                        r={node.radius + 6}
                        fill="#8b5cf6"
                        opacity={0.2}
                      />
                    )}
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r={hovered ? node.radius + 2 : node.radius}
                      fill={
                        hovered
                          ? "#e9dcff"
                          : neighbor
                            ? "#c4b5fd"
                            : node.degree > 0
                              ? "#9b7cf5"
                              : "#7c7c86"
                      }
                      stroke={hovered ? "#7c3aed" : "#151515"}
                      strokeWidth={hovered ? 2.5 : 1.6}
                    />
                    {showLabel && (
                      <text
                        x={node.x}
                        y={safeCenterLabelY}
                        textAnchor="middle"
                        fontSize={hovered ? 12.5 : 11}
                        fontWeight={hovered || neighbor ? 600 : 400}
                        fill={
                          hovered
                            ? "#ffffff"
                            : neighbor
                              ? "#e2d8ff"
                              : "#a4a4a4"
                        }
                        style={{ pointerEvents: "none", userSelect: "none" }}
                      >
                        {truncateLabel(node.title)}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          </svg>
        )}

        {/* Floating legend */}
        {!loading && !error && nodeCount > 0 && (
          <div className="pointer-events-none absolute bottom-2.5 left-3 z-10 flex flex-wrap items-center gap-x-3.5 gap-y-1 rounded-md border border-[#2c2c2c]/80 bg-[#181818]/85 px-2.5 py-1.5 text-[10.5px] text-[#8f8f8f] backdrop-blur-sm">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#9b7cf5]" />
              linked note
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#7c7c86]" />
              no links yet
            </span>
            <span className="hidden sm:inline">Node size = number of links</span>
            <span className="hidden md:inline">Click a note to open it</span>
          </div>
        )}
      </div>

      {/* Footer stats + actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#2d2d2d] px-4 py-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#8d8d8d]">
          <span className="font-medium text-[#cfcfcf]">
            {formatCount(nodeCount)} note{nodeCount === 1 ? "" : "s"}
          </span>
          <span className="flex items-center gap-1">
            <span className="h-px w-3 bg-[#8b5cf6]" />
            {formatCount(linkCount)} link{linkCount === 1 ? "" : "s"}
          </span>
          {data && data.encryptedSkipped > 0 && (
            <span className="text-[#8d86a3]" title="Encrypted .mdenc files are never decrypted or indexed for the graph">
              {data.encryptedSkipped} encrypted note
              {data.encryptedSkipped === 1 ? "" : "s"} hidden
            </span>
          )}
          {data?.truncated && (
            <span className="text-[#d4b06a]" title="Only the first notes by path and up to 4,000 links are graphed">
              Graph truncated for performance
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            className="ow-btn ow-btn-secondary ow-btn-sm"
            onClick={() => setReloadNonce((value) => value + 1)}
            disabled={loading}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button type="button" className="ow-btn ow-btn-secondary ow-btn-sm" onClick={closeModal}>
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
}
