import fs from "node:fs";
import path from "node:path";

interface CuratedSpec {
  id: string;
  name: string;
  source: "freeframe" | "uwt";
  sourceDir: string;
  category: string;
  niche: string[];
  style: string[];
  sections: string[];
  features: string[];
  conversion: string;
  framework: string;
  /** Exact demo brand strings to tokenize into {{businessName}} / {{shortName}} */
  demoBrands: string[];
  /** Exact demo short brand word/phrase if different */
  demoShortBrands?: string[];
  /** Demo cities/locations to replace with {{city}} */
  demoCities: string[];
  /** Demo street addresses to replace with {{address}} */
  demoAddresses: string[];
  /** Demo phone display strings to replace with {{phoneDisplay}} */
  demoPhones: string[];
  /** Demo tel: href values to replace with tel:{{phoneHref}} */
  demoTelHrefs: string[];
  /** Demo emails to replace with {{email}} */
  demoEmails: string[];
  /** Demo disclaimer sentences to replace with concept note */
  demoDisclaimers: string[];
}

const SPECS: CuratedSpec[] = [
  {
    id: "plumbing-001",
    name: "Handy Home Services",
    source: "freeframe",
    sourceDir: "handy",
    category: "plumbing",
    niche: ["plumber", "plumbing", "hvac", "heating", "boiler", "electrician", "handyman", "home services", "drain"],
    style: ["high-trust", "modern", "clean", "conversion"],
    sections: ["topbar", "hero", "zip-checker", "trust-bar", "services", "projects", "faq", "cta", "footer"],
    features: ["instant-quote-calculator", "service-area-checker", "tap-to-call", "mobile-call-bar", "multi-page"],
    conversion: "quote-and-call",
    framework: "HTML5 + Tailwind CSS + Vanilla JS",
    demoBrands: ["Brightline Home Services", "Brightline"],
    demoShortBrands: ["Brightline"],
    demoCities: ["Denver metro", "Denver"],
    demoAddresses: ["2150 Larimer Street, Denver, CO 80205"],
    demoPhones: ["(303) 555-0148"],
    demoTelHrefs: ["tel:+13035550148"],
    demoEmails: ["hello@brightline.example"],
    demoDisclaimers: ["Demo template; all names are fictional."],
  },
  {
    id: "plumbing-002",
    name: "Brightline Plumbing",
    source: "uwt",
    sourceDir: "brightline",
    category: "plumbing",
    niche: ["plumber", "plumbing", "emergency plumber", "drain cleaning", "water heater", "heating"],
    style: ["bold", "conversion", "clean"],
    sections: ["topbar", "hero", "services", "service-area", "reviews", "quote-form", "footer"],
    features: ["tap-to-call", "quote-form", "mobile-call-bar", "zero-external-deps"],
    conversion: "call-and-quote",
    framework: "HTML5 + CSS3",
    demoBrands: ["Brightline Plumbing", "Brightline"],
    demoShortBrands: ["Brightline"],
    demoCities: ["Your Town"],
    demoAddresses: ["Your Town"],
    demoPhones: ["(000) 000-0000"],
    demoTelHrefs: ["tel:+10000000000"],
    demoEmails: [],
    demoDisclaimers: [],
  },
  {
    id: "dental-001",
    name: "Smile Family Dental",
    source: "freeframe",
    sourceDir: "smile",
    category: "dental",
    niche: ["dentist", "dentiste", "dental", "orthodontist", "cosmetic dentist", "dental clinic"],
    style: ["warm", "friendly", "modern", "accessible"],
    sections: ["hero", "treatments", "team", "hours-map", "cta", "footer"],
    features: ["online-booking", "cost-estimator", "emergency-page", "opening-hours", "multi-page"],
    conversion: "appointment-booking",
    framework: "HTML5 + Tailwind CSS + Vanilla JS",
    demoBrands: ["Grin Lane Dental", "Grin Lane"],
    demoShortBrands: ["Grin Lane"],
    demoCities: ["Boise’s North End", "Boise, ID 83702", "Boise, ID", "Boise"],
    demoAddresses: ["2150 W Juniper Lane, Suite 120<br>Boise, ID 83702", "2150 W Juniper Lane, Suite 120, Boise, ID 83702"],
    demoPhones: ["(208) 555-0147"],
    demoTelHrefs: ["tel:+12085550147"],
    demoEmails: ["hello@grinlanedental.example"],
    demoDisclaimers: ["A fictional practice: content is general information, not medical advice."],
  },
  {
    id: "dental-002",
    name: "Brightside Clinic",
    source: "freeframe",
    sourceDir: "clinic",
    category: "dental",
    niche: ["clinic", "medical", "doctor", "dentist", "healthcare", "chiropractor", "optician"],
    style: ["calm", "clinical", "accessible", "clean"],
    sections: ["hero", "services", "team", "patients", "appointments", "footer"],
    features: ["appointment-request", "accessible-nav", "multi-page"],
    conversion: "appointment-booking",
    framework: "HTML5 + Tailwind CSS + Vanilla JS",
    demoBrands: ["Brightside Dental", "Brightside"],
    demoShortBrands: ["Brightside"],
    demoCities: ["Portwell"],
    demoAddresses: [],
    demoPhones: ["(503) 555-0142"],
    demoTelHrefs: ["tel:+15035550142"],
    demoEmails: ["hello@brightside.example", "you@example.com"],
    demoDisclaimers: ["Placeholder content for a fictional practice; not medical advice."],
  },
  {
    id: "dental-003",
    name: "Ledgerock Therapy Clinic",
    source: "freeframe",
    sourceDir: "mend",
    category: "dental",
    niche: ["physical therapy", "physiotherapy", "physio", "rehab", "sports clinic", "osteopath", "chiropractor", "medical"],
    style: ["editorial", "clinical", "trustworthy"],
    sections: ["hero", "conditions", "treatments", "team", "booking", "footer"],
    features: ["symptom-guide", "appointment-booking", "multi-page"],
    conversion: "consultation-booking",
    framework: "HTML5 + Tailwind CSS + Vanilla JS",
    demoBrands: ["Ledgerock Physical Therapy", "Ledgerock"],
    demoShortBrands: ["Ledgerock"],
    demoCities: ["Billings, Montana", "Billings"],
    demoAddresses: [],
    demoPhones: ["(406) 555-0126"],
    demoTelHrefs: ["tel:+14065550126"],
    demoEmails: ["hello@ledgerockpt.example"],
    demoDisclaimers: [],
  },
  {
    id: "construction-001",
    name: "Keystone Design-Build",
    source: "freeframe",
    sourceDir: "keystone",
    category: "construction",
    niche: ["roofer", "roofing", "construction", "contractor", "builder", "remodeling", "renovation", "architect"],
    style: ["architectural", "bold", "industrial", "high-trust"],
    sections: ["topbar", "hero", "stats", "projects", "services", "estimator", "footer"],
    features: ["project-estimator", "portfolio-showcase", "multi-page"],
    conversion: "project-estimate",
    framework: "HTML5 + Tailwind CSS + Vanilla JS",
    demoBrands: ["Corbel Design-Build", "Corbel", "CORBEL"],
    demoShortBrands: ["Corbel", "CORBEL"],
    demoCities: ["southeast Wisconsin", "Milwaukee & Madison", "Milwaukee, Wisconsin", "Milwaukee"],
    demoAddresses: [],
    demoPhones: ["(414) 555-0187"],
    demoTelHrefs: ["tel:+14145550187"],
    demoEmails: ["hello@corbel.example"],
    demoDisclaimers: ["Demo template; all names and projects are fictional."],
  },
  {
    id: "restaurant-001",
    name: "Olive & Ember Bistro",
    source: "freeframe",
    sourceDir: "bistro",
    category: "restaurant",
    niche: ["restaurant", "bistro", "steakhouse", "wine bar", "dining", "grill", "mediterranean"],
    style: ["luxury", "dark", "editorial", "warm"],
    sections: ["hero", "story", "menu-preview", "events", "reservations", "footer"],
    features: ["table-reservations", "menu-pages", "hours-status", "multi-page"],
    conversion: "table-reservations",
    framework: "HTML5 + Tailwind CSS + Vanilla JS",
    demoBrands: ["Olive &amp; Ember", "Olive & Ember"],
    demoShortBrands: ["Olive & Ember"],
    demoCities: ["downtown Annapolis", "Annapolis"],
    demoAddresses: ["12 Harbor Street, Annapolis"],
    demoPhones: ["(410) 555-0120"],
    demoTelHrefs: ["tel:+14105550120"],
    demoEmails: ["hello@oliveandember.example", "you@example.com"],
    demoDisclaimers: [],
  },
  {
    id: "restaurant-002",
    name: "Bramble Bakery & Cafe",
    source: "freeframe",
    sourceDir: "crumb",
    category: "restaurant",
    niche: ["cafe", "coffee", "bakery", "pastry", "brunch", "patisserie", "tea room"],
    style: ["warm", "artisanal", "bright"],
    sections: ["hero", "menu", "bake-board", "pickup-order", "footer"],
    features: ["order-ahead-pickup", "cake-builder", "multi-page"],
    conversion: "pickup-orders",
    framework: "HTML5 + Tailwind CSS + Vanilla JS",
    demoBrands: ["Bramble &amp; Rye", "Bramble & Rye"],
    demoShortBrands: ["Bramble & Rye"],
    demoCities: ["Saratoga Springs"],
    demoAddresses: [],
    demoPhones: ["(518) 555-0129"],
    demoTelHrefs: ["tel:+15185550129"],
    demoEmails: ["hello@brambleandrye.example", "you@example.com"],
    demoDisclaimers: [],
  },
  {
    id: "restaurant-003",
    name: "Saffron Dining",
    source: "uwt",
    sourceDir: "saffron",
    category: "restaurant",
    niche: ["restaurant", "indian restaurant", "italian restaurant", "thai restaurant", "bistro", "cafe"],
    style: ["editorial", "elegant", "warm"],
    sections: ["hero", "tabbed-menu", "chef-story", "tasting", "reservations", "footer"],
    features: ["tabbed-menu", "reservation-form", "bundled-fonts"],
    conversion: "table-reservations",
    framework: "HTML5 + CSS3 + Vanilla JS",
    demoBrands: ["Saffron"],
    demoShortBrands: ["Saffron"],
    demoCities: ["Your City"],
    demoAddresses: ["21 Market Street, Your City"],
    demoPhones: ["(000) 000-0000"],
    demoTelHrefs: ["tel:+10000000000"],
    demoEmails: [],
    demoDisclaimers: [],
  },
  {
    id: "beauty-001",
    name: "Bloom Hair & Spa",
    source: "freeframe",
    sourceDir: "bloom",
    category: "beauty",
    niche: ["salon", "hair salon", "spa", "beauty", "nails", "facial", "aesthetics", "skin clinic"],
    style: ["quiet-luxury", "elegant", "editorial", "soft"],
    sections: ["hero", "stats", "services", "team", "gallery", "booking", "footer"],
    features: ["online-booking", "gift-cards", "gallery", "multi-page"],
    conversion: "appointment-booking",
    framework: "HTML5 + Tailwind CSS + Vanilla JS",
    demoBrands: ["Bloom Hair &amp; Spa", "Bloom Hair & Spa", "Bloom"],
    demoShortBrands: ["Bloom"],
    demoCities: ["Burns Court, Sarasota", "Sarasota"],
    demoAddresses: ["Burns Court, Sarasota"],
    demoPhones: ["(941) 555-0173"],
    demoTelHrefs: ["tel:+19415550173"],
    demoEmails: ["hello@bloomhairspa.example", "you@example.com"],
    demoDisclaimers: ["A fictional salon from a free Freeframe template."],
  },
  {
    id: "beauty-002",
    name: "Fade Barbershop",
    source: "freeframe",
    sourceDir: "fade",
    category: "beauty",
    niche: ["barber", "barbershop", "grooming", "haircut", "mens salon"],
    style: ["vintage-modern", "bold", "editorial"],
    sections: ["hero", "services", "barbers", "booking", "locations", "footer"],
    features: ["live-wait-times", "chair-booking", "multi-page"],
    conversion: "chair-booking",
    framework: "HTML5 + Tailwind CSS + Vanilla JS",
    demoBrands: ["Fade Bros. Barber Co.", "Fade Bros."],
    demoShortBrands: ["Fade Bros."],
    demoCities: ["Logan Square &amp; Pilsen, Chicago", "Logan Square", "Chicago"],
    demoAddresses: [],
    demoPhones: ["(773) 555-0142", "(312) 555-0187"],
    demoTelHrefs: ["tel:+17735550142", "tel:+13125550187"],
    demoEmails: ["you@example.com"],
    demoDisclaimers: ["A fictional barbershop from a free Freeframe template."],
  },
  {
    id: "real-estate-001",
    name: "Harbor & Hill Realty",
    source: "freeframe",
    sourceDir: "estate",
    category: "real-estate",
    niche: ["real estate", "realtor", "estate agent", "property", "lettings", "realty", "broker"],
    style: ["upscale", "editorial", "clean"],
    sections: ["hero", "featured-listings", "agents", "mortgage-calc", "sell", "footer"],
    features: ["searchable-listings", "mortgage-calculator", "agent-directory", "multi-page"],
    conversion: "property-viewing-and-valuation",
    framework: "HTML5 + Tailwind CSS + Vanilla JS",
    demoBrands: ["Harbor &amp; Hill Realty", "Harbor & Hill Realty", "Harbor &amp; Hill", "Harbor & Hill"],
    demoShortBrands: ["Harbor & Hill"],
    demoCities: ["Marlow Bay"],
    demoAddresses: [],
    demoPhones: ["(207) 555-0156"],
    demoTelHrefs: ["tel:+12075550156"],
    demoEmails: ["you@example.com"],
    demoDisclaimers: [],
  },
  {
    id: "real-estate-002",
    name: "Open House Realtor",
    source: "uwt",
    sourceDir: "open-house",
    category: "real-estate",
    niche: ["realtor", "real estate agent", "property advisor", "home sales"],
    style: ["boutique", "personal", "clean"],
    sections: ["hero", "listings", "about", "contact", "footer"],
    features: ["property-showcase", "contact-form", "bundled-fonts"],
    conversion: "buyer-seller-inquiry",
    framework: "HTML5 + CSS3",
    demoBrands: ["Taylor Brooks, Realtor", "Taylor Brooks"],
    demoShortBrands: ["Taylor Brooks"],
    demoCities: ["Your City"],
    demoAddresses: ["Your City"],
    demoPhones: ["(000) 000-0000"],
    demoTelHrefs: ["tel:+10000000000"],
    demoEmails: [],
    demoDisclaimers: [],
  },
  {
    id: "automotive-001",
    name: "Bellcrank Motor Works",
    source: "freeframe",
    sourceDir: "garage",
    category: "automotive",
    niche: ["auto repair", "mechanic", "garage", "car service", "mot", "tyres", "tires", "automotive", "detailing"],
    style: ["mechanical", "bold", "high-contrast"],
    sections: ["topbar", "hero", "services", "prices", "inspection", "reviews", "footer"],
    features: ["price-checker", "inspection-booking", "tap-to-call", "multi-page"],
    conversion: "service-booking",
    framework: "HTML5 + Tailwind CSS + Vanilla JS",
    demoBrands: ["Bellcrank Motor Works", "Bellcrank"],
    demoShortBrands: ["Bellcrank"],
    demoCities: ["Keene, New Hampshire", "Keene, NH 03431", "Keene, NH", "Keene"],
    demoAddresses: ["118 Mill Race Rd, Suite 4, Keene, NH 03431"],
    demoPhones: ["(603) 555-0164"],
    demoTelHrefs: ["tel:+16035550164"],
    demoEmails: ["workshop@bellcrank.example"],
    demoDisclaimers: ["A fictional auto repair shop from a free Freeframe template."],
  },
  {
    id: "fitness-001",
    name: "Keel Athletic Club",
    source: "freeframe",
    sourceDir: "fitness",
    category: "fitness",
    niche: ["gym", "fitness", "crossfit", "boxing", "athletic club", "personal trainer", "martial arts"],
    style: ["bold", "dark", "energetic"],
    sections: ["hero", "classes", "schedule", "trainers", "membership", "trial", "footer"],
    features: ["bookable-class-schedule", "free-trial-flow", "trainer-profiles", "multi-page"],
    conversion: "free-trial-signup",
    framework: "HTML5 + Tailwind CSS + Vanilla JS",
    demoBrands: ["Keel Athletic Club", "Keel Harbor", "Keel Northgate", "Keel"],
    demoShortBrands: ["Keel"],
    demoCities: [],
    demoAddresses: [],
    demoPhones: [],
    demoTelHrefs: [],
    demoEmails: ["you@example.com"],
    demoDisclaimers: [],
  },
  {
    id: "fitness-002",
    name: "Studio Fit Conditioning",
    source: "uwt",
    sourceDir: "studio-fit",
    category: "fitness",
    niche: ["pilates", "yoga", "fitness studio", "personal training", "conditioning", "wellness"],
    style: ["bright", "clean", "modern"],
    sections: ["hero", "programs", "coaches", "pricing", "contact", "footer"],
    features: ["class-overview", "membership-tiers", "bundled-fonts"],
    conversion: "trial-class-booking",
    framework: "HTML5 + CSS3 + Vanilla JS",
    demoBrands: ["Studio Fit"],
    demoShortBrands: ["Studio Fit"],
    demoCities: ["Your City"],
    demoAddresses: ["Your City"],
    demoPhones: ["(000) 000-0000"],
    demoTelHrefs: ["tel:+10000000000"],
    demoEmails: [],
    demoDisclaimers: [],
  },
  {
    id: "legal-001",
    name: "Counsel Law Practice",
    source: "freeframe",
    sourceDir: "counsel",
    category: "legal-accounting",
    niche: ["lawyer", "law firm", "attorney", "solicitor", "legal", "notary", "conveyancing"],
    style: ["refined", "authoritative", "trustworthy", "editorial"],
    sections: ["hero", "practice-areas", "attorneys", "results", "insights", "contact", "footer"],
    features: ["practice-area-pages", "consultation-booking", "multi-page"],
    conversion: "consultation-request",
    framework: "HTML5 + Tailwind CSS + Vanilla JS",
    demoBrands: ["Hartwell &amp; Sloane", "Hartwell & Sloane"],
    demoShortBrands: ["Hartwell & Sloane"],
    demoCities: ["Boston, Hartford &amp; Providence", "Boston, Hartford & Providence", "Boston"],
    demoAddresses: [],
    demoPhones: ["(617) 555-0142", "(860) 555-0187", "(401) 555-0119"],
    demoTelHrefs: ["tel:+16175550142", "tel:+18605550187", "tel:+14015550119"],
    demoEmails: [],
    demoDisclaimers: [],
  },
  {
    id: "accounting-001",
    name: "Accrue Accounting & Tax",
    source: "freeframe",
    sourceDir: "accrue",
    category: "legal-accounting",
    niche: ["accountant", "accounting", "cpa", "tax", "bookkeeping", "financial advisor", "audit"],
    style: ["editorial", "warm", "trustworthy"],
    sections: ["hero", "services", "fee-estimator", "deadlines", "team", "contact", "footer"],
    features: ["fee-estimator", "tax-deadline-calendar", "consultation-booking", "multi-page"],
    conversion: "consultation-booking",
    framework: "HTML5 + Tailwind CSS + Vanilla JS",
    demoBrands: ["Fernley Whitcomb CPAs", "Fernley Whitcomb"],
    demoShortBrands: ["Fernley Whitcomb"],
    demoCities: ["Chattanooga, Tennessee", "Chattanooga"],
    demoAddresses: [],
    demoPhones: ["(423) 555-0138"],
    demoTelHrefs: ["tel:+14235550138"],
    demoEmails: ["hello@fernleywhitcomb.example"],
    demoDisclaimers: [],
  },
  {
    id: "services-001",
    name: "Sterling Local Advisory",
    source: "uwt",
    sourceDir: "sterling",
    category: "services",
    niche: ["consultant", "professional services", "agency", "cleaning", "pest control", "locksmith", "general"],
    style: ["classic", "clean", "trustworthy"],
    sections: ["hero", "services", "about", "testimonials", "contact", "footer"],
    features: ["tap-to-call", "contact-form", "bundled-fonts"],
    conversion: "call-and-inquiry",
    framework: "HTML5 + CSS3 + Vanilla JS",
    demoBrands: ["Sterling and Hart", "Sterling & Hart"],
    demoShortBrands: ["Sterling & Hart"],
    demoCities: ["Your City"],
    demoAddresses: ["Your City"],
    demoPhones: ["(000) 000-0000"],
    demoTelHrefs: ["tel:+10000000000"],
    demoEmails: [],
    demoDisclaimers: [],
  },
  {
    id: "services-002",
    name: "Northwind Professional Services",
    source: "uwt",
    sourceDir: "northwind",
    category: "services",
    niche: ["advisory", "consultant", "business services", "it services", "agency", "photographer", "veterinarian"],
    style: ["modern", "crisp", "minimal"],
    sections: ["hero", "services", "approach", "contact", "footer"],
    features: ["contact-form", "service-cards", "bundled-fonts"],
    conversion: "consultation-request",
    framework: "HTML5 + CSS3 + Vanilla JS",
    demoBrands: ["Northwind Advisory", "Northwind"],
    demoShortBrands: ["Northwind"],
    demoCities: ["Your City"],
    demoAddresses: ["Your City"],
    demoPhones: [],
    demoTelHrefs: [],
    demoEmails: ["hello@example.com"],
    demoDisclaimers: [],
  },
];

