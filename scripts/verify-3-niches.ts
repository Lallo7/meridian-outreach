import fs from "node:fs";
import path from "node:path";
import { loadProfile } from "../src/config.js";
import { buildProofForLead } from "../src/pipeline/proof-builder.js";
import { validatePrototypeBundle } from "../src/pipeline/template-qa.js";
import type { LeadRecord } from "../src/types.js";

function makeSampleLead(id: number, name: string, niche: string, city: string, country: string, phone: string, services: string[], quotes: string[]): LeadRecord {
  return {
    id,
    business_name: name,
    slug: `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${city.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
    niche,
    city,
    country,
    group_type: "no_site",
    website: "",
    email: "",
    email_source: "",
    phone,
    address: `18 Market Square, ${city}`,
    hours: "Mon–Sat 8:00 AM – 6:00 PM",
    services_json: JSON.stringify(services),
    review_quotes_json: JSON.stringify(quotes),
    rating: 4.9,
    review_count: 58,
    latest_review_date: "1 week ago",
    maps_rank: 3,
    proof_link: "",
    proof_local_dir: "",
    competitor_name: "",
    competitor_website: "",
    visible_problem: "",
    status: "phone_only",
    follow_up_count: 0,
    next_action_date: "",
    call_notes: "",
    source_url: "",
    date_checked: "2026-12-10",
    audit_json: "{}",
    notion_page_id: "",
  };
}

async function main() {
  const profile = loadProfile();
  const cases: LeadRecord[] = [
    makeSampleLead(
      901,
      "Avon Vale Plumbing & Heating",
      "plumber",
      "Bath",
      "UK",
      "+44 1225 440112",
      ["Emergency Leak Repair", "Boiler Servicing", "Bathroom Plumbing"],
      ["Arrived within 40 minutes and fixed our burst pipe cleanly."]
    ),
    makeSampleLead(
      902,
      "Harbour View Dental Studio",
      "dentist",
      "Exeter",
      "UK",
      "+44 1392 550290",
      ["Family Checkups", "Hygienist Care", "Same-Day Emergency Slots"],
      ["Calmest dental visit I have ever had — explained every step clearly."]
    ),
    makeSampleLead(
      903,
      "La Table d'Annecy Bistro",
      "restaurant",
      "Annecy",
      "France",
      "+33 4 50 55 01 99",
      ["Seasonal Tasting Menu", "Wood-Fired Mains", "Private Dining"],
      ["Incredible local Savoyard cooking and warm service by the canal."]
    ),
  ];

  const report: Array<Record<string, unknown>> = [];
  for (const lead of cases) {
    const built = await buildProofForLead(lead, profile);
    const qaDir = path.join("data", "qa-verification", lead.slug);
    const qa = await validatePrototypeBundle(built.localDir, lead.business_name, true, qaDir);
    report.push({
      business: lead.business_name,
      niche: lead.niche,
      templateId: built.templateId,
      templateName: built.templateName,
      passed: qa.passed,
      issues: qa.issues,
      desktopOverflow: qa.desktopOverflow,
      mobileOverflow: qa.mobileOverflow,
      brokenImages: qa.brokenImages.length,
      brokenLocalLinks: qa.brokenLocalLinks.length,
      desktopScreenshot: qa.desktopScreenshot,
      mobileScreenshot: qa.mobileScreenshot,
    });
    // Clean up temporary sample dist output so real CRM stays clean
    fs.rmSync(built.localDir, { recursive: true, force: true });
  }

  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
