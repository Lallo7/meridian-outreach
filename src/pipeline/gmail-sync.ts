import fs from "node:fs";
import path from "node:path";
import { google } from "googleapis";
import { loadProfile, todayIso } from "../config.js";
import type { OutreachRepository } from "../db/repository.js";
import { generateEmailForLead } from "./email-generator.js";
import { saveDraft } from "./gmail-drafter.js";

function getGmailClient() {
  const credPath = path.resolve(process.env.GMAIL_CREDENTIALS_PATH || "./credentials.json");
  const tokenPath = path.resolve(process.env.GMAIL_TOKEN_PATH || "./token.json");
  if (!fs.existsSync(credPath) || !fs.existsSync(tokenPath)) {
    return null;
  }
  const creds = JSON.parse(fs.readFileSync(credPath, "utf-8"));
  const installed = creds.installed || creds.web;
  const oAuth2Client = new google.auth.OAuth2(
    installed.client_id,
    installed.client_secret,
    installed.redirect_uris?.[0] || "http://localhost"
  );
  const token = JSON.parse(fs.readFileSync(tokenPath, "utf-8"));
  oAuth2Client.setCredentials(token);
  return google.gmail({ version: "v1", auth: oAuth2Client });
}

const OPT_OUT_PATTERNS = [
  /\breply\s+['"]?no['"]?\b/i,
  /^\s*no\.?\s*$/im,
  /\bnot interested\b/i,
  /\bunsubscribe\b/i,
  /\bremove me\b/i,
  /\bstop (emailing|contacting)\b/i,
  /\bdo not contact\b/i,
];

/**
 * Read-only Gmail inbox check for replies, opt-outs, and bounces from sent leads.
 * - Any reply immediately halts all follow-ups (status -> opened_replied).
 * - Any opt-out ("no", "unsubscribe", "not interested") marks opted_out + adds to DNC forever.
 * - NEVER sends any email.
 */
export async function checkGmailRepliesAndOptOuts(repo: OutreachRepository): Promise<{
  ok: boolean;
  configured: boolean;
  checked: number;
  repliesFound: number;
  optOutsFound: number;
  reason?: string;
}> {
  const gmail = getGmailClient();
  if (!gmail) {
    return {
      ok: true,
      configured: false,
      checked: 0,
      repliesFound: 0,
      optOutsFound: 0,
      reason: "Gmail OAuth not configured yet (drop credentials.json & token.json in workspace root).",
    };
  }

  const sentLeads = repo.listLeads({ status: "sent" }).filter((l) => Boolean(l.email));
  let repliesFound = 0;
  let optOutsFound = 0;

  for (const lead of sentLeads) {
    try {
      const list = await gmail.users.messages.list({
        userId: "me",
        q: `from:${lead.email} in:inbox`,
        maxResults: 3,
      });
      const messages = list.data.messages ?? [];
      if (messages.length === 0) continue;

      const latestId = messages[0]!.id!;
      const msg = await gmail.users.messages.get({ userId: "me", id: latestId, format: "metadata" });
      const snippet = msg.data.snippet || "";

      const isOptOut = OPT_OUT_PATTERNS.some((rx) => rx.test(snippet));
      if (isOptOut) {
        repo.markOptedOut(lead.id, "gmail_reply_opt_out");
        optOutsFound++;
      } else {
        repo.updateLead(lead.id, {
          status: "opened_replied",
          next_action_date: "",
          call_notes: lead.call_notes
            ? `${lead.call_notes}\n[Gmail Reply]: ${snippet.slice(0, 140)}`
            : `[Gmail Reply]: ${snippet.slice(0, 140)}`,
        });
        repliesFound++;
      }
    } catch {
      // Skip transient Gmail API error for this lead
    }
  }

  return {
    ok: true,
    configured: true,
    checked: sentLeads.length,
    repliesFound,
    optOutsFound,
  };
}

/**
 * Pushes all local 'drafted' leads into Gmail Drafts (NEVER auto-sends).
 */
export async function pushDraftsToGmail(repo: OutreachRepository): Promise<{
  ok: boolean;
  configured: boolean;
  pushed: number;
  reason?: string;
}> {
  const gmail = getGmailClient();
  if (!gmail) {
    return {
      ok: true,
      configured: false,
      pushed: 0,
      reason: "Gmail OAuth not configured yet (credentials.json & token.json required).",
    };
  }

  const profile = loadProfile();
  const drafted = repo.listLeads({ status: "drafted" }).filter((l) => Boolean(l.email));
  let pushed = 0;

  for (const lead of drafted) {
    const dnc = repo.isOnDnc({ email: lead.email, phone: lead.phone, website: lead.website });
    if (dnc.blocked) continue;
    const email = generateEmailForLead(lead, profile, "initial");
    const res = await saveDraft(lead, email, profile, `gmail-push-${todayIso()}`);
    if (res.gmailStatus === "created") pushed++;
  }

  return { ok: true, configured: true, pushed };
}