function copyDirRecursive(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git" || entry.name === "package.json" || entry.name === "pnpm-lock.yaml") {
      continue;
    }
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function templatizeHtml(html: string, spec: CuratedSpec, isHome: boolean): string {
  let out = html;

  // 1. Replace demo emails
  for (const em of spec.demoEmails) {
    out = out.replace(new RegExp(`mailto:${escapeRegExp(em)}`, "gi"), "mailto:{{contactEmail}}");
    out = out.replace(new RegExp(escapeRegExp(em), "gi"), "{{contactEmail}}");
  }

  // 2. Replace demo tel: hrefs
  for (const tel of spec.demoTelHrefs) {
    out = out.replace(new RegExp(escapeRegExp(tel), "gi"), "tel:{{phoneHref}}");
  }

  // 3. Replace demo phone display strings
  for (const ph of spec.demoPhones) {
    out = out.replace(new RegExp(escapeRegExp(ph), "g"), "{{phoneDisplay}}");
  }

  // 4. Replace demo street addresses first (more specific than cities)
  for (const addr of spec.demoAddresses) {
    out = out.replace(new RegExp(escapeRegExp(addr), "g"), "{{address}}");
  }

  // 5. Replace demo cities
  for (const c of spec.demoCities) {
    out = out.replace(new RegExp(escapeRegExp(c), "g"), "{{city}}");
  }

  // 6. Replace demo fictional disclaimers
  for (const disc of spec.demoDisclaimers) {
    out = out.replace(new RegExp(escapeRegExp(disc), "g"), "Concept preview prepared for {{businessName}}.");
  }

  // 7. Replace demo brands (longer forms first, avoiding attribute/class corruption by matching visible/meta/title usage carefully)
  const sortedBrands = [...spec.demoBrands].sort((a, b) => b.length - a.length);
  for (const b of sortedBrands) {
    // Replace inside tags text or attribute values cleanly without touching CSS classes/filenames
    out = out.replace(new RegExp(`(content="|title="|alt="|>|\\s)${escapeRegExp(b)}(?="|\\s|<|&|,|\\.|—|-|:)`, "g"), "$1{{businessName}}");
  }

  // 8. On home page, inject a clean, responsive concept preview bar and dynamic data hooks
  if (isHome) {
    const bannerMarker = "<!-- MERIDIAN_CONCEPT_BANNER -->";
    if (!out.includes(bannerMarker)) {
      out = out.replace(
        /<body([^>]*)>/i,
        `<body$1>\n  ${bannerMarker}\n  {{{conceptBanner}}}`
      );
    }

    // Add real Google rating/reviews + real services showcase right before </main> or <footer
    const dataMarker = "<!-- MERIDIAN_REAL_BUSINESS_DATA -->";
    if (!out.includes(dataMarker)) {
      if (/<\/main>/i.test(out)) {
        out = out.replace(
          /<\/main>/i,
          `\n  ${dataMarker}\n  {{{realBusinessSection}}}\n  </main>`
        );
      } else if (/<footer/i.test(out)) {
        out = out.replace(
          /<footer/i,
          `\n  ${dataMarker}\n  {{{realBusinessSection}}}\n  <footer`
        );
      } else {
        out = out.replace(
          /<\/body>/i,
          `\n  ${dataMarker}\n  {{{realBusinessSection}}}\n  </body>`
        );
      }
    }
  }

  return out;
}

