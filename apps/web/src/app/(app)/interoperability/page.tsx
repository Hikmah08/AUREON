"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bot,
  Braces,
  Cpu,
  Network,
  Play,
  RefreshCw,
  ServerCog,
  Terminal,
} from "lucide-react";
import {
  api,
  assetCodeForToken,
  formatAssetAmount,
  shortAddress,
} from "@/lib/api";
import type { McpTool } from "@/lib/types";
import { useWallet } from "@/components/WalletProvider";
import {
  Button,
  CodeBlock,
  EmptyState,
  ErrorBanner,
  LoadingSkeleton,
  Notice,
  PageHeader,
  StatusBadge,
} from "@/components/ui";

interface A2ATask {
  id: string;
  parentId: string;
  status: { state: string; onchainStatus: string };
  provider: string;
  budgetUsdc: string;
  assetCode?: string;
  assetTokenAddress?: string;
  evidenceHash: string | null;
}

const TOOL_ARG_DEFAULTS: Record<string, Record<string, unknown>> = {
  get_order: { parent_id: 2 },
  check_budget: { parent_id: 2 },
  get_child_order: { child_id: 3 },
  prepare_create_parent: {
    owner: "G...",
    approver: "G...",
    total_budget_usdc: "200000000",
    asset_code: "USDC",
  },
};

