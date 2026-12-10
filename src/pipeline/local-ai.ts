import type { AuditCheckResult, GeneratedEmail, LeadRecord, ProfileConfig } from "../types.js";
import { generateEmailForLead, validateEmail } from "./email-generator.js";

export interface OllamaConfig {
  baseUrl: string;
  model: string;
  enabled: boolean;
}

export function getOllamaConfig(): OllamaConfig {
  return {
    baseUrl: (process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434").replace(/\/+$/, ""),
    model: process.env.OLLAMA_MODEL || "qwen2.5:1.5b",
    enabled: process.env.DISABLE_LOCAL_AI !== "true",
  };
}

export async function checkOllamaHealth(): Promise<{ available: boolean; models: string[]; activeModel: string }> {
  const cfg = getOllamaConfig();
  try {
    const res = await fetch(`${cfg.baseUrl}/api/tags`, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) return { available: false, models: [], activeModel: cfg.model };
    const json = (await res.json()) as { models?: Array<{ name: string }> };
    const models = (json.models ?? []).map((m) => m.name);
    return { available: true, models, activeModel: cfg.model };
  } catch {
    return { available: false, models: [], activeModel: cfg.model };
  }
}

async function callOllamaGenerate(prompt: string, modelOverride?: string): Promise<string | null> {
  const cfg = getOllamaConfig();
  if (!cfg.enabled) return null;
  const model = modelOverride || cfg.model;

  try {
    const res = await fetch(`${cfg.baseUrl}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        prompt,
        stream: false,
        options: {
          temperature: 0.45,
          num_predict: 260,
        },
      }),
      signal: AbortSignal.timeout(45000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { response?: string };
    return json.response?.trim() ?? null;
  } catch {
    return null;
  }
}

/**
 * Uses local Ollama (e.g. qwen2.5:1.5b or qwen2.5:7b) to craft a crisp,
 * human-sounding cold email grounded strictly in verified business facts.
 * Automatically validates against all anti-spam & length rules and falls back
 * to the deterministic generator if validation fails or Ollama is offline.
 */
export async function generateAiPersonalizedEmail(
  lead: LeadRecord,
  profile: ProfileConfig,
  step: GeneratedEmail["step"] = "initial",
  modelOverride?: string
): Promise<{ email: GeneratedEmail; usedAi: boolean; model?: string }> {
  const fallback = generateEmailForLead(lead, profile, step);
  if (step !== "initial") {
    return { email: fallback, usedAi: false };
  }

  const audit: Partial<AuditCheckResult> = lead.audit_json ? JSON.parse(lead.audit_json) : {};
  const proofLink = lead.proof_link || fallback.proofLink;
  const quotes: string[] = JSON.parse(lead.review_quotes_json || "[]");

  const facts = [
    `Business: ${lead.business_name}`,
    `Niche: ${lead.niche} in ${lead.city}, ${lead.country}`,
    `Rating: ${lead.rating ? `${lead.rating}/5 (${lead.review_count ?? 0} reviews)` : "Listed on Google Maps"}`,
    `Situation: ${lead.group_type}`,
    lead.visible_problem ? `Verified website issue: ${lead.visible_problem}` : "",
    audit.mobilePageSpeed !== null && audit.mobilePageSpeed !== undefined
      ? `Mobile performance score: ${audit.mobilePageSpeed}/100`
      : "",
    lead.competitor_name ? `Local competitor benchmark: ${lead.competitor_name}` : "",
    quotes[0] ? `Real customer review quote: "${quotes[0]}"` : "",
    `Proof link (MUST include verbatim): ${proofLink}`,
    `Sender: ${profile.senderName}, ${profile.businessName}`,
    `Opt-out line (MUST include verbatim at end): ${profile.optOutLine}`,
  ]
    .filter(Boolean)
    .join("\n");

  const prompt = `You are a concise, respectful web designer writing a cold email to a local small business owner.
STRICT RULES:
- Return ONLY JSON with keys "subject" and "body". No markdown fences, no commentary.
- "subject": 4 to 7 words, about their business (never start with "Re:").
- "body": UNDER 105 words total. Plain text only.
- First sentence: ONE true, specific observation from the facts below (no invented facts, no fake compliments).
- Second sentence: plainly state you made a free ${lead.group_type === "no_site" ? "concept website preview" : lead.group_type === "weak_site" ? "60-second website audit" : "local website comparison"} for them and include this exact URL: ${proofLink}
- Ask: "Worth a 10-minute call this week?" (do NOT mention pricing).
- NEVER use phrases like "just checking in", "hope this finds you well", "touching base", or "quick question".
- Sign off with ${profile.senderName} / ${profile.businessName}, followed by the exact opt-out line: ${profile.optOutLine}

VERIFIED FACTS:
${facts}`;

  const raw = await callOllamaGenerate(prompt, modelOverride);
  if (!raw) return { email: fallback, usedAi: false };

  try {
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return { email: fallback, usedAi: false };
    const parsed = JSON.parse(jsonMatch[0]) as { subject?: string; body?: string };
    if (!parsed.subject || !parsed.body) return { email: fallback, usedAi: false };

    const words = parsed.body.trim().split(/\s+/).filter(Boolean).length;
    const candidate: GeneratedEmail = {
      leadId: lead.id,
      to: lead.email,
      subject: parsed.subject.trim(),
      body: parsed.body.trim(),
      wordCount: words,
      step,
      proofLink,
      validationErrors: [],
    };
    candidate.validationErrors = validateEmail(candidate);

    if (candidate.validationErrors.length === 0) {
      return { email: candidate, usedAi: true, model: modelOverride || getOllamaConfig().model };
    }
  } catch {
    // Fall back cleanly if JSON parsing fails
  }

  return { email: fallback, usedAi: false };
}

/**
 * Generates a short 3-bullet Call Prep Sheet for when Lallo phones the business.
 */
export async function generateCallPrepScript(
  lead: LeadRecord,
  modelOverride?: string
): Promise<string> {
  const defaultPrep = [
    `• Opener: "Hi, I'm Lallo — I noticed ${lead.business_name} has ${lead.rating ? `${lead.rating} stars` : "great local reviews"} in ${lead.city} and sent over a quick ${lead.group_type === "no_site" ? "concept website preview" : "website audit"}."`,
    `• Hook: ${lead.visible_problem || (lead.group_type === "no_site" ? "No website linked on Google Maps — phone searchers call competitors with a tap-to-call site." : "Small mobile & CTA upgrades can capture more local enquiries without extra ad spend.")}`,
    `• Close: "Did you get a chance to glance at the link? Happy to walk through it in 5 minutes Thursday or Friday."`,
  ].join("\n");

  const prompt = `Write a 3-bullet cold-call prep sheet (under 80 words total) for a web designer calling "${lead.business_name}" (${lead.niche} in ${lead.city}).
Facts: Rating ${lead.rating ?? "N/A"} (${lead.review_count ?? 0} reviews), Group: ${lead.group_type}, Issue: ${lead.visible_problem || "No dedicated website"}.
Format strictly as 3 short bullets: Opener, Hook, Close. Plain text, natural spoken tone, no hype.`;

  const ai = await callOllamaGenerate(prompt, modelOverride);
  return ai && ai.length > 40 && ai.length < 700 ? ai : defaultPrep;
}
