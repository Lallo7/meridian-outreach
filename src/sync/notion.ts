import { Client } from "@notionhq/client";
import type { OutreachRepository } from "../db/repository.js";
import type { LeadRecord } from "../types.js";

function mapGroupLabel(g: LeadRecord["group_type"]): string {
  if (g === "no_site") return "No site";
  if (g === "weak_site") return "Weak";
  return "Decent";
}

function mapStatusLabel(s: LeadRecord["status"]): string {
  const map: Record<LeadRecord["status"], string> = {
    discovered: "Discovered",
    phone_only: "Phone only",
    drafted: "Drafted",
    sent: "Sent",
    opened_replied: "Opened-replied",
    call_booked: "Call booked",
    won: "Won",
    lost: "Lost",
    opted_out: "Opted out",
  };
  return map[s] ?? "Drafted";
}

/**
 * Syncs local SQLite leads -> Notion "Leads" database when NOTION_API_KEY and
 * NOTION_LEADS_DB_ID are configured in .env.
 */
export async function syncLeadsToNotion(repo: OutreachRepository): Promise<{
  synced: number;
  skipped: boolean;
  reason?: string;
}> {
  const apiKey = process.env.NOTION_API_KEY?.trim();
  const leadsDbId = process.env.NOTION_LEADS_DB_ID?.trim();
  if (!apiKey || !leadsDbId) {
    return {
      synced: 0,
      skipped: true,
      reason: "NOTION_API_KEY or NOTION_LEADS_DB_ID not set in .env (local SQLite remains active).",
    };
  }

  const notion = new Client({ auth: apiKey });
  const leads = repo.listLeads();
  let synced = 0;

  for (const lead of leads) {
    const properties: Record<string, unknown> = {
      Business: { title: [{ text: { content: lead.business_name } }] },
      Niche: { rich_text: [{ text: { content: lead.niche } }] },
      City: { rich_text: [{ text: { content: lead.city } }] },
      Country: { rich_text: [{ text: { content: lead.country } }] },
      Group: { select: { name: mapGroupLabel(lead.group_type) } },
      Status: { select: { name: mapStatusLabel(lead.status) } },
      Phone: { phone_number: lead.phone || null },
      "Follow-up count": { number: lead.follow_up_count },
      "Visible problem": { rich_text: [{ text: { content: lead.visible_problem.slice(0, 1800) } }] },
      "Call notes": { rich_text: [{ text: { content: lead.call_notes.slice(0, 1800) } }] },
      Competitor: { rich_text: [{ text: { content: lead.competitor_name } }] },
      "Email source": { rich_text: [{ text: { content: lead.email_source } }] },
    };

    if (lead.email) properties.Email = { email: lead.email };
    if (lead.website) properties.Website = { url: lead.website };
    if (lead.proof_link) properties["Proof link"] = { url: lead.proof_link };
    if (lead.source_url) properties["Source URL"] = { url: lead.source_url };
    if (lead.date_checked) properties["Date checked"] = { date: { start: lead.date_checked } };
    if (lead.next_action_date) properties["Next action date"] = { date: { start: lead.next_action_date } };

    if (lead.notion_page_id) {
      await notion.pages.update({
        page_id: lead.notion_page_id,
        properties: properties as never,
      });
    } else {
      const created = await notion.pages.create({
        parent: { database_id: leadsDbId },
        properties: properties as never,
      });
      repo.updateLead(lead.id, { notion_page_id: created.id });
    }
    synced++;
  }

  return { synced, skipped: false };
}
