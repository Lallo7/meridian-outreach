import fs from "node:fs";
import path from "node:path";
import { Command } from "commander";
import { z } from "zod";
import { addDaysIso, loadProfile, todayIso } from "./config.js";
import { startDashboardServer } from "./dashboard/server.js";
import { OutreachRepository } from "./db/repository.js";
import { openDatabase } from "./db/schema.js";
import { deployToNetlify, startLocalPreviewServer } from "./pipeline/deployer.js";
import { generateEmailForLead } from "./pipeline/email-generator.js";
import { saveDraft } from "./pipeline/gmail-drafter.js";
import { checkOllamaHealth } from "./pipeline/local-ai.js";
import { runFullProspecting, runLeadPipeline } from "./pipeline/runner.js";
import { syncLeadsToNotion } from "./sync/notion.js";
import { buildTemplatePreviewGallery } from "./pipeline/template-qa.js";
import { RawLeadSchema } from "./types.js";

const program = new Command();
program
  .name("prospect")
  .description("Local-first open-source cold outreach pipeline CLI (zero tokens)")
  .version("2.0.0");

function withRepo<T>(fn: (repo: OutreachRepository) => T): T {
  const db = openDatabase();
  try {
    return fn(new OutreachRepository(db));
  } finally {
    db.close();
  }
}

async function withRepoAsync<T>(fn: (repo: OutreachRepository) => Promise<T>): Promise<T> {
  const db = openDatabase();
  try {
    return await fn(new OutreachRepository(db));
  } finally {
    db.close();
  }
}

program
  .command("init")
  .description("Initialize local SQLite database and verify config + local Ollama AI")
  .action(async () => {
    const ai = await checkOllamaHealth();
    withRepo(() => {
      const profile = loadProfile();
      console.log(JSON.stringify({ profile, localAi: ai }, null, 2));
    });
  });

program
  .command("prospect")
  .description("Run a full local prospecting batch (Maps -> Audit -> Proofs -> Local AI Drafts)")
  .requiredOption("-n, --niche <niche>", "Target niche (e.g. plumber, dentist, roofer)")
  .requiredOption("-c, --city <city>", "Target city or town anywhere worldwide (e.g. Bath, Asheville, Tokyo)")
  .requiredOption("--country <country>", "Target country (e.g. UK, USA, France, UAE, Japan)")
  .option("-l, --limit <n>", "Max Maps listings to browse (1-40)", "15")
  .option("--no-ai", "Disable local Ollama AI personalization (use fast deterministic templates)")
  .option("--model <model>", "Ollama model name (e.g. qwen2.5:1.5b or qwen2.5:7b)")
  .action(async (opts) => {
    const summary = await runFullProspecting({
      niche: opts.niche,
      city: opts.city,
      country: opts.country,
      limit: Number(opts.limit),
      useLocalAi: opts.ai !== false,
      aiModel: opts.model,
      onProgress: (m) => console.log(m),
    });
    console.log(JSON.stringify(summary, null, 2));
  });

program
  .command("ingest")
  .description("Ingest, filter, find published emails, audit sites, build proofs, and draft emails from a raw leads JSON file")
  .requiredOption("-i, --input <file>", "Path to JSON array of raw leads from Maps discovery")
  .option("--skip-audit", "Skip live website auditing", false)
  .option("--skip-proofs", "Skip generating static proofs", false)
  .option("--skip-drafts", "Skip generating email drafts", false)
  .option("--ai", "Use local Ollama AI for email personalization & Call Prep", false)
  .option("--model <model>", "Ollama model name (default qwen2.5:1.5b)")
  .option("--batch <name>", "Outbox batch folder name", todayIso())
  .action(async (opts) => {
    const rawJson = JSON.parse(fs.readFileSync(path.resolve(opts.input), "utf-8"));
    const parsed = z.array(RawLeadSchema).parse(rawJson);
    const summary = await runLeadPipeline({
      rawLeads: parsed,
      batchName: opts.batch,
      skipAudit: opts.skipAudit,
      skipProofs: opts.skipProofs,
      skipDrafts: opts.skipDrafts,
      useLocalAi: opts.ai,
      aiModel: opts.model,
      onProgress: (m) => console.log(m),
    });
    console.log(JSON.stringify(summary, null, 2));
  });