function main() {
  const root = process.cwd();
  const libRoot = path.join(root, "templates", "preview", "library");
  const regDir = path.join(root, "templates", "preview", "registry");
  fs.mkdirSync(libRoot, { recursive: true });
  fs.mkdirSync(regDir, { recursive: true });

  const registryEntries: Array<Record<string, unknown>> = [];

  for (const spec of SPECS) {
    const srcDir =
      spec.source === "freeframe"
        ? path.join(root, "data", "tmp-repos", "freeframe", spec.sourceDir)
        : path.join(root, "data", "tmp-repos", "ultimatewebtemplates", "templates", spec.sourceDir);

    if (!fs.existsSync(srcDir)) {
      throw new Error(`Missing source template directory: ${srcDir}`);
    }

    const destRel = `${spec.category}/${spec.id}`;
    const destDir = path.join(libRoot, spec.category, spec.id);
    if (fs.existsSync(destDir)) {
      fs.rmSync(destDir, { recursive: true, force: true });
    }
    copyDirRecursive(srcDir, destDir);

    // Templatize all HTML files in the destination bundle
    const htmlFiles = fs.readdirSync(destDir).filter((f) => f.endsWith(".html") && f !== "404.html" && f !== "START-HERE.html");
    for (const file of htmlFiles) {
      const fp = path.join(destDir, file);
      const raw = fs.readFileSync(fp, "utf-8");
      const compiled = templatizeHtml(raw, spec, file === "index.html");
      fs.writeFileSync(fp, compiled, "utf-8");
    }

    registryEntries.push({
      id: spec.id,
      name: spec.name,
      category: spec.category,
      niche: spec.niche,
      style: spec.style,
      path: `templates/preview/library/${destRel}`,
      pages: htmlFiles,
      sections: spec.sections,
      features: spec.features,
      conversion: spec.conversion,
      framework: spec.framework,
      screenshots: {
        desktop: `templates/preview/registry/thumbs/${spec.id}-desktop.webp`,
        mobile: `templates/preview/registry/thumbs/${spec.id}-mobile.webp`,
      },
      license: "MIT",
      sourceRepo: spec.source === "freeframe" ? "empeeryal/freeframe-templates" : "ultimatewebtemplates/free-website-templates",
      requiredFields: ["businessName", "city", "phoneDisplay", "phoneHref"],
      demoTokens: {
        brands: spec.demoBrands,
        phones: spec.demoPhones,
        emails: spec.demoEmails,
      },
    });
  }

  const registryPath = path.join(regDir, "templates.json");
  fs.writeFileSync(registryPath, JSON.stringify({ version: 1, count: registryEntries.length, templates: registryEntries }, null, 2) + "\n", "utf-8");
  console.log(`Curated ${registryEntries.length} templates into ${libRoot} and wrote ${registryPath}`);
}

main();
