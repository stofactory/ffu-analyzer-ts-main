// Runs eval/cases.json against the public chat action the UI calls.
// `npm run eval` does not call an LLM judge. `--judge` is a separate pass
// and refuses to start unless OPENAI_API_KEY is set, before any chat call.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api.js";
import { formatTable, scoreCase, type EvalCase, type Score } from "./score.ts";

const LIVE_URL = "https://decisive-chickadee-919.eu-west-1.convex.cloud";
const CITE_SUFFIX = " Svara kort. Ange källa med fil och sida.";

type Row = {
  id: string;
  question: string;
  sent: string;
  answer: string;
  score: Score;
  duration_ms: number;
  error?: string;
  judge_pass?: boolean;
};

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function argFlag(name: string): boolean {
  return process.argv.slice(2).includes(name);
}

function usage(): void {
  console.error("Usage: npm run eval [-- --judge]");
  console.error("Set CONVEX_URL to override the live deployment. --judge needs OPENAI_API_KEY.");
}

async function judgeAnswer(evalCase: EvalCase, answer: string): Promise<{ pass: boolean; reason: string }> {
  const { default: OpenAI } = await import("openai");
  const client = new OpenAI();
  const response = await client.chat.completions.create({
    model: "gpt-5.4",
    messages: [
      {
        role: "system",
        content:
          "You grade one Swedish tender-document answer. Reply with JSON {\"pass\": boolean, \"reason\": string}. Pass only when the answer states the gold facts and does not invent a conflicting tender fact. Do not add facts of your own.",
      },
      {
        role: "user",
        content: JSON.stringify({
          question: evalCase.question,
          gold_answer: evalCase.gold_answer,
          expect_abstain: evalCase.expect_abstain ?? false,
          answer,
        }),
      },
    ],
  });
  const text = response.choices[0]?.message?.content ?? "";
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) return { pass: false, reason: "judge returned no JSON" };
  const parsed = JSON.parse(text.slice(start, end + 1)) as { pass?: boolean; reason?: string };
  return { pass: parsed.pass === true, reason: parsed.reason ?? "" };
}

async function main(): Promise<void> {
  const extra = process.argv.slice(2).filter((arg) => arg !== "--judge");
  if (extra.length > 0) {
    usage();
    process.exit(1);
  }
  const judge = argFlag("--judge");
  if (judge && !process.env.OPENAI_API_KEY) {
    console.error("eval: --judge needs OPENAI_API_KEY. No chat calls were made.");
    process.exit(1);
  }

  const url = process.env.CONVEX_URL || LIVE_URL;
  const cases = JSON.parse(await readFile(path.join(root, "eval/cases.json"), "utf8")) as EvalCase[];
  if (!Array.isArray(cases) || cases.length < 10 || cases.length > 15) {
    throw new Error(`eval/cases.json must hold 10–15 cases, found ${cases.length}`);
  }

  const client = new ConvexHttpClient(url, { logger: false });
  const docs = (await client.query(api.documents.list, {})) as { filename: string }[];
  console.error(`documents: ${docs.length} at ${url}`);
  if (docs.length === 0) {
    throw new Error("The deployment has no documents. Refusing to spend chat calls.");
  }

  const rows: Row[] = [];
  let judgeCalls = 0;
  for (const evalCase of cases) {
    const sent = evalCase.question + CITE_SUFFIX;
    const started = Date.now();
    let answer = "";
    let error: string | undefined;
    try {
      const result: unknown = await client.action(api.ffu.chat, { message: sent, history: [] });
      if (typeof result === "string") answer = result;
      else if (result && typeof result === "object" && "answer" in result && typeof result.answer === "string") answer = result.answer;
      else throw new Error(`ffu.chat returned ${typeof result}`);
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught);
      answer = error;
    }
    const score = scoreCase(evalCase, answer);
    let judgePass: boolean | undefined;
    if (judge && !error) {
      const verdict = await judgeAnswer(evalCase, answer);
      judgeCalls++;
      judgePass = verdict.pass;
    }
    const row: Row = {
      id: evalCase.id,
      question: evalCase.question,
      sent,
      answer,
      score,
      duration_ms: Date.now() - started,
      ...(error ? { error } : {}),
      ...(judgePass === undefined ? {} : { judge_pass: judgePass }),
    };
    rows.push(row);
    console.error(`${evalCase.id} ${score.pass ? "pass" : "fail"} ${row.duration_ms}ms`);
  }

  const table = formatTable(rows.map((row) => ({ id: row.id, score: row.score })));
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outDir = path.join(root, "eval/results");
  await mkdir(outDir, { recursive: true });
  const outPath = path.join(outDir, `${stamp}.json`);
  // The OpenAI SDK throws this in the constructor, before chat.completions.create.
  const credentialFailure = rows.length > 0 && rows.every((row) => row.answer.includes("Missing credentials."));
  const chatCompletionCalls = credentialFailure ? 0 : null;
  const chatCompletionNote = credentialFailure
    ? "Every ffu.chat result was the OpenAI constructor error for a missing API key. That error is thrown before chat.completions.create, so this run made 0 completion calls."
    : "ffu.chat returns { answer, citations }. The scored text is answer. Each action calls chat.completions.create once per tool round, then once more for the JSON answer. That count is not in the response. judge_openai_calls counts only the optional --judge pass.";
  const payload = {
    measured_at: new Date().toISOString(),
    convex_url: url,
    judge,
    document_count: docs.length,
    convex_chat_actions: rows.length,
    judge_openai_calls: judgeCalls,
    chat_completion_calls: chatCompletionCalls,
    chat_completion_calls_note: chatCompletionNote,
    cases: rows,
  };
  await writeFile(outPath, JSON.stringify(payload, null, 2));
  console.log(table);
  console.log("");
  console.log(`chat actions: ${rows.length}`);
  console.log(`judge OpenAI calls: ${judgeCalls}`);
  console.log(
    chatCompletionCalls === null
      ? "chat completion calls inside ffu.chat: not returned by the action"
      : `chat completion calls inside ffu.chat: ${chatCompletionCalls}`,
  );
  console.log(`results: ${path.relative(root, outPath)}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
