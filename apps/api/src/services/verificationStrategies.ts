import type {
  AcceptanceCriterion,
  VerificationCategory,
} from "./agreementTypes.js";

export interface EvidenceSummary {
  id: string;
  originalFilename: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Hash: string;
  textExcerpt?: string | undefined;
}

export interface VerificationStrategyInput {
  category: VerificationCategory;
  title: string;
  description: string;
  deliverables: string[];
  acceptanceCriteria: AcceptanceCriterion[];
  submissionDeadline: string;
  submittedAt: string;
  submissionVersion: number;
  evidenceHash: string;
  evidences: EvidenceSummary[];
  /**
   * SECURITY INVARIANT:
   * Founder verdict is intentionally excluded from VerificationStrategyInput so the AI
   * Verification Engine can never be biased by the project owner's decision.
   */
}

export interface DeterministicChecks {
  deliverableCount: number;
  hasEvidenceFiles: boolean;
  submittedBeforeDeadline: boolean;
  totalBytes: number;
  wordCount: number;
  detectedSections: string[];
  missingEvidenceNotes: string[];
  requiresHumanReview: string[];
}

export function runDeterministicChecks(
  input: VerificationStrategyInput,
): DeterministicChecks {
  const missingEvidenceNotes: string[] = [];
  const requiresHumanReview: string[] = [];

  const totalBytes = input.evidences.reduce((sum, e) => sum + e.fileSizeBytes, 0);
  const combinedText = input.evidences
    .map((e) => e.textExcerpt ?? "")
    .join("\n")
    .trim();

  const words = combinedText.length > 0 ? combinedText.split(/\s+/).filter(Boolean) : [];
  const detectedSections = combinedText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^#{1,4}\s+/.test(line) || /^[A-Z][A-Za-z0-9\s-]{2,40}:$/.test(line))
    .slice(0, 20);

  if (input.evidences.length === 0) {
    missingEvidenceNotes.push(
      "No off-chain deliverable files were attached; only an on-chain hash reference is available.",
    );
  }

  const submittedBeforeDeadline =
    new Date(input.submittedAt).getTime() <=
    new Date(input.submissionDeadline).getTime();

  if (!submittedBeforeDeadline) {
    missingEvidenceNotes.push(
      `Submission timestamp (${input.submittedAt}) is after agreed deadline (${input.submissionDeadline}).`,
    );
  }

  if (input.category === "design") {
    requiresHumanReview.push(
      "Subjective visual aesthetics and brand alignment require human design review.",
    );
  }
  if (input.category === "research_analysis") {
    requiresHumanReview.push(
      "Factual claims must not be assumed true solely from AI agreement; inspect primary sources.",
    );
  }
  if (input.category === "software_development") {
    requiresHumanReview.push(
      "Untrusted code execution is disabled in the API process; run automated tests only in an isolated CI sandbox.",
    );
  }

  return {
    deliverableCount: input.evidences.length,
    hasEvidenceFiles: input.evidences.length > 0,
    submittedBeforeDeadline,
    totalBytes,
    wordCount: words.length,
    detectedSections,
    missingEvidenceNotes,
    requiresHumanReview,
  };
}

export function buildStrategySystemPrompt(category: VerificationCategory): string {
  const baseRules = [
    "You are AUREON's independent Verification Engine.",
    "Evaluate the submitted work STRICTLY against the original agreed acceptance criteria.",
    "Do NOT trust unverified claims from the provider.",
    "Never fabricate test results, file contents, or citations.",
    "If a criterion cannot be reliably verified from the provided evidence, mark it INCONCLUSIVE (never invent certainty).",
    "Respond ONLY with strict JSON matching the required schema: { verdict: 'APPROVED'|'REJECTED'|'INCONCLUSIVE', confidence: 0..1, criteriaResults: [{ criterionKey, title, status: 'MET'|'NOT_MET'|'INCONCLUSIVE', evidence, notes }], supportingEvidence: string[], identifiedShortcomings: string[], explanation: string }.",
  ];

  const categorySpecific: Record<VerificationCategory, string[]> = {
    software_development: [
      "Category: Software Development.",
      "Check: required files/artifacts, build/test evidence, API contract alignment, security hygiene, acceptance criteria coverage.",
      "If executable verification is absent, mark runtime correctness criteria as INCONCLUSIVE.",
    ],
    research_analysis: [
      "Category: Research & Analysis.",
      "Check: required sections, source citations and relevance, internal consistency, requested coverage, completeness.",
      "Flag any unverified factual claims explicitly for human inspection.",
    ],
    content_writing: [
      "Category: Content Writing.",
      "Check: required structure, word count, topic coverage, formatting rules, explicit prompt requirements, completeness.",
    ],
    design: [
      "Category: Design.",
      "Check: required deliverables, file availability, format/dimension specifications, explicit acceptance criteria.",
      "Mark purely subjective visual quality as INCONCLUSIVE and flag for human design review.",
    ],
    general: [
      "Category: General Assignment.",
      "Evaluate completeness, compliance with agreed acceptance criteria, deliverable availability, and evidence relevance.",
    ],
  };

  return [...baseRules, ...categorySpecific[category]].join("\n");
}

export function buildStrategyUserPrompt(
  input: VerificationStrategyInput,
  checks: DeterministicChecks,
): string {
  return JSON.stringify(
    {
      assignment: {
        title: input.title,
        description: input.description,
        category: input.category,
        deliverables: input.deliverables,
        acceptanceCriteria: input.acceptanceCriteria,
        submissionDeadline: input.submissionDeadline,
      },
      submission: {
        version: input.submissionVersion,
        submittedAt: input.submittedAt,
        evidenceHash: input.evidenceHash,
        evidences: input.evidences,
      },
      deterministicChecks: checks,
    },
    null,
    2,
  );
}
