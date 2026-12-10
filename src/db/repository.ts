import type { DatabaseSync } from "node:sqlite";
import { extractDomain, makeLeadSlug, normalizePhone, todayIso } from "../config.js";
import type { DncRecord, LeadGroup, LeadRecord, LeadStatus, RawLead } from "../types.js";

export class OutreachRepository {
  constructor(private readonly db: DatabaseSync) {}

  addDnc(input: { email?: string; phone?: string; domain?: string; reason?: string }): void {
    const email = (input.email ?? "").trim().toLowerCase();
    const phone = normalizePhone(input.phone ?? "");
    const domain = extractDomain(input.domain ?? input.email ?? "");
    if (!email && !phone && !domain) {
      throw new Error("At least one of email, phone, or domain is required for Do-Not-Contact.");
    }
    this.db
      .prepare(
        `INSERT INTO do_not_contact (email, phone, domain, reason)
         VALUES (?, ?, ?, ?)`
      )
      .run(email, phone, domain, input.reason ?? "opted_out");
  }

  listDnc(): DncRecord[] {
    return this.db
      .prepare(`SELECT id, email, phone, domain, reason, created_at FROM do_not_contact ORDER BY id DESC`)
      .all() as unknown as DncRecord[];
  }

  isOnDnc(check: { email?: string; phone?: string; website?: string }): { blocked: boolean; reason?: string } {
    const email = (check.email ?? "").trim().toLowerCase();
    const phone = normalizePhone(check.phone ?? "");
    const domain = extractDomain(check.website ?? "") || extractDomain(email);

    if (email) {
      const row = this.db
        .prepare(`SELECT reason FROM do_not_contact WHERE email = ? AND email != '' LIMIT 1`)
        .get(email) as { reason: string } | undefined;
      if (row) return { blocked: true, reason: `DNC email match (${row.reason})` };
    }
    if (phone && phone.length >= 7) {
      const row = this.db
        .prepare(`SELECT reason FROM do_not_contact WHERE phone = ? AND phone != '' LIMIT 1`)
        .get(phone) as { reason: string } | undefined;
      if (row) return { blocked: true, reason: `DNC phone match (${row.reason})` };
    }
    if (domain) {
      const row = this.db
        .prepare(`SELECT reason FROM do_not_contact WHERE domain = ? AND domain != '' LIMIT 1`)
        .get(domain) as { reason: string } | undefined;
      if (row) return { blocked: true, reason: `DNC domain match (${row.reason})` };
    }
    return { blocked: false };
  }

  findDuplicate(lead: Pick<RawLead, "business_name" | "city" | "phone" | "website">): LeadRecord | undefined {
    const slug = makeLeadSlug(lead.business_name, lead.city);
    const bySlug = this.db.prepare(`SELECT * FROM leads WHERE slug = ? LIMIT 1`).get(slug) as
      | LeadRecord
      | undefined;
    if (bySlug) return bySlug;

    const phone = normalizePhone(lead.phone ?? "");
    if (phone && phone.length >= 7) {
      const allWithPhone = this.db
        .prepare(`SELECT * FROM leads WHERE phone != ''`)
        .all() as unknown as LeadRecord[];
      const match = allWithPhone.find((r) => normalizePhone(r.phone) === phone);
      if (match) return match;
    }

    const domain = extractDomain(lead.website ?? "");
    if (domain && !isSocialOrDirectoryDomain(domain)) {
      const allWithWeb = this.db
        .prepare(`SELECT * FROM leads WHERE website != ''`)
        .all() as unknown as LeadRecord[];
      const match = allWithWeb.find((r) => extractDomain(r.website) === domain);
      if (match) return match;
    }
    return undefined;
  }

