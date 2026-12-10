import fs from "node:fs";
import path from "node:path";
import { google } from "googleapis";
import { OUTBOX_DIR, todayIso } from "../config.js";
import type { GeneratedEmail, LeadRecord, ProfileConfig } from "../types.js";

function buildRfc2822Message(from: string, to: string, subject: string, body: string): string {
  return [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${subject}`,
    `Content-Type: text/plain; charset="UTF-8"`,
    `MIME-Version: 1.0`,
    "",
    body,
  ].join("\r\n");
}

function encodeBase64Url(str: string): string {
  return Buffer.from(str, "utf-8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export interface DraftSaveResult {
  localMarkdownPath: string;
  localEmlPath: string;
  gmailDraftId: string | null;
  gmailStatus: "created" | "skipped_unconfigured" | "error";
  gmailError?: string;
}

/**
 * Saves the email draft to the local outbox (.md, .json, .eml) AND, if Gmail API
 * OAuth credentials + token are configured, creates a Gmail Draft (NEVER sends).
 */
export async function saveDraft(
  lead: LeadRecord,
  email: GeneratedEmail,
  profile: ProfileConfig,
  batchName = todayIso()
): Promise<DraftSaveResult> {
  const dir = path.join(OUTBOX_DIR, batchName);
  fs.mkdirSync(dir, { recursive: true });

  const baseName = `${lead.slug}-${email.step}`;
  const mdPath = path.join(dir, `${baseName}.md`);
  const jsonPath = path.join(dir, `${baseName}.json`);
  const emlPath = path.join(dir, `${baseName}.eml`);

  const fromHeader = `${profile.senderName} <${profile.senderEmail}>`;
  const rawEml = buildRfc2822Message(fromHeader, email.to, email.subject, email.body);

  const mdContent = [
    `# Draft: ${lead.business_name} (${email.step})`,
    "",
    `- **To:** ${email.to}`,
    `- **Subject:** ${email.subject}`,
    `- **Group:** ${lead.group_type}`,
    `- **Words:** ${email.wordCount}`,
    `- **Proof:** ${email.proofLink}`,
    `- **Validation:** ${email.validationErrors.length === 0 ? "PASS" : email.validationErrors.join("; ")}`,
    "",
    "---",
    "",
    email.body,
    "",
  ].join("\n");

  fs.writeFileSync(mdPath, mdContent, "utf-8");
  fs.writeFileSync(jsonPath, JSON.stringify({ leadId: lead.id, business: lead.business_name, email }, null, 2), "utf-8");
  fs.writeFileSync(emlPath, rawEml, "utf-8");

  // Optional Gmail API draft creation (never auto-sends)
  const credPath = path.resolve(process.env.GMAIL_CREDENTIALS_PATH || "./credentials.json");
  const tokenPath = path.resolve(process.env.GMAIL_TOKEN_PATH || "./token.json");

  if (!fs.existsSync(credPath) || !fs.existsSync(tokenPath)) {
    return {
      localMarkdownPath: mdPath,
      localEmlPath: emlPath,
      gmailDraftId: null,
      gmailStatus: "skipped_unconfigured",
    };
  }

  try {
    const creds = JSON.parse(fs.readFileSync(credPath, "utf-8"));
    const installed = creds.installed || creds.web;
    const oAuth2Client = new google.auth.OAuth2(
      installed.client_id,
      installed.client_secret,
      installed.redirect_uris?.[0] || "http://localhost"
    );
    const token = JSON.parse(fs.readFileSync(tokenPath, "utf-8"));
    oAuth2Client.setCredentials(token);

    const gmail = google.gmail({ version: "v1", auth: oAuth2Client });
    const res = await gmail.users.drafts.create({
      userId: "me",
      requestBody: {
        message: {
          raw: encodeBase64Url(rawEml),
        },
      },
    });

    return {
      localMarkdownPath: mdPath,
      localEmlPath: emlPath,
      gmailDraftId: res.data.id ?? null,
      gmailStatus: "created",
    };
  } catch (err) {
    return {
      localMarkdownPath: mdPath,
      localEmlPath: emlPath,
      gmailDraftId: null,
      gmailStatus: "error",
      gmailError: err instanceof Error ? err.message : String(err),
    };
  }
}
