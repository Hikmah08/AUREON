import crypto from "node:crypto";
import { z } from "zod";
import { getConfig } from "../config/env.js";
import type { AiVerificationReport } from "./agreementTypes.js";
import {
  buildStrategySystemPrompt,
  buildStrategyUserPrompt,
  runDeterministicChecks,
  type VerificationStrategyInput,
} from "./verificationStrategies.js";

const aiVerdictPayloadSchema = z.object({
  verdict: z.enum(["APPROVED", "REJECTED", "INCONCLUSIVE"]),
  confidence: z.number().min(0).max(1),
  criteriaResults: z
    .array(
      z.object({
        criterionKey: z.string().min(1),
        title: z.string().min(1),
        status: z.enum(["MET", "NOT_MET", "INCONCLUSIVE"]),
        evidence: z.string(),
        notes: z.string(),
      }),
    )
    .min(1),
  supportingEvidence: z.array(z.string()),
  identifiedShortcomings: z.array(z.string()),
  explanation: z.string().min(5),
});

export type AiVerdictPayload = z.infer<typeof aiVerdictPayloadSchema>;

const OPENAI_VERDICT_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "verdict",
    "confidence",
    "criteriaResults",
    "supportingEvidence",
    "identifiedShortcomings",
    "explanation",
  ],
  properties: {
    verdict: { type: "string", enum: ["APPROVED", "REJECTED", "INCONCLUSIVE"] },
    confidence: { type: "number" },
    criteriaResults: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["criterionKey", "title", "status", "evidence", "notes"],
        properties: {
          criterionKey: { type: "string" },
          title: { type: "string" },
          status: { type: "string", enum: ["MET", "NOT_MET", "INCONCLUSIVE"] },
          evidence: { type: "string" },
          notes: { type: "string" },
        },
      },
    },
    supportingEvidence: { type: "array", items: { type: "string" } },
    identifiedShortcomings: { type: "array", items: { type: "string" } },
    explanation: { type: "string" },
  },
} as const;

export interface AiProviderAdapter {
  readonly providerName: string;
  readonly modelName: string;
  evaluate(systemPrompt: string, userPrompt: string): Promise<unknown>;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithTimeoutAndRetry(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  maxRetries: number,
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      if (response.status === 429 || response.status >= 500) {
        if (attempt < maxRetries) {
          await sleep(500 * Math.pow(2, attempt));
          continue;
        }
      }
      return response;
    } catch (error) {
      lastError = error;
      if (attempt < maxRetries) {
        await sleep(500 * Math.pow(2, attempt));
        continue;
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error("AI verification provider request failed.");
}

function extractJsonObject(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) {
      return JSON.parse(fenced[1].trim());
    }
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1));
    }
    throw new Error("AI provider did not return valid JSON verdict.");
  }
}