program
  .command("mark-sent")
  .description("Mark a lead as sent and schedule Day-3 follow-up")
  .requiredOption("--id <leadId>", "Lead ID")
  .action((opts) => {
    withRepo((repo) => {
      const profile = loadProfile();
      const firstGap = profile.followUpDays[0] ?? 3;
      const updated = repo.updateLead(Number(opts.id), {
        status: "sent",
        next_action_date: addDaysIso(firstGap),
      });
      console.log(`Marked #${updated.id} (${updated.business_name}) as sent. Next follow-up: ${updated.next_action_date}`);
    });
  });

program
  .command("followups")
  .description("Check due Day-3 / Day-7 follow-ups and optionally draft them")
  .option("--draft", "Generate follow-up drafts in outbox and Gmail (if configured)", false)
  .option("--date <yyyy-mm-dd>", "Check follow-ups due on or before this date", todayIso())
  .action(async (opts) => {
    await withRepoAsync(async (repo) => {
      const profile = loadProfile();
      const due = repo.listDueFollowUps(opts.date);
      if (due.length === 0) {
        console.log(`No follow-ups due on or before ${opts.date}.`);
        return;
      }

      const drafted: Array<{ id: number; business: string; step: string; file: string }> = [];
      for (const lead of due) {
        const dnc = repo.isOnDnc({ email: lead.email, phone: lead.phone, website: lead.website });
        if (dnc.blocked) {
          repo.updateLead(lead.id, { status: "opted_out", next_action_date: "" });
          continue;
        }
        const step = lead.follow_up_count === 0 ? "followup_1" : "followup_2";
        if (opts.draft) {
          const email = generateEmailForLead(lead, profile, step);
          const res = await saveDraft(lead, email, profile, `followups-${opts.date}`);
          const nextCount = lead.follow_up_count + 1;
          const nextDate = nextCount === 1 ? addDaysIso((profile.followUpDays[1] ?? 7) - (profile.followUpDays[0] ?? 3), opts.date) : "";
          repo.updateLead(lead.id, {
            follow_up_count: nextCount,
            next_action_date: nextDate,
          });
          drafted.push({ id: lead.id, business: lead.business_name, step, file: res.localMarkdownPath });
        } else {
          drafted.push({ id: lead.id, business: lead.business_name, step, file: "(dry run - pass --draft to write)" });
        }
      }

      console.log(JSON.stringify({ asOf: opts.date, dueCount: due.length, items: drafted }, null, 2));
    });
  });

program
  .command("dnc-add")
  .description("Add an email, phone, or domain to the Do-Not-Contact list")
  .option("--email <email>")
  .option("--phone <phone>")
  .option("--domain <domain>")
  .option("--reason <reason>", "Reason", "opted_out")
  .action((opts) => {
    withRepo((repo) => {
      repo.addDnc({ email: opts.email, phone: opts.phone, domain: opts.domain, reason: opts.reason });
      console.log("Added entry to Do-Not-Contact list.");
    });
  });

program
  .command("dashboard")
  .description("Start the local Cold Outreach Frontend UI & Dashboard (zero tokens)")
  .option("-p, --port <port>", "Port", "4173")
  .action(async (opts) => {
    const srv = await startDashboardServer(Number(opts.port));
    console.log(`Cold Outreach Dashboard running at ${srv.url} (Ctrl+C to stop)`);
  });

program
  .command("preview")
  .description("Serve generated static proof pages locally for visual review")
  .option("-p, --port <port>", "Port", "4173")
  .action(async (opts) => {
    const srv = await startLocalPreviewServer(Number(opts.port));
    console.log(`Previewing local proof pages at ${srv.url} (Ctrl+C to stop)`);
  });

