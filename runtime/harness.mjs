import { DeepSeekHarness } from "@deepseek-ai/dsh-sdk-client";
import { resolve } from "node:path";
import { mkdirSync } from "node:fs";
export async function harness(c, system, message) {
  const root = resolve("data/work");
  mkdirSync(root, { recursive: true });
  const h = new DeepSeekHarness({
    profile: "sdk-minimal",
    dshHome: resolve("data/dsh"),
    cwd: root,
    processCwd: root,
    patches: [resolve("runtime/aipm.yml")],
    model: c.model,
    env: {
      HOME: process.env.HOME,
      PATH: process.env.PATH,
      DEEPSEEK_API_KEY: c.key,
      DEEPSEEK_BASE_URL: c.url,
      DSH_SYSTEM_PROMPT: system,
    },
    requestTimeoutMs: 110000,
    initializeTimeoutMs: 25000,
  });
  try {
    if (message === undefined) {
      await h.start();
      return "ready";
    }
    const r = await h.run(message);
    if (!r.finalResponse || /error|fail|cancel/.test(r.finishReason))
      throw Error("Harness 未能生成回答，请检查 DeepSeek 接口和模型。");
    return r.finalResponse;
  } finally {
    await h.close();
  }
}
