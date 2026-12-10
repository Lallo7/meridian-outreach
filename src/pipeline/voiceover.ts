import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { AuditCheckResult, LeadRecord, ProfileConfig } from "../types.js";

export interface StudioVoiceOption {
  id: string;
  name: string;
  accent: string;
  gender: "Male" | "Female";
  style: string;
}

export const STUDIO_VOICES: StudioVoiceOption[] = [
  { id: "bm_george", name: "George", accent: "British (UK)", gender: "Male", style: "Warm & Authoritative" },
  { id: "bm_daniel", name: "Daniel", accent: "British (UK)", gender: "Male", style: "Crisp & Modern" },
  { id: "bf_emma", name: "Emma", accent: "British (UK)", gender: "Female", style: "Clear & Friendly" },
  { id: "am_michael", name: "Michael", accent: "American (US)", gender: "Male", style: "Confident & Natural" },
  { id: "am_adam", name: "Adam", accent: "American (US)", gender: "Male", style: "Smooth Narrative" },
  { id: "af_heart", name: "Heart", accent: "American (US)", gender: "Female", style: "Ultra-Natural Studio" },
  { id: "af_bella", name: "Bella", accent: "American (US)", gender: "Female", style: "Warm & Engaging" },
];

type KokoroInstance = {
  generate: (
    text: string,
    options?: { voice?: string; speed?: number }
  ) => Promise<{ save: (filePath: string) => Promise<void> }>;
};

let cachedKokoro: KokoroInstance | null = null;
let kokoroLoadPromise: Promise<KokoroInstance | null> | null = null;

async function getKokoroModel(): Promise<KokoroInstance | null> {
  if (cachedKokoro) return cachedKokoro;
  if (kokoroLoadPromise) return kokoroLoadPromise;

  kokoroLoadPromise = (async () => {
    try {
      const mod = (await import("kokoro-js")) as {
        KokoroTTS: {
          from_pretrained: (
            modelId: string,
            opts: { dtype: string; device: string }
          ) => Promise<KokoroInstance>;
        };
      };
      cachedKokoro = await mod.KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", {
        dtype: "q8",
        device: "cpu",
      });
      return cachedKokoro;
    } catch {
      return null;
    } finally {
      kokoroLoadPromise = null;
    }
  })();

  return kokoroLoadPromise;
}

/**
 * Generates a natural ~45-60 second spoken script (approx 110-145 words)
 * reading the real audit findings in plain, conversational language.
 */
export function buildAuditVoiceScript(
  lead: LeadRecord,
  audit: AuditCheckResult,
  profile: ProfileConfig
): string {
  const issues = audit.topProblems
    .slice(0, 3)
    .map((p, idx) => `Number ${idx + 1}: ${p.title}. ${p.businessCost}`)
    .join(" ");

  const speedNote =
    audit.mobilePageSpeed !== null
      ? `On mobile, your site currently scores ${audit.mobilePageSpeed} out of 100.`
      : "When I tested the site on a phone screen, it took longer than expected to load cleanly.";

  return [
    `Hi ${lead.business_name} team, this is ${profile.senderName} from ${profile.businessName}.`,
    `I took a quick look at your website while reviewing local ${lead.niche} businesses in ${lead.city}, and put together this short visual audit for you.`,
    speedNote,
    issues || "A few small mobile and call-to-action improvements would make it much easier for local visitors to reach you.",
    `None of this requires starting from scratch. Fixing these few items makes it much easier for people on phones in ${lead.city} to tap and call you right away.`,
    `If you would like to walk through the exact fix list, reply to my email or use the 10-minute call button right below. Thanks for listening.`,
  ].join(" ");
}

async function synthesizeWithElevenLabs(script: string, outMp3: string): Promise<boolean> {
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
  if (!apiKey) return false;
  const voiceId = process.env.ELEVENLABS_VOICE_ID?.trim() || "21m00Tcm4TlvDq8ikWAM";

  try {
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
      method: "POST",
      headers: {
        "xi-api-key": apiKey,
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
      },
      body: JSON.stringify({
        text: script,
        model_id: "eleven_multilingual_v2",
      }),
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) return false;
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(outMp3, buf);
    return buf.length > 1000;
  } catch {
    return false;
  }
}

