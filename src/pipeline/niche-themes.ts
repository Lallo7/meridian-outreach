export interface NicheTheme {
  key: string;
  accent: string;
  accentDark: string;
  accentSoft: string;
  heroBg: string;
  heroImage: string;
  eyebrow: string;
  heroSub: (business: string, city: string) => string;
  defaultServices: Array<{ title: string; desc: string }>;
  quoteOptions: string[];
  faqs: Array<{ q: string; a: string }>;
}

const THEMES: Record<string, NicheTheme> = {
  plumber: {
    key: "plumber",
    accent: "#0284c7",
    accentDark: "#0369a1",
    accentSoft: "#e0f2fe",
    heroBg: "#0c1929",
    heroImage: "https://images.unsplash.com/photo-1585704032915-c3400ca199e7?auto=format&fit=crop&w=1400&q=80",
    eyebrow: "Licensed Local Plumbing & Heating",
    heroSub: (b, c) =>
      `Fast response, upfront pricing, and tidy workmanship across ${c}. Call ${b} directly or request a 60-second callback below.`,
    defaultServices: [
      { title: "Emergency Leak & Pipe Repair", desc: "Rapid fault finding and durable repairs to stop water damage fast." },
      { title: "Boiler Servicing & Heating", desc: "Annual servicing, diagnostics, radiator balancing, and full installations." },
      { title: "Bathroom & Kitchen Plumbing", desc: "Taps, toilets, showers, drainage, and fixture upgrades fitted cleanly." },
    ],
    quoteOptions: ["Emergency Leak", "Boiler / Heating Issue", "Drain / Pipe Blockage", "Bathroom / Kitchen Install"],
    faqs: [
      { q: "How quickly can you attend an urgent leak?", a: "We prioritize urgent local callouts and give you a clear arrival window when you call." },
      { q: "Do you provide upfront estimates before starting work?", a: "Yes — we explain the issue in plain language and confirm pricing before any work begins." },
      { q: "Are parts and workmanship guaranteed?", a: "Every repair and installation is backed by our local workmanship guarantee." },
    ],
  },
  roofer: {
    key: "roofer",
    accent: "#d97706",
    accentDark: "#b45309",
    accentSoft: "#fef3c7",
    heroBg: "#1c1917",
    heroImage: "https://images.unsplash.com/photo-1632759145351-1d592919f522?auto=format&fit=crop&w=1400&q=80",
    eyebrow: "Trusted Local Roofing Specialists",
    heroSub: (b, c) =>
      `Weatherproof roof repairs, flat roofing, and full replacements across ${c}. Request a free roof inspection from ${b} today.`,
    defaultServices: [
      { title: "Roof Leak & Storm Repairs", desc: "Slipped tiles, ridge repointing, flashing repairs, and emergency weatherproofing." },
      { title: "Flat & Pitched Roofing", desc: "Long-life EPDM, GRP fiberglass, slate, and clay tile installations." },
      { title: "Guttering, Fascias & Soffits", desc: "Clean drainage upgrades that protect your walls and roofline year-round." },
    ],
    quoteOptions: ["Roof Leak / Missing Tiles", "Flat Roof Repair", "Full Roof Replacement", "Guttering & Roofline"],
    faqs: [
      { q: "Do you offer free roof inspections and written quotes?", a: "Yes — we inspect the roofline, share clear photos of what we find, and provide a written estimate." },
      { q: "Can you repair a small leak without replacing the whole roof?", a: "Absolutely. We always recommend targeted repairs first whenever the main roof structure is sound." },
      { q: "Is your roofing work guaranteed?", a: "All repairs and new roof installations come with full written workmanship guarantees." },
    ],
  },
  dentist: {
    key: "dentist",
    accent: "#0d9488",
    accentDark: "#0f766e",
    accentSoft: "#ccfbf1",
    heroBg: "#042f2e",
    heroImage: "https://images.unsplash.com/photo-1629909613654-28e377c37b09?auto=format&fit=crop&w=1400&q=80",
    eyebrow: "Gentle Modern Dental Care",
    heroSub: (b, c) =>
      `Calm, patient-first checkups, hygiene, and cosmetic dentistry in ${c}. Book your appointment with ${b} in seconds.`,
    defaultServices: [
      { title: "Routine Checkups & Hygiene", desc: "Thorough exams, gentle cleanings, and preventative care for the whole family." },
      { title: "Cosmetic & Teeth Whitening", desc: "Natural-looking whitening, composite bonding, and smile alignments." },
      { title: "Same-Day Emergency Care", desc: "Fast relief for toothache, broken teeth, or urgent dental discomfort." },
    ],
    quoteOptions: ["New Patient Checkup", "Hygienist Cleaning", "Emergency Toothache", "Whitening / Cosmetic Consult"],
    faqs: [
      { q: "Are you accepting new patients?", a: "Yes — new patients are welcome and we offer flexible weekday appointment slots." },
      { q: "Do you help nervous patients?", a: "Our team takes extra time to explain every step gently so visits stay calm and comfortable." },
      { q: "Can I be seen quickly for dental pain?", a: "We reserve daily slots for urgent dental issues — call us directly for the earliest opening." },
    ],
  },
  salon: {
    key: "salon",
    accent: "#be185d",
    accentDark: "#9d174d",
    accentSoft: "#fce7f3",
    heroBg: "#1f1221",
    heroImage: "https://images.unsplash.com/photo-1560066984-138dadb4c035?auto=format&fit=crop&w=1400&q=80",
    eyebrow: "Local Hair & Beauty Studio",
    heroSub: (b, c) =>
      `Tailored cuts, colour, and styling in the heart of ${c}. Reserve your chair at ${b} directly.`,
    defaultServices: [
      { title: "Precision Cuts & Styling", desc: "Bespoke cuts and blow-dries shaped around your natural texture." },
      { title: "Colour, Balayage & Gloss", desc: "Rich, low-maintenance colour using salon-grade conditioning treatments." },
      { title: "Treatments & Occasion Hair", desc: "Restorative treatments and polished styling for weddings and events." },
    ],
    quoteOptions: ["Cut & Blow-Dry", "Colour / Balayage", "Express Styling", "Consultation"],
    faqs: [
      { q: "How do I book an appointment?", a: "Tap the call button or send a quick request below and we'll confirm your preferred time." },
      { q: "Do you offer colour consultations?", a: "Yes — we love matching tones and hair health goals before any colour appointment." },
      { q: "What is your cancellation policy?", a: "Just give us 24 hours' notice if you need to reschedule your visit." },
    ],
  },
  default: {
    key: "default",
    accent: "#2563eb",
    accentDark: "#1d4ed8",
    accentSoft: "#dbeafe",
    heroBg: "#0f172a",
    heroImage: "https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=1400&q=80",
    eyebrow: "Trusted Local Specialists",
    heroSub: (b, c) =>
      `Dependable local service, clear communication, and 5-star care across ${c}. Contact ${b} directly or request a quick estimate.`,
    defaultServices: [
      { title: "Core Local Services", desc: "High-standard work delivered on time with transparent pricing." },
      { title: "Fast Quotes & Consultations", desc: "Clear, no-obligation estimates tailored to your exact needs." },
      { title: "Guaranteed Workmanship", desc: "Backed by local reputation and real customer reviews." },
    ],
    quoteOptions: ["General Enquiry", "Request a Free Quote", "Urgent Assistance", "Book a Consultation"],
    faqs: [
      { q: "How do I get a quote?", a: "Use the quick estimator below or tap to call us directly for a straightforward estimate." },
      { q: "Which areas do you cover?", a: "We serve customers locally and across surrounding neighbourhoods." },
      { q: "Why choose a local independent business?", a: "You speak directly with the team doing the work — faster response and personal accountability." },
    ],
  },
};

export function pickNicheTheme(niche: string): NicheTheme {
  const n = niche.toLowerCase();
  if (/(plumb|heat|boiler|hvac|drain|gas)/.test(n)) return THEMES.plumber!;
  if (/(roof|gutter|build|construct|mason|landscape|paving)/.test(n)) return THEMES.roofer!;
  if (/(dent|clinic|chiro|physio|vet|optici|med)/.test(n)) return THEMES.dentist!;
  if (/(salon|barber|hair|beauty|spa|nail|brow)/.test(n)) return THEMES.salon!;
  return THEMES.default!;
}
