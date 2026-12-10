import fs from "node:fs";
import { synthesizeWithKokoro } from "../src/pipeline/voiceover.js";

async function main() {
  const out = "./data/kokoro-test.wav";
  console.log("Loading Kokoro-82M local neural model (first run downloads ~86MB ONNX)...");
  const ok = await synthesizeWithKokoro(
    "Hi there, this is George from Meridian Voice Studio. Your website audit is ready.",
    out,
    "bm_george",
    1.0
  );
  const size = ok && fs.existsSync(out) ? fs.statSync(out).size : 0;
  console.log(JSON.stringify({ ok, size }));
  if (fs.existsSync(out)) fs.unlinkSync(out);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