  insertLead(raw: RawLead, groupType: LeadGroup = "no_site"): LeadRecord {
    const slug = makeLeadSlug(raw.business_name, raw.city);
    const status: LeadStatus = raw.email ? "discovered" : "discovered";
    const info = this.db
      .prepare(
        `INSERT INTO leads (
          business_name, slug, niche, city, country, group_type,
          website, email, email_source, phone, address, hours,
          services_json, review_quotes_json, rating, review_count,
          latest_review_date, maps_rank, source_url, status, date_checked
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        raw.business_name,
        slug,
        raw.niche,
        raw.city,
        raw.country,
        groupType,
        raw.website ?? "",
        (raw.email ?? "").trim().toLowerCase(),
        raw.email_source ?? "",
        raw.phone ?? "",
        raw.address ?? "",
        raw.hours ?? "",
        JSON.stringify(raw.services ?? []),
        JSON.stringify(raw.review_quotes ?? []),
        raw.rating ?? null,
        raw.review_count ?? null,
        raw.latest_review_date ?? "",
        raw.maps_rank ?? null,
        raw.source_url ?? "",
        status,
        todayIso()
      );

    return this.getLeadById(Number(info.lastInsertRowid))!;
  }

  getLeadById(id: number): LeadRecord | undefined {
    return this.db.prepare(`SELECT * FROM leads WHERE id = ?`).get(id) as LeadRecord | undefined;
  }

  getLeadBySlug(slug: string): LeadRecord | undefined {
    return this.db.prepare(`SELECT * FROM leads WHERE slug = ?`).get(slug) as LeadRecord | undefined;
  }

  listLeads(filter?: { niche?: string; city?: string; country?: string; status?: LeadStatus; group?: LeadGroup }): LeadRecord[] {
    const clauses: string[] = [];
    const params: (string | number)[] = [];
    if (filter?.niche) {
      clauses.push("LOWER(niche) = LOWER(?)");
      params.push(filter.niche);
    }
    if (filter?.city) {
      clauses.push("LOWER(city) = LOWER(?)");
      params.push(filter.city);
    }
    if (filter?.country) {
      clauses.push("LOWER(country) = LOWER(?)");
      params.push(filter.country);
    }
    if (filter?.status) {
      clauses.push("status = ?");
      params.push(filter.status);
    }
    if (filter?.group) {
      clauses.push("group_type = ?");
      params.push(filter.group);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    return this.db
      .prepare(`SELECT * FROM leads ${where} ORDER BY id DESC`)
      .all(...params) as unknown as LeadRecord[];
  }

  updateLead(id: number, patch: Partial<Omit<LeadRecord, "id">>): LeadRecord {
    const entries = Object.entries(patch).filter(([, v]) => v !== undefined);
    if (entries.length === 0) {
      return this.getLeadById(id)!;
    }
    const sets = entries.map(([k]) => `${k} = ?`).join(", ");
    const values = entries.map(([, v]) => v as string | number | null);
    this.db
      .prepare(`UPDATE leads SET ${sets}, updated_at = datetime('now') WHERE id = ?`)
      .run(...values, id);
    return this.getLeadById(id)!;
  }

  markOptedOut(id: number, reason = "replied_no"): LeadRecord {
    const lead = this.getLeadById(id);
    if (!lead) throw new Error(`Lead #${id} not found`);
    this.addDnc({ email: lead.email, phone: lead.phone, domain: lead.website, reason });
    return this.updateLead(id, { status: "opted_out", next_action_date: "" });
  }

  listDueFollowUps(asOfDate = todayIso()): LeadRecord[] {
    return this.db
      .prepare(
        `SELECT * FROM leads
         WHERE status = 'sent'
           AND follow_up_count < 2
           AND next_action_date != ''
           AND next_action_date <= ?
           AND email != ''
         ORDER BY next_action_date ASC`
      )
      .all(asOfDate) as unknown as LeadRecord[];
  }

  recordRun(stats: {
    runKey: string;
    niche: string;
    city: string;
    country: string;
    totalFound: number;
    qualifiedCount: number;
    noSiteCount: number;
    weakSiteCount: number;
    decentSiteCount: number;
    draftsReady: number;
    phoneOnlyCount: number;
  }): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO runs (
          run_key, niche, city, country, total_found, qualified_count,
          no_site_count, weak_site_count, decent_site_count, drafts_ready, phone_only_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        stats.runKey,
        stats.niche,
        stats.city,
        stats.country,
        stats.totalFound,
        stats.qualifiedCount,
        stats.noSiteCount,
        stats.weakSiteCount,
        stats.decentSiteCount,
        stats.draftsReady,
        stats.phoneOnlyCount
      );
  }
}

export const SOCIAL_OR_DIRECTORY_DOMAINS = new Set([
  "facebook.com",
  "m.facebook.com",
  "instagram.com",
  "linkedin.com",
  "twitter.com",
  "x.com",
  "tiktok.com",
  "yelp.com",
  "yell.com",
  "checkatrade.com",
  "trustatrader.com",
  "yellowpages.com",
  "bark.com",
  "nextdoor.com",
  "google.com",
  "linktr.ee",
]);

export function isSocialOrDirectoryDomain(domain: string): boolean {
  const clean = domain.toLowerCase().replace(/^www\./, "");
  for (const d of SOCIAL_OR_DIRECTORY_DOMAINS) {
    if (clean === d || clean.endsWith(`.${d}`)) return true;
  }
  return false;
}
