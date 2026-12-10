import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { TEMPLATES_DIR } from "../config.js";
import type { LeadRecord } from "../types.js";

export const TemplateMetadataSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.string().min(1),
  niche: z.array(z.string()),
  style: z.array(z.string()),
  path: z.string().min(1),
  pages: z.array(z.string()),
  sections: z.array(z.string()),
  features: z.array(z.string()),
  conversion: z.string(),
  framework: z.string(),
  screenshots: z.object({
    desktop: z.string(),
    mobile: z.string(),
  }),
  license: z.string(),
  sourceRepo: z.string(),
  requiredFields: z.array(z.string()),
  demoTokens: z
    .object({
      brands: z.array(z.string()).default([]),
      phones: z.array(z.string()).default([]),
      emails: z.array(z.string()).default([]),
    })
    .optional(),
});

export type TemplateMetadata = z.infer<typeof TemplateMetadataSchema>;

const RegistrySchema = z.object({
  version: z.number(),
  count: z.number(),
  templates: z.array(TemplateMetadataSchema),
});

export const REGISTRY_PATH = path.join(TEMPLATES_DIR, "preview", "registry", "templates.json");

const CATEGORY_PATTERNS: Array<{ category: string; regex: RegExp }> = [
  { category: "plumbing", regex: /(plumb|plomb|hvac|heating|boiler|drain|electric|handyman|air cond|ac repair)/i },
  { category: "dental", regex: /(dent|orthodont|clinic|medical|doctor|physio|therapy|chiro|optici|vet)/i },
  { category: "construction", regex: /(roof|construct|builder|contractor|remodel|renovat|architect|mason|landscap|paving)/i },
  { category: "restaurant", regex: /(restaurant|bistro|cafe|coffee|bakery|pizz|diner|grill|steak|sushi|taco|cater)/i },
  { category: "beauty", regex: /(salon|barber|hair|coiff|spa|beauty|nail|brow|lash|skincare|massage|esthetic)/i },
  { category: "real-estate", regex: /(real estate|realtor|realty|estate agent|property|lettings|broker|mortgage)/i },
  { category: "automotive", regex: /(auto|mechanic|garage|car repair|mot\b|tyre|tire|brake|detailing|body shop)/i },
  { category: "fitness", regex: /(gym|fitness|pilates|yoga|crossfit|boxing|martial|personal train|athletic)/i },
  { category: "legal-accounting", regex: /(law|lawyer|attorney|solicitor|legal|notary|account|cpa|tax|bookkeep|audit)/i },
];

export function loadTemplateRegistry(registryPath = REGISTRY_PATH): TemplateMetadata[] {
  if (!fs.existsSync(registryPath)) {
    throw new Error(`Template registry not found at ${registryPath}`);
  }
  const raw = JSON.parse(fs.readFileSync(registryPath, "utf-8"));
  return RegistrySchema.parse(raw).templates;
}

export function getTemplateById(id: string, registryPath = REGISTRY_PATH): TemplateMetadata | undefined {
  return loadTemplateRegistry(registryPath).find((t) => t.id === id);
}

export function inferCategoryFromNiche(niche: string, businessName = ""): string {
  const combined = `${niche} ${businessName}`.toLowerCase();
  for (const entry of CATEGORY_PATTERNS) {
    if (entry.regex.test(combined)) {
      return entry.category;
    }
  }
  return "services";
}

export interface RankedTemplate {
  template: TemplateMetadata;
  score: number;
  reasons: string[];
}

/**
 * Deterministic metadata-based template ranker.
 * Extensible: future visual/AI ranking can re-score the top-K candidates returned here.
 */
export function rankTemplatesForLead(
  lead: Pick<LeadRecord, "niche" | "business_name" | "phone" | "services_json" | "review_quotes_json">,
  registry = loadTemplateRegistry()
): RankedTemplate[] {
  const nicheLower = lead.niche.toLowerCase().trim();
  const bizLower = lead.business_name.toLowerCase();
  const inferredCat = inferCategoryFromNiche(lead.niche, lead.business_name);
  const services: string[] = (() => {
    try {
      return JSON.parse(lead.services_json || "[]");
    } catch {
      return [];
    }
  })();

  const ranked: RankedTemplate[] = registry.map((tpl) => {
    let score = 0;
    const reasons: string[] = [];

    // 1. Direct niche keyword match
    const exactNicheMatch = tpl.niche.some((k) => nicheLower === k.toLowerCase());
    const partialNicheMatch = tpl.niche.some(
      (k) => nicheLower.includes(k.toLowerCase()) || k.toLowerCase().includes(nicheLower) || bizLower.includes(k.toLowerCase())
    );
    if (exactNicheMatch) {
      score += 50;
      reasons.push(`exact niche match (${tpl.id})`);
    } else if (partialNicheMatch) {
      score += 36;
      reasons.push(`keyword match`);
    }

    // 2. Category match
    if (tpl.category === inferredCat) {
      score += 30;
      reasons.push(`category:${inferredCat}`);
    }

    // 3. Lead-specific conversion & feature fit
    if (lead.phone && tpl.features.some((f) => /call|quote|booking|appointment/i.test(f))) {
      score += 8;
      reasons.push("phone/booking conversion fit");
    }
    if (services.length > 0 && tpl.sections.some((s) => /services|treatments|menu|classes|practice/i.test(s))) {
      score += 5;
      reasons.push("services showcase fit");
    }
    if (tpl.pages.length > 1) {
      score += 6;
      reasons.push(`multi-page (${tpl.pages.length} pages)`);
    }

    // 4. Fallback priority for general professional services
    if (tpl.id === "services-001") {
      score += 2;
    }

    return { template: tpl, score, reasons };
  });

  ranked.sort((a, b) => b.score - a.score || b.template.pages.length - a.template.pages.length);
  return ranked;
}

export function selectTemplateForLead(
  lead: Pick<LeadRecord, "niche" | "business_name" | "phone" | "services_json" | "review_quotes_json">,
  preferredTemplateId?: string
): RankedTemplate {
  const registry = loadTemplateRegistry();
  if (preferredTemplateId) {
    const exact = registry.find((t) => t.id === preferredTemplateId);
    if (exact) {
      return { template: exact, score: 100, reasons: ["explicitly selected"] };
    }
  }
  const ranked = rankTemplatesForLead(lead, registry);
  const top = ranked[0];
  if (!top || top.score < 20) {
    const fallback = registry.find((t) => t.id === "services-001") ?? registry[0]!;
    return { template: fallback, score: top?.score ?? 0, reasons: ["general fallback template"] };
  }
  return top;
}
