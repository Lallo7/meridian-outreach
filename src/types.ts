import { z } from "zod";

export const LeadGroupSchema = z.enum(["no_site", "weak_site", "decent_site"]);
export type LeadGroup = z.infer<typeof LeadGroupSchema>;

export const LeadStatusSchema = z.enum([
  "discovered",
  "phone_only",
  "drafted",
  "sent",
  "opened_replied",
  "call_booked",
  "won",
  "lost",
  "opted_out",
]);
export type LeadStatus = z.infer<typeof LeadStatusSchema>;

export const RawLeadSchema = z.object({
  business_name: z.string().min(1),
  niche: z.string().min(1),
  city: z.string().min(1),
  country: z.string().min(1),
  address: z.string().optional().default(""),
  phone: z.string().optional().default(""),
  website: z.string().optional().default(""),
  rating: z.number().nullable().optional().default(null),
  review_count: z.number().int().nullable().optional().default(null),
  latest_review_date: z.string().optional().default(""),
  hours: z.string().optional().default(""),
  services: z.array(z.string()).optional().default([]),
  review_quotes: z.array(z.string()).optional().default([]),
  source_url: z.string().optional().default(""),
  maps_rank: z.number().int().nullable().optional().default(null),
  is_closed: z.boolean().optional().default(false),
  email: z.string().optional().default(""),
  email_source: z.string().optional().default(""),
});

export type RawLead = z.infer<typeof RawLeadSchema>;

export const AuditCheckResultSchema = z.object({
  url: z.string(),
  reachable: z.boolean(),
  httpStatus: z.number().nullable(),
  hasHttps: z.boolean(),
  isMobileFriendly: z.boolean(),
  hasClickToCall: z.boolean(),
  hasBookingOrCta: z.boolean(),
  looksDated: z.boolean(),
  hasBrokenAssets: z.boolean(),
  mobilePageSpeed: z.number().nullable(),
  loadTimeMs: z.number().nullable(),
  failedChecks: z.array(z.string()),
  topProblems: z.array(
    z.object({
      title: z.string(),
      plainExplanation: z.string(),
      businessCost: z.string(),
    })
  ),
  desktopScreenshotPath: z.string().nullable(),
  mobileScreenshotPath: z.string().nullable(),
  pageTitle: z.string().optional().default(""),
  copyrightYear: z.number().nullable().optional().default(null),
});

export type AuditCheckResult = z.infer<typeof AuditCheckResultSchema>;

export interface LeadRecord {
  id: number;
  business_name: string;
  slug: string;
  niche: string;
  city: string;
  country: string;
  group_type: LeadGroup;
  website: string;
  email: string;
  email_source: string;
  phone: string;
  address: string;
  hours: string;
  services_json: string;
  review_quotes_json: string;
  rating: number | null;
  review_count: number | null;
  latest_review_date: string;
  maps_rank: number | null;
  proof_link: string;
  proof_local_dir: string;
  competitor_name: string;
  competitor_website: string;
  visible_problem: string;
  status: LeadStatus;
  follow_up_count: number;
  next_action_date: string;
  call_notes: string;
  source_url: string;
  date_checked: string;
  audit_json: string;
  notion_page_id: string;
  opportunity_score?: number;
  call_prep?: string;
}

export interface DncRecord {
  id: number;
  email: string;
  phone: string;
  domain: string;
  reason: string;
  created_at: string;
}

export interface ProfileConfig {
  senderName: string;
  businessName: string;
  senderEmail: string;
  bookingUrl: string;
  proofBaseUrl: string;
  ttsVoice: string;
  mentionPrice: boolean;
  startingPrice?: string;
  optOutLine: string;
  followUpDays: number[];
}

export interface GeneratedEmail {
  leadId: number;
  to: string;
  subject: string;
  body: string;
  wordCount: number;
  step: "initial" | "followup_1" | "followup_2";
  proofLink: string;
  validationErrors: string[];
}
