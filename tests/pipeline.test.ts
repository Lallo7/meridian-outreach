import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { loadProfile } from "../src/config.js";
import { OutreachRepository } from "../src/db/repository.js";
import { openDatabase } from "../src/db/schema.js";
import { generateEmailForLead } from "../src/pipeline/email-generator.js";
import { filterRawLeads, isActiveWithin6Months, isChainOrFranchise } from "../src/pipeline/filter.js";
import { buildProofForLead } from "../src/pipeline/proof-builder.js";
import { loadTemplateRegistry, selectTemplateForLead } from "../src/pipeline/template-selector.js";
import type { RawLead } from "../src/types.js";

test("DNC blocks matching email, phone, and domain", () => {
  const db = openDatabase(":memory:");
  const repo = new OutreachRepository(db);

  repo.addDnc({ email: "owner@examplebiz.co.uk", phone: "+44 1483 555 123", domain: "https://www.examplebiz.co.uk" });

  assert.equal(repo.isOnDnc({ email: "OWNER@examplebiz.co.uk" }).blocked, true);
  assert.equal(repo.isOnDnc({ phone: "441483555123" }).blocked, true);
  assert.equal(repo.isOnDnc({ website: "http://examplebiz.co.uk/contact" }).blocked, true);
  assert.equal(repo.isOnDnc({ email: "other@cleanplumber.co.uk" }).blocked, false);
  db.close();
});

test("Filter skips closed, chains, inactive >6mo, DNC, and duplicates", () => {
  const db = openDatabase(":memory:");
  const repo = new OutreachRepository(db);
  repo.addDnc({ email: "blocked@plumb.uk" });

  const leads: RawLead[] = [
    {
      business_name: "Oakwood Plumbing",
      niche: "plumber",
      city: "Guildford",
      country: "UK",
      address: "12 High St",
      phone: "01483 111222",
      website: "",
      rating: 4.9,
      review_count: 42,
      latest_review_date: "2 weeks ago",
      hours: "Mon-Fri 8-6",
      services: ["Boiler repair", "Leak detection"],
      review_quotes: ["Arrived in 30 minutes and fixed our boiler cleanly."],
      source_url: "",
      maps_rank: 2,
      is_closed: false,
      email: "hello@oakwoodplumbing.uk",
      email_source: "listing",
    },
    {
      business_name: "Closed Pipes Ltd",
      niche: "plumber",
      city: "Guildford",
      country: "UK",
      address: "",
      phone: "",
      website: "",
      rating: 4.0,
      review_count: 5,
      latest_review_date: "1 month ago",
      hours: "",
      services: [],
      review_quotes: [],
      source_url: "",
      maps_rank: 3,
      is_closed: true,
      email: "",
      email_source: "",
    },
    {
      business_name: "Roto-Rooter Guildford",
      niche: "plumber",
      city: "Guildford",
      country: "UK",
      address: "",
      phone: "",
      website: "",
      rating: 4.1,
      review_count: 100,
      latest_review_date: "1 week ago",
      hours: "",
      services: [],
      review_quotes: [],
      source_url: "",
      maps_rank: 4,
      is_closed: false,
      email: "",
      email_source: "",
    },
    {
      business_name: "Old Inactive Plumber",
      niche: "plumber",
      city: "Guildford",
      country: "UK",
      address: "",
      phone: "",
      website: "",
      rating: 4.5,
      review_count: 10,
      latest_review_date: "2 years ago",
      hours: "",
      services: [],
      review_quotes: [],
      source_url: "",
      maps_rank: 5,
      is_closed: false,
      email: "",
      email_source: "",
    },
    {
      business_name: "Blocked Plumber",
      niche: "plumber",
      city: "Guildford",
      country: "UK",
      address: "",
      phone: "",
      website: "",
      rating: 4.8,
      review_count: 20,
      latest_review_date: "3 days ago",
      hours: "",
      services: [],
      review_quotes: [],
      source_url: "",
      maps_rank: 6,
      is_closed: false,
      email: "blocked@plumb.uk",
      email_source: "site",
    },
  ];

  const { accepted, rejected } = filterRawLeads(leads, repo);
  assert.equal(accepted.length, 1);
  assert.equal(accepted[0]?.business_name, "Oakwood Plumbing");
  assert.equal(rejected.length, 4);
  assert.equal(isActiveWithin6Months("4 months ago"), true);
  assert.equal(isActiveWithin6Months("8 months ago"), false);
  assert.equal(isChainOrFranchise("Starbucks Coffee"), true);
  db.close();
});

test("Email generator strictly enforces <120 words, 4-7 word subject, opt-out, and no spam tricks", () => {
  const db = openDatabase(":memory:");
  const repo = new OutreachRepository(db);
  const profile = loadProfile();

  const lead = repo.insertLead(
    {
      business_name: "Oakwood Plumbing",
      niche: "plumber",
      city: "Guildford",
      country: "UK",
      address: "12 High St",
      phone: "01483 111222",
      website: "",
      rating: 4.9,
      review_count: 42,
      latest_review_date: "2 weeks ago",
      hours: "Mon-Fri 8-6",
      services: ["Boiler repair"],
      review_quotes: ["Fast and honest."],
      source_url: "",
      maps_rank: 2,
      is_closed: false,
      email: "hello@oakwoodplumbing.uk",
      email_source: "listing",
    },
    "no_site"
  );

  for (const step of ["initial", "followup_1", "followup_2"] as const) {
    const email = generateEmailForLead(lead, profile, step);
    assert.deepEqual(email.validationErrors, [], `Validation failed for ${step}: ${email.validationErrors.join(", ")}`);
    assert.ok(email.wordCount < 120, `Expected <120 words, got ${email.wordCount}`);
  }
  db.close();
});

