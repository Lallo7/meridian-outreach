import type { AuditCheckResult, GeneratedEmail, LeadRecord, ProfileConfig } from "../types.js";

const BANNED_PHRASES = [
  "just checking in",
  "hope this finds you well",
  "hope you are doing well",
  "i hope this email finds you",
  "touching base",
  "circling back",
  "quick question for you",
];

function countWords(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

export function validateEmail(email: GeneratedEmail): string[] {
  const errors: string[] = [];
  const subjWords = countWords(email.subject);
  if (subjWords < 4 || subjWords > 7) {
    errors.push(`Subject must be 4-7 words (got ${subjWords}: "${email.subject}")`);
  }
  if (/^re:/i.test(email.subject.trim())) {
    errors.push("Subject cannot use fake 'Re:' prefix");
  }
  if (email.wordCount >= 120) {
    errors.push(`Body must be under 120 words (got ${email.wordCount})`);
  }
  const lower = email.body.toLowerCase();
  for (const phrase of BANNED_PHRASES) {
    if (lower.includes(phrase)) {
      errors.push(`Contains banned spam/template phrase: "${phrase}"`);
    }
  }
  if (!lower.includes("reply 'no'") && !lower.includes('reply "no"')) {
    errors.push("Missing opt-out line");
  }
  if (!email.proofLink || !email.body.includes(email.proofLink)) {
    errors.push("Missing proof link in email body");
  }
  return errors;
}

function buildObservation(lead: LeadRecord, audit: Partial<AuditCheckResult>): string {
  if (lead.group_type === "no_site") {
    if (lead.rating && lead.review_count) {
      return `Saw ${lead.business_name} has ${lead.rating.toFixed(1)} stars across ${lead.review_count} Google reviews in ${lead.city}, yet no dedicated website linked on Maps.`;
    }
    return `Noticed ${lead.business_name} shows up on Google Maps in ${lead.city} without a dedicated website linked.`;
  }

  if (lead.group_type === "weak_site") {
    if (lead.visible_problem) {
      return `While checking ${lead.business_name}'s website in ${lead.city}, I noticed ${lead.visible_problem}.`;
    }
    if (audit.mobilePageSpeed !== null && audit.mobilePageSpeed !== undefined && audit.mobilePageSpeed < 50) {
      return `Checked ${lead.business_name}'s site on a phone — Google PageSpeed currently scores it ${audit.mobilePageSpeed}/100.`;
    }
    if (audit.hasHttps === false) {
      return `Checked ${lead.business_name}'s website and noticed browsers currently flag it without HTTPS.`;
    }
    return `Tested ${lead.business_name}'s site on mobile and spotted a couple of issues making it harder for callers to reach you.`;
  }

  // decent_site
  if (lead.competitor_name) {
    return `Looked at ${lead.business_name}'s site alongside ${lead.competitor_name} in ${lead.city} — your site is solid, though they have a slight edge on mobile visibility.`;
  }
  return `Looked at ${lead.business_name}'s site in ${lead.city} — it already covers the basics well, with a couple of small areas where local competitors edge ahead.`;
}

function buildSubject(lead: LeadRecord, step: GeneratedEmail["step"]): string {
  const shortName = lead.business_name.split(/\s+/).slice(0, 3).join(" ");
  if (step === "followup_1") {
    return `Quick note on ${shortName} preview`;
  }
  if (step === "followup_2") {
    return `Closing the loop for ${shortName}`;
  }

  if (lead.group_type === "no_site") {
    return `Concept site preview for ${shortName}`;
  }
  if (lead.group_type === "weak_site") {
    return `Quick mobile audit for ${shortName}`;
  }
  return `Local website comparison for ${shortName}`;
}

/**
 * Normalizes a subject line cleanly into the required 4-7 word range.
 */
function clampSubjectWords(subject: string): string {
  const words = subject.trim().split(/\s+/).filter(Boolean);
  if (words.length > 7) return words.slice(0, 7).join(" ");
  if (words.length < 4) return `${words.join(" ")} website idea`;
  return words.join(" ");
}

export function generateEmailForLead(
  lead: LeadRecord,
  profile: ProfileConfig,
  step: GeneratedEmail["step"] = "initial"
): GeneratedEmail {
  const audit: Partial<AuditCheckResult> = lead.audit_json ? JSON.parse(lead.audit_json) : {};
  const proofLink = lead.proof_link || `${profile.proofBaseUrl.replace(/\/+$/, "")}/preview/${lead.slug}/`;
  const subject = clampSubjectWords(buildSubject(lead, step));

  let bodyLines: string[];

  if (step === "initial") {
    const observation = buildObservation(lead, audit);
    const proofLine =
      lead.group_type === "no_site"
        ? `I put together a quick concept website preview for ${lead.business_name} using your real listing details: ${proofLink}`
        : lead.group_type === "weak_site"
        ? `I recorded a 60-second website audit with screenshots showing the top fixes: ${proofLink}`
        : `I put together a short side-by-side comparison showing where local competitors are ahead: ${proofLink}`;

    bodyLines = [
      `Hi ${lead.business_name} team,`,
      "",
      observation,
      proofLine,
      "",
      "Worth a 10-minute call this week?",
      "",
      `${profile.senderName}`,
      `${profile.businessName}`,
      "",
      profile.optOutLine,
    ];
  } else if (step === "followup_1") {
    const extraAngle =
      lead.group_type === "no_site"
        ? `Adding a tap-to-call button and your Google reviews onto one fast page usually captures callers who skip Maps-only listings.`
        : `Even fixing just the top mobile issue on that page makes it noticeably easier for phone visitors in ${lead.city} to call you.`;

    bodyLines = [
      `Hi ${lead.business_name} team,`,
      "",
      extraAngle,
      `Here is the link again in case it got buried: ${proofLink}`,
      "",
      "Open to a quick 10-minute chat this week?",
      "",
      `${profile.senderName}`,
      `${profile.businessName}`,
      "",
      profile.optOutLine,
    ];
  } else {
    bodyLines = [
      `Hi ${lead.business_name} team,`,
      "",
      `Last note from me — I'll leave your ${lead.group_type === "no_site" ? "concept preview" : "audit page"} live at ${proofLink} if you ever want to use it with your own team.`,
      "",
      "If you'd like to talk it through in 10 minutes, just reply here.",
      "",
      `${profile.senderName}`,
      `${profile.businessName}`,
      "",
      profile.optOutLine,
    ];
  }

  const body = bodyLines.join("\n");
  const email: GeneratedEmail = {
    leadId: lead.id,
    to: lead.email,
    subject,
    body,
    wordCount: countWords(body),
    step,
    proofLink,
    validationErrors: [],
  };
  email.validationErrors = validateEmail(email);
  return email;
}