export function createConfiguredAiAdapter(): AiProviderAdapter | null {
  const config = getConfig();
  const provider = config.AI_VERIFICATION_PROVIDER;
  if (provider === "none") return null;

  const timeoutMs = config.AI_VERIFICATION_TIMEOUT_MS;
  const maxRetries = config.AI_VERIFICATION_MAX_RETRIES;

  if (provider === "openai") {
    const modelName = config.AI_VERIFICATION_MODEL || "gpt-6-luna";
    const baseUrl = config.AI_VERIFICATION_BASE_URL || "https://api.openai.com/v1";
    return {
      providerName: "openai",
      modelName,
      async evaluate(systemPrompt, userPrompt) {
        const res = await fetchWithTimeoutAndRetry(
          `${baseUrl.replace(/\/$/, "")}/chat/completions`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${config.AI_VERIFICATION_API_KEY}`,
            },
            body: JSON.stringify({
              model: modelName,
              // Omit temperature: reasoning models may reject non-default sampling values.
              response_format: {
                type: "json_schema",
                json_schema: {
                  name: "aureon_verification_verdict",
                  strict: true,
                  schema: OPENAI_VERDICT_JSON_SCHEMA,
                },
              },
              messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: userPrompt },
              ],
            }),
          },
          timeoutMs,
          maxRetries,
        );
        if (!res.ok) {
          throw new Error(`OpenAI provider error (HTTP ${res.status}).`);
        }
        const body = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = body.choices?.[0]?.message?.content;
        if (!content) throw new Error("OpenAI returned empty content.");
        return extractJsonObject(content);
      },
    };
  }

  if (provider === "anthropic") {
    const modelName = config.AI_VERIFICATION_MODEL || "claude-3-5-sonnet-latest";
    const baseUrl = config.AI_VERIFICATION_BASE_URL || "https://api.anthropic.com";
    return {
      providerName: "anthropic",
      modelName,
      async evaluate(systemPrompt, userPrompt) {
        const res = await fetchWithTimeoutAndRetry(
          `${baseUrl.replace(/\/$/, "")}/v1/messages`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-api-key": config.AI_VERIFICATION_API_KEY!,
              "anthropic-version": "2023-06-01",
            },
            body: JSON.stringify({
              model: modelName,
              max_tokens: 2048,
              temperature: 0,
              system: systemPrompt,
              messages: [{ role: "user", content: userPrompt }],
            }),
          },
          timeoutMs,
          maxRetries,
        );
        if (!res.ok) {
          throw new Error(`Anthropic provider error (HTTP ${res.status}).`);
        }
        const body = (await res.json()) as {
          content?: Array<{ type: string; text?: string }>;
        };
        const content = body.content?.find((c) => c.type === "text")?.text;
        if (!content) throw new Error("Anthropic returned empty content.");
        return extractJsonObject(content);
      },
    };
  }

  if (provider === "gemini") {
    const modelName = config.AI_VERIFICATION_MODEL || "gemini-2.0-flash";
    const baseUrl =
      config.AI_VERIFICATION_BASE_URL ||
      "https://generativelanguage.googleapis.com/v1beta";
    return {
      providerName: "gemini",
      modelName,
      async evaluate(systemPrompt, userPrompt) {
        const url = `${baseUrl.replace(/\/$/, "")}/models/${encodeURIComponent(modelName)}:generateContent`;
        const res = await fetchWithTimeoutAndRetry(
          url,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": config.AI_VERIFICATION_API_KEY!,
            },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents: [{ parts: [{ text: userPrompt }] }],
              generationConfig: {
                temperature: 0,
                responseMimeType: "application/json",
              },
            }),
          },
          timeoutMs,
          maxRetries,
        );
        if (!res.ok) {
          throw new Error(`Gemini provider error (HTTP ${res.status}).`);
        }
        const body = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const content = body.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!content) throw new Error("Gemini returned empty content.");
        return extractJsonObject(content);
      },
    };
  }

  // Custom HTTP JSON endpoint
  const modelName = config.AI_VERIFICATION_MODEL || "custom-model";
  return {
    providerName: "custom",
    modelName,
    async evaluate(systemPrompt, userPrompt) {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (config.AI_VERIFICATION_API_KEY) {
        headers.Authorization = `Bearer ${config.AI_VERIFICATION_API_KEY}`;
      }
      const res = await fetchWithTimeoutAndRetry(
        config.AI_VERIFICATION_BASE_URL!,
        {
          method: "POST",
          headers,
          body: JSON.stringify({ model: modelName, systemPrompt, userPrompt }),
        },
        timeoutMs,
        maxRetries,
      );
      if (!res.ok) {
        throw new Error(`Custom AI provider error (HTTP ${res.status}).`);
      }
      return res.json();
    },
  };
}

export function validateAiVerdictPayload(raw: unknown): AiVerdictPayload {
  const parsed = aiVerdictPayloadSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Malformed AI verification verdict rejected: ${issues}`);
  }
  return parsed.data;
}

/**
 * Evaluates a submission independently using deterministic checks and the configured AI adapter.
 * When no AI provider is configured, this returns an honest `INCONCLUSIVE` report rather than
 * fabricating an AI approval or rejection.
 */
export async function runAiEvaluation(params: {
  jobId: string;
  agreementId: string | null;
  childOnchainId: number;
  input: VerificationStrategyInput;
  adapter?: AiProviderAdapter | null | undefined;
}): Promise<AiVerificationReport> {
  const checks = runDeterministicChecks(params.input);
  const adapter =
    params.adapter !== undefined ? params.adapter : createConfiguredAiAdapter();

  if (!adapter) {
    const criteriaResults =
      params.input.acceptanceCriteria.length > 0
        ? params.input.acceptanceCriteria.map((criterion) => ({
            criterionKey: criterion.criterionKey,
            title: criterion.title,
            status: "INCONCLUSIVE" as const,
            evidence: checks.hasEvidenceFiles
              ? `${checks.deliverableCount} off-chain artifact(s) present (${checks.totalBytes} bytes).`
              : "No off-chain deliverable payload available.",
            notes:
              "No external AI verification provider is configured (AI_VERIFICATION_PROVIDER=none). Automated semantic assessment cannot be performed; human review required.",
          }))
        : [
            {
              criterionKey: "overall_deliverable",
              title: "Overall deliverable completeness",
              status: "INCONCLUSIVE" as const,
              evidence: checks.hasEvidenceFiles
                ? `${checks.deliverableCount} file(s) attached (${checks.totalBytes} bytes).`
                : "On-chain hash only.",
              notes: "Configure AI_VERIFICATION_PROVIDER to enable automated semantic verification.",
            },
          ];

    return {
      id: crypto.randomUUID(),
      jobId: params.jobId,
      agreementId: params.agreementId,
      childOnchainId: params.childOnchainId,
      submissionVersion: params.input.submissionVersion,
      category: params.input.category,
      verdict: "INCONCLUSIVE",
      confidence: 0,
      criteriaResults,
      supportingEvidence: checks.hasEvidenceFiles
        ? params.input.evidences.map((e) => `${e.originalFilename} (sha256:${e.sha256Hash.slice(0, 12)}…)`)
        : [`onchain_evidence_hash:${params.input.evidenceHash.slice(0, 16)}…`],
      identifiedShortcomings: [
        ...checks.missingEvidenceNotes,
        "External AI provider is not configured; cannot issue automated APPROVED/REJECTED verdict.",
      ],
      explanation:
        "Deterministic structural checks completed, but AI_VERIFICATION_PROVIDER is set to 'none'. Returning INCONCLUSIVE rather than fabricating an AI verdict. Human review is required.",
      providerName: "deterministic-preflight",
      modelName: "none",
      evaluatedEvidenceHash: params.input.evidenceHash,
      createdAt: new Date().toISOString(),
    };
  }

  const systemPrompt = buildStrategySystemPrompt(params.input.category);
  const userPrompt = buildStrategyUserPrompt(params.input, checks);

  const rawOutput = await adapter.evaluate(systemPrompt, userPrompt);
  const validated = validateAiVerdictPayload(rawOutput);

  return {
    id: crypto.randomUUID(),
    jobId: params.jobId,
    agreementId: params.agreementId,
    childOnchainId: params.childOnchainId,
    submissionVersion: params.input.submissionVersion,
    category: params.input.category,
    verdict: validated.verdict,
    confidence: validated.confidence,
    criteriaResults: validated.criteriaResults,
    supportingEvidence: validated.supportingEvidence,
    identifiedShortcomings: [
      ...checks.missingEvidenceNotes,
      ...validated.identifiedShortcomings,
    ],
    explanation: validated.explanation,
    providerName: adapter.providerName,
    modelName: adapter.modelName,
    evaluatedEvidenceHash: params.input.evidenceHash,
    createdAt: new Date().toISOString(),
  };
}