test("Template selector picks niche-matched MIT templates across industries", () => {
  const registry = loadTemplateRegistry();
  assert.equal(registry.length, 20);
  assert.ok(registry.every((t) => t.license === "MIT"));

  const cases: Array<[string, string]> = [
    ["plumber", "plumbing-001"],
    ["dentist", "dental-001"],
    ["roofer", "construction-001"],
    ["restaurant", "restaurant-001"],
    ["salon", "beauty-001"],
    ["auto repair", "automotive-001"],
    ["gym", "fitness-001"],
    ["accountant", "accounting-001"],
  ];
  for (const [niche, expectedId] of cases) {
    const picked = selectTemplateForLead({
      niche,
      business_name: `Test ${niche}`,
      phone: "+44 1234 567890",
      services_json: "[]",
      review_quotes_json: "[]",
    });
    assert.equal(picked.template.id, expectedId, `Expected ${expectedId} for niche "${niche}", got ${picked.template.id}`);
  }
});

test("No-site proof builder selects niche template, injects Handlebars data, and escapes untrusted HTML", async () => {
  const db = openDatabase(":memory:");
  const repo = new OutreachRepository(db);
  const profile = loadProfile();

  const lead = repo.insertLead(
    {
      business_name: "Test Preview Plumber",
      niche: "plumber",
      city: "Bath",
      country: "UK",
      address: "5 Abbey Green, Bath",
      phone: "01225 555000",
      website: "",
      rating: 4.8,
      review_count: 31,
      latest_review_date: "1 week ago",
      hours: "Mon-Sat 8am-6pm",
      services: ["Emergency Leaks", "Boiler Servicing"],
      review_quotes: ["Fixed our leaking radiator the same afternoon."],
      source_url: "",
      maps_rank: 4,
      is_closed: false,
      email: "",
      email_source: "",
    },
    "no_site"
  );

  const built = await buildProofForLead(lead, profile);
  assert.equal(built.templateId, "plumbing-001");
  const htmlPath = path.join(built.localDir, "index.html");
  assert.ok(fs.existsSync(htmlPath));
  const html = fs.readFileSync(htmlPath, "utf-8");
  assert.ok(html.includes("Concept preview made for <strong style=\"color:#fff;\">Test Preview Plumber</strong>"));
  assert.ok(html.includes("Fixed our leaking radiator the same afternoon."));
  assert.ok(!/\{\{[^{}]+\}\}/.test(html), "Should have zero unreplaced Handlebars tokens");
  assert.deepEqual(built.leftoverWarnings, []);
  fs.rmSync(built.localDir, { recursive: true, force: true });
  db.close();
});

test("Weak-site proof builder generates audit HTML and local WAV voiceover", async () => {
  const db = openDatabase(":memory:");
  const repo = new OutreachRepository(db);
  const profile = loadProfile();

  const lead = repo.insertLead(
    {
      business_name: "Old Pipes Heating",
      niche: "plumber",
      city: "Bath",
      country: "UK",
      address: "10 Bridge St, Bath",
      phone: "01225 444999",
      website: "http://oldpipes.example",
      rating: 4.6,
      review_count: 18,
      latest_review_date: "2 weeks ago",
      hours: "",
      services: [],
      review_quotes: [],
      source_url: "",
      maps_rank: 8,
      is_closed: false,
      email: "info@oldpipes.example",
      email_source: "site",
    },
    "weak_site"
  );

  const updated = repo.updateLead(lead.id, {
    audit_json: JSON.stringify({
      url: "http://oldpipes.example",
      reachable: true,
      httpStatus: 200,
      hasHttps: false,
      isMobileFriendly: false,
      hasClickToCall: false,
      hasBookingOrCta: false,
      looksDated: true,
      hasBrokenAssets: false,
      mobilePageSpeed: 34,
      loadTimeMs: 4200,
      failedChecks: ["no_https", "slow_mobile_pagespeed", "not_mobile_friendly"],
      topProblems: [
        {
          title: "No HTTPS security certificate",
          plainExplanation: "Browsers show a Not Secure warning.",
          businessCost: "Visitors hesitate to call or fill in a form.",
        },
      ],
      desktopScreenshotPath: null,
      mobileScreenshotPath: null,
      pageTitle: "Old Pipes",
      copyrightYear: 2018,
    }),
  });

  const built = await buildProofForLead(updated, profile);
  const html = fs.readFileSync(path.join(built.localDir, "index.html"), "utf-8");
  assert.ok(html.includes("34/100"));
  assert.ok(html.includes("audit.wav"));
  assert.ok(fs.existsSync(path.join(built.localDir, "audit.wav")));
  fs.rmSync(built.localDir, { recursive: true, force: true });
  db.close();
});