export async function synthesizeWithKokoro(
  script: string,
  outWav: string,
  voiceId = "bm_george",
  speed = 1.0
): Promise<boolean> {
  const validVoice = STUDIO_VOICES.some((v) => v.id === voiceId) ? voiceId : "bm_george";
  fs.mkdirSync(path.dirname(outWav), { recursive: true });
  const scriptFile = path.join(path.dirname(outWav), `.kokoro-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.txt`);
  fs.writeFileSync(scriptFile, script, "utf-8");

  const workerPath = path.resolve(process.cwd(), "src", "pipeline", "kokoro-worker.ts");
  const tsxCli = path.resolve(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs");

  try {
    const ok = await new Promise<boolean>((resolve) => {
      const child = spawn(process.execPath, [tsxCli, workerPath, scriptFile, outWav, validVoice, String(speed)], {
        stdio: "ignore",
        shell: false,
      });
      const timer = setTimeout(() => {
        child.kill();
        resolve(false);
      }, 150000);
      child.on("close", (code) => {
        clearTimeout(timer);
        resolve(code === 0 && fs.existsSync(outWav) && fs.statSync(outWav).size > 2000);
      });
      child.on("error", () => {
        clearTimeout(timer);
        resolve(false);
      });
    });
    return ok;
  } finally {
    if (fs.existsSync(scriptFile)) fs.unlinkSync(scriptFile);
  }
}

/**
 * 100% local offline Windows SpeechSynthesizer fallback -> WAV.
 */
export function synthesizeWithWindowsTts(
  script: string,
  outWav: string,
  preferredVoice = "Microsoft David Desktop"
): boolean {
  if (process.platform !== "win32") return false;
  fs.mkdirSync(path.dirname(outWav), { recursive: true });
  const scriptFile = path.join(path.dirname(outWav), ".tts-script.txt");
  fs.writeFileSync(scriptFile, script, "utf-8");

  const ps = [
    "Add-Type -AssemblyName System.Speech;",
    "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;",
    `$voices = $s.GetInstalledVoices() | ForEach-Object { $_.VoiceInfo.Name };`,
    `if ($voices -contains '${preferredVoice.replace(/'/g, "''")}') { $s.SelectVoice('${preferredVoice.replace(/'/g, "''")}'); }`,
    "$s.Rate = 0;",
    `$s.SetOutputToWaveFile('${outWav.replace(/'/g, "''")}');`,
    `$text = Get-Content -Raw -Encoding UTF8 '${scriptFile.replace(/'/g, "''")}';`,
    "$s.Speak($text);",
    "$s.Dispose();",
  ].join(" ");

  try {
    execFileSync("powershell.exe", ["-NoProfile", "-Command", ps], {
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 30000,
    });
    return fs.existsSync(outWav) && fs.statSync(outWav).size > 2000;
  } catch {
    return false;
  } finally {
    if (fs.existsSync(scriptFile)) fs.unlinkSync(scriptFile);
  }
}

export async function synthesizeStudioVoice(params: {
  script: string;
  outDir: string;
  baseName?: string;
  voiceId?: string;
  speed?: number;
  preferOfflineFast?: boolean;
}): Promise<{
  generated: boolean;
  provider: "elevenlabs" | "kokoro-neural" | "windows-tts" | "none";
  fileName: string | null;
}> {
  const baseName = params.baseName || "audit";
  fs.mkdirSync(params.outDir, { recursive: true });

  if (process.env.ELEVENLABS_API_KEY?.trim()) {
    const mp3Path = path.join(params.outDir, `${baseName}.mp3`);
    if (await synthesizeWithElevenLabs(params.script, mp3Path)) {
      return { generated: true, provider: "elevenlabs", fileName: `${baseName}.mp3` };
    }
  }

  if (!params.preferOfflineFast) {
    const wavPath = path.join(params.outDir, `${baseName}.wav`);
    if (await synthesizeWithKokoro(params.script, wavPath, params.voiceId || "bm_george", params.speed ?? 1.0)) {
      return { generated: true, provider: "kokoro-neural", fileName: `${baseName}.wav` };
    }
  }

  const fallbackWav = path.join(params.outDir, `${baseName}.wav`);
  if (synthesizeWithWindowsTts(params.script, fallbackWav)) {
    return { generated: true, provider: "windows-tts", fileName: `${baseName}.wav` };
  }

  return { generated: false, provider: "none", fileName: null };
}

export async function generateVoiceoverAudio(
  lead: LeadRecord,
  audit: AuditCheckResult,
  profile: ProfileConfig,
  outDir: string
): Promise<{
  generated: boolean;
  provider: "elevenlabs" | "kokoro-neural" | "windows-tts" | "none";
  fileName: string | null;
  script: string;
}> {
  const script = buildAuditVoiceScript(lead, audit, profile);
  const res = await synthesizeStudioVoice({
    script,
    outDir,
    baseName: "audit",
    voiceId: profile.ttsVoice || "bm_george",
    speed: 1.0,
    preferOfflineFast: process.env.FAST_TEST_TTS === "true",
  });
  return { ...res, script };
}