export default function InteroperabilityPage() {
  const { authToken } = useWallet();
  const [tools, setTools] = useState<McpTool[]>([]);
  const [policy, setPolicy] = useState("");
  const [version, setVersion] = useState("");
  const [a2aCard, setA2aCard] = useState<Record<string, unknown> | null>(null);
  const [tasks, setTasks] = useState<A2ATask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedTool, setSelectedTool] = useState("");
  const [argsJson, setArgsJson] = useState("{}");
  const [running, setRunning] = useState(false);
  const [toolOutput, setToolOutput] = useState<string | null>(null);
  const [toolError, setToolError] = useState<string | null>(null);
  const [lastRequest, setLastRequest] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const [mcp, a2a] = await Promise.all([api.getMcpTools(), api.getA2ATasks()]);
      setTools(Array.isArray(mcp.tools) ? mcp.tools : []);
      setPolicy(mcp.authorizationPolicy || "");
      setVersion(mcp.version || "");
      setA2aCard(a2a.agentCard ?? null);
      setTasks(Array.isArray(a2a.tasks) ? (a2a.tasks as A2ATask[]) : []);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load interoperability metadata.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([api.getMcpTools(), api.getA2ATasks()])
      .then(([mcp, a2a]) => {
        if (!active) return;
        const list = Array.isArray(mcp.tools) ? mcp.tools : [];
        setTools(list);
        setPolicy(mcp.authorizationPolicy || "");
        setVersion(mcp.version || "");
        setA2aCard(a2a.agentCard ?? null);
        setTasks(Array.isArray(a2a.tasks) ? (a2a.tasks as A2ATask[]) : []);
        setError(null);
        if (list.length > 0) {
          const preferred = list.find((t) => t.name === "check_budget") ?? list[0]!;
          setSelectedTool(preferred.name);
          setArgsJson(JSON.stringify(TOOL_ARG_DEFAULTS[preferred.name] ?? {}, null, 2));
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load interoperability metadata.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authToken]);

  const activeTool = useMemo(
    () => tools.find((t) => t.name === selectedTool) ?? null,
    [tools, selectedTool],
  );

  function selectTool(name: string) {
    setSelectedTool(name);
    setArgsJson(JSON.stringify(TOOL_ARG_DEFAULTS[name] ?? {}, null, 2));
    setToolOutput(null);
    setToolError(null);
    setLastRequest(null);
  }

  async function runTool(call?: { name: string; args: Record<string, unknown> }) {
    const name = call?.name ?? selectedTool;
    if (!name) return;
    setToolError(null);
    setToolOutput(null);

    let args: Record<string, unknown> = call?.args ?? {};
    if (!call) {
      try {
        const parsed = JSON.parse(argsJson) as unknown;
        if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
          setToolError("Arguments must be a JSON object.");
          return;
        }
        args = parsed as Record<string, unknown>;
      } catch {
        setToolError("Arguments are not valid JSON.");
        return;
      }
    }

    setRunning(true);
    const request = {
      jsonrpc: "2.0",
      id: Date.now(),
      method: "tools/call",
      params: { name, arguments: args },
    };
    setLastRequest(JSON.stringify(request, null, 2));
    try {
      const result = await api.callMcpTool("tools/call", { name, arguments: args });
      setToolOutput(JSON.stringify(result, null, 2));
    } catch (err) {
      setToolError(err instanceof Error ? err.message : "Tool call failed.");
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="page-shell">
      <PageHeader
        eyebrow="External agent protocols"
        title="MCP & A2A Interoperability"
        subtitle="External autonomous agents can inspect obligations, verify budgets and prepare unsigned transactions through open protocols. AUREON never delegates signing authority to an agent."
        actions={
          <button type="button" onClick={() => void reload()} className="btn btn-secondary btn-sm">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        }
      />

      <Notice tone="info" title={`Security boundary${version ? ` · MCP ${version}` : ""}`}>
        {policy ||
          "Write tools return unsigned XDR only and never autonomously sign transactions."}
      </Notice>

      {error && <ErrorBanner message={error} onRetry={reload} />}

      {loading ? (
        <LoadingSkeleton rows={4} height={96} />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="inset flex items-center gap-3 px-4 py-3.5 text-xs">
              <Cpu className="h-4 w-4 text-info" />
              <div>
                <p className="text-ink-3">MCP tools</p>
                <p className="text-base font-semibold text-ink">{tools.length}</p>
              </div>
            </div>
            <div className="inset flex items-center gap-3 px-4 py-3.5 text-xs">
              <Network className="h-4 w-4 text-info" />
              <div>
                <p className="text-ink-3">A2A tasks discovered</p>
                <p className="text-base font-semibold text-ink">{tasks.length}</p>
              </div>
            </div>
            <div className="inset flex items-center gap-3 px-4 py-3.5 text-xs">
              <ServerCog className="h-4 w-4 text-info" />
              <div>
                <p className="text-ink-3">Agent card</p>
                <p className="text-base font-semibold text-ink">
                  {a2aCard ? "Published" : "Unavailable"}
                </p>
              </div>
            </div>
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            {/* MCP tools */}
            <section className="panel p-6">
              <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-ink">
                <Cpu className="h-4 w-4 text-ink" />
                MCP Tools ({tools.length})
              </h2>
              <p className="mt-1.5 text-xs text-ink-3">
                JSON-RPC 2.0 endpoint at <code className="font-mono text-ink-2">POST /api/mcp</code>
              </p>
              <div className="mt-4 space-y-2">
                {tools.length === 0 ? (
                  <EmptyState
                    title="No MCP tools listed"
                    description="The interoperability endpoint returned no tools."
                  />
                ) : (
                  tools.map((tool) => (
                    <button
                      key={tool.name}
                      type="button"
                      onClick={() => selectTool(tool.name)}
                      className={`w-full rounded-xl border p-4 text-left transition ${
                        selectedTool === tool.name
                          ? "border-info-line bg-info-soft"
                          : "border-line bg-inset hover:border-line-strong"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-info">
                          {tool.name}
                        </span>
                        <StatusBadge
                          status={tool.requiresWalletSignature ? "WALLET SIGN" : "READ-ONLY"}
                        />
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-ink-2">
                        {tool.description}
                      </p>
                    </button>
                  ))
                )}
              </div>
            </section>

            {/* Tool runner */}
            <section className="panel flex flex-col p-6">
              <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-ink">
                <Terminal className="h-4 w-4 text-ink" />
                Interactive JSON-RPC console
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-3">
                Calls are executed against the local API. Write tools only return unsigned XDR —
                nothing can be signed or submitted from this console.
              </p>

              {activeTool ? (
                <>
                  <div className="mt-4 space-y-3">
                    <div>
                      <label className="label" htmlFor="mcp-tool-select">
                        Tool
                      </label>
                      <select
                        id="mcp-tool-select"
                        value={selectedTool}
                        onChange={(e) => selectTool(e.target.value)}
                        className="select"
                      >
                        {tools.map((t) => (
                          <option key={t.name} value={t.name}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="label" htmlFor="mcp-args">
                        Arguments (JSON object)
                      </label>
                      <textarea
                        id="mcp-args"
                        rows={5}
                        value={argsJson}
                        onChange={(e) => setArgsJson(e.target.value)}
                        spellCheck={false}
                        className="textarea input-mono"
                      />
                    </div>
                    {activeTool.inputSchema &&
                      Object.keys(activeTool.inputSchema).length > 0 && (
                        <details className="inset p-3 text-xs text-ink-2">
                          <summary className="cursor-pointer text-ink-2">
                            Input schema
                          </summary>
                          <pre className="mt-2 overflow-auto font-mono text-xs">
                            {JSON.stringify(activeTool.inputSchema, null, 2)}
                          </pre>
                        </details>
                      )}
                    <Button
                      variant="primary"
                      loading={running}
                      onClick={() => void runTool()}
                      icon={<Play className="h-3.5 w-3.5" />}
                    >
                      {running ? "Running…" : `Call ${activeTool.name}`}
                    </Button>
                  </div>

                  {toolError && (
                    <div role="alert" className="mt-4 rounded-lg bg-bad-soft p-3 text-xs text-bad">
                      {toolError}
                    </div>
                  )}

                  {lastRequest && (
                    <div className="mt-4">
                      <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-ink-3">
                        <Braces className="h-3 w-3" /> Request
                      </p>
                      <CodeBlock>{lastRequest}</CodeBlock>
                    </div>
                  )}

                  {toolOutput && (
                    <div className="mt-4">
                      <p className="mb-2 text-xs font-semibold text-ok">
                        Live response
                      </p>
                      <CodeBlock tone="positive">{toolOutput}</CodeBlock>
                    </div>
                  )}
                </>
              ) : (
                <p className="mt-4 text-xs text-ink-3">Select a tool to begin.</p>
              )}
            </section>
          </div>

          {/* A2A */}
          <div className="grid gap-6 xl:grid-cols-2">
            <section className="panel p-6">
              <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-ink">
                <Bot className="h-4 w-4 text-ink" />
                A2A Agent Card
              </h2>
              <p className="mt-1.5 text-xs text-ink-3">
                Published at{" "}
                <code className="font-mono text-ink-2">/.well-known/agent.json</code>
              </p>
              {a2aCard ? (
                <div className="mt-4">
                  <CodeBlock>{JSON.stringify(a2aCard, null, 2)}</CodeBlock>
                </div>
              ) : (
                <p className="mt-4 text-xs text-ink-3">Agent card unavailable.</p>
              )}
            </section>

            <section className="panel p-6">
              <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-ink">
                <Network className="h-4 w-4 text-ink" />
                Discovered tasks ({tasks.length})
              </h2>
              <p className="mt-1.5 text-xs text-ink-3">
                Delegated child orders exposed in A2A task format.
              </p>
              {tasks.length === 0 ? (
                <div className="mt-4">
                  <EmptyState
                    title="No tasks discovered"
                    description="Create child orders to publish discoverable A2A tasks."
                  />
                </div>
              ) : (
                <div className="mt-4 space-y-2">
                  {tasks.map((task) => (
                    <div key={task.id} className="inset p-3.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-ink">{task.id}</span>
                        <StatusBadge status={task.status.onchainStatus} />
                      </div>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-2">
                        <span className="font-mono">{task.parentId}</span>
                        <span className="font-mono text-ok">
                          {formatAssetAmount(
                            task.budgetUsdc,
                            task.assetCode === "XLM" || task.assetCode === "USDC"
                              ? task.assetCode
                              : assetCodeForToken(task.assetTokenAddress),
                          )}
                        </span>
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-2 text-xs text-ink-3">
                        <span>
                          Provider{" "}
                          <span className="font-mono text-ink-2">
                            {shortAddress(task.provider)}
                          </span>
                        </span>
                        {task.evidenceHash && (
                          <span className="font-mono">
                            {task.evidenceHash.slice(0, 12)}…
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <section className="panel p-6">
            <h2 className="text-sm font-semibold tracking-tight text-ink">
              How agents interact with AUREON
            </h2>
            <div className="mt-4 grid gap-4 md:grid-cols-3">
              {[
                {
                  title: "1 · Discover",
                  body: "Fetch /.well-known/agent.json or GET /api/a2a/tasks to find delegated obligations, statuses and budgets.",
                },
                {
                  title: "2 · Inspect & prepare",
                  body: "Call read-only MCP tools such as get_order and check_budget against Soroban state. Write tools return unsigned XDR only.",
                },
                {
                  title: "3 · Human signs",
                  body: "The unsigned XDR is signed in the responsible owner, approver or provider wallet and submitted through /api/transactions/submit.",
                },
              ].map((step) => (
                <div key={step.title} className="inset p-4">
                  <p className="text-[13px] font-semibold text-ink">{step.title}</p>
                  <p className="mt-1.5 text-xs leading-relaxed text-ink-2">{step.body}</p>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