program
  .command("deploy")
  .description("Deploy dist/sites/ to Netlify via direct REST API (free tier)")
  .option("--draft-deploy", "Deploy as Netlify draft preview instead of prod", false)
  .action(async (opts) => {
    const res = await deployToNetlify(!opts.draftDeploy);
    if (!res.ok) {
      console.error("Netlify deploy failed:\n", res.output);
      process.exit(1);
    }
    console.log(res.output);
  });

program
  .command("sync-notion")
  .description("Sync local SQLite leads to Notion (requires NOTION_API_KEY & NOTION_LEADS_DB_ID)")
  .action(async () => {
    await withRepoAsync(async (repo) => {
      const res = await syncLeadsToNotion(repo);
      console.log(JSON.stringify(res, null, 2));
    });
  });

program
  .command("framer-template")
  .description("Save a Framer Remix template URL for a niche in config/framer-templates.json")
  .requiredOption("-n, --niche <niche>", "Niche name (e.g. plumber, roofer, default)")
  .requiredOption("-u, --url <url>", "Framer remix URL")
  .action((opts) => {
    const file = path.resolve("config", "framer-templates.json");
    const map: Record<string, string> = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf-8")) : {};
    map[String(opts.niche).toLowerCase()] = String(opts.url).trim();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(map, null, 2) + "\n", "utf-8");
    console.log(`Saved Framer template for "${opts.niche}": ${opts.url}`);
  });

program
  .command("framer-link")
  .description("Attach a published Framer URL to a lead and refresh its email draft")
  .requiredOption("--id <leadId>", "Lead ID")
  .requiredOption("-u, --url <url>", "Published https://*.framer.website URL")
  .action(async (opts) => {
    await withRepoAsync(async (repo) => {
      const id = Number(opts.id);
      const lead = repo.getLeadById(id);
      if (!lead) throw new Error(`Lead #${id} not found`);
      const updated = repo.updateLead(id, { proof_link: String(opts.url).trim() });
      const profile = loadProfile();
      if (updated.email) {
        const email = generateEmailForLead(updated, profile, "initial");
        await saveDraft(updated, email, profile, `framer-${todayIso()}`);
      }
      console.log(`Updated Lead #${id} (${updated.business_name}) proof_link -> ${updated.proof_link}`);
    });
  });

program
  .command("templates-gallery")
  .description("Render & QA all 20 curated templates with Playwright + Sharp and build dist/sites/gallery/index.html")
  .action(async () => {
    const res = await buildTemplatePreviewGallery();
    console.log(JSON.stringify(res, null, 2));
  });

program
  .command("report")
  .description("Print a summary of leads in local SQLite")
  .option("--city <city>")
  .option("--niche <niche>")
  .action((opts) => {
    withRepo((repo) => {
      const leads = repo.listLeads({ city: opts.city, niche: opts.niche });
      const summary = {
        total: leads.length,
        byGroup: {
          no_site: leads.filter((l) => l.group_type === "no_site").length,
          weak_site: leads.filter((l) => l.group_type === "weak_site").length,
          decent_site: leads.filter((l) => l.group_type === "decent_site").length,
        },
        byStatus: leads.reduce<Record<string, number>>((acc, l) => {
          acc[l.status] = (acc[l.status] ?? 0) + 1;
          return acc;
        }, {}),
        leads: leads.map((l) => ({
          id: l.id,
          business: l.business_name,
          score: l.opportunity_score ?? 50,
          group: l.group_type,
          status: l.status,
          email: l.email || "(phone_only)",
          phone: l.phone,
          proof: l.proof_link,
        })),
      };
      console.log(JSON.stringify(summary, null, 2));
    });
  });

program.parseAsync(process.argv).catch((err) => {
  console.error(err);
  process.exit(1);
});
