import fs from "node:fs";
import path from "node:path";

/**
 * Standalone child-process worker for Kokoro-82M ONNX synthesis so CPU-heavy
 * neural audio generation NEVER blocks the Meridian dashboard HTTP event loop.
 * Usage: tsx src/pipeline/kokoro-worker.ts <scriptFile> <outWav> <voiceId> <speed>
 */
async function main() {
  const [, , scriptFile, outWav, voiceId = "bm_george", speedArg = "1.0"] = process.argv;
  if (!scriptFile || !outWav) {
    console.error("Missing arguments: <scriptFile> <outWav> [voiceId] [speed]");
    process.exit(1);
  }
  const script = fs.readFileSync(scriptFile, "utf-8").trim();
  const speed = Number(speedArg) || 1.0;

  const { KokoroTTS } = (await import("kokoro-js")) as {
    KokoroTTS: {
      from_pretrained: (
        modelId: string,
        opts: { dtype: string; device: string }
      ) => Promise<{
        generate: (text: string, opts?: { voice?: string; speed?: number }) => Promise<{ save: (p: string) => Promise<void> }>;
      }>;
    };
  };

  const tts = await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", {
    dtype: "q8",
    device: "cpu",
  });
  fs.mkdirSync(path.dirname(outWav), { recursive: true });
  const audio = await tts.generate(script, { voice: voiceId, speed });
  await audio.save(outWav);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
