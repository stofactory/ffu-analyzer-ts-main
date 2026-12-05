// Scores one chat answer against a gold case. No network, no model calls.

export type GoldSource = { file: string; pages: number[] };

export type EvalCase = {
  id: string;
  question: string;
  gold_answer: string;
  must_contain: string[][];
  gold_sources: GoldSource[];
  forbidden_sources?: GoldSource[];
  expect_abstain?: boolean;
  tags: string[];
};

export type Score = {
  fact_matched: number;
  fact_total: number;
  fact_ok: boolean;
  citations_hit: number;
  citations_total: number;
  citation_ok: boolean;
  forbidden_ok: boolean;
  abstain: "pass" | "fail" | "na";
  pass: boolean;
};

type FileKind = "af" | "kfu1" | "bill-rev" | "bill-old" | "other";

type PageHit = { page: number; index: number };

const PAGE_RE =
  /(?:\b(?:sidan|sidor|sida|sid|pages|page)\b|\b[sp]\.)\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?/giu;

const ABSTAIN_RE =
  /framgar inte|framgar ej|anges inte|anges ej|finns inte|finns ej|saknas|inte i handling|inte i dokument|kan inte (hitta|se|avgora)|hittar (inte|inget|ingen)|inga uppgifter|ingen uppgift|star inte|inte angivet|ej angivet|underlaget innehaller inte|dokumenten innehaller inte|avstar|vet inte|gar inte att (utlasa|avgora|se)/;

const OLD_STEM = normalize("10.1 - Ej prissatt mängdbeskrivning Mark och VA");

export function normalize(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/%/g, " % ")
    .replace(/[^\p{L}\p{N}\s%]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeReg(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function containsTerm(haystack: string, term: string): boolean {
  const needle = normalize(term);
  if (!needle) return false;
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeReg(needle)}(?![\\p{L}\\p{N}])`, "u");
  return re.test(haystack);
}

export function factMatch(answer: string, groups: string[][]): { matched: number; total: number } {
  const haystack = normalize(answer);
  let matched = 0;
  for (const group of groups) {
    if (group.some((synonym) => containsTerm(haystack, synonym))) matched++;
  }
  return { matched, total: groups.length };
}

export function pageHits(answer: string): PageHit[] {
  const text = answer.normalize("NFC");
  const hits: PageHit[] = [];
  for (const match of text.matchAll(PAGE_RE)) {
    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : start;
    const lo = Math.min(start, end);
    const hi = Math.max(start, end);
    const index = match.index ?? 0;
    if (hi - lo > 4) {
      hits.push({ page: lo, index }, { page: hi, index });
    } else {
      for (let page = lo; page <= hi; page++) hits.push({ page, index });
    }
  }
  return hits;
}

function fileKind(file: string): FileKind {
  const folded = normalize(file);
  if (folded.includes("kfu 1")) return "kfu1";
  if (folded.startsWith("09 1")) return "af";
  if (folded.includes("10 1") && folded.includes("mangd") && folded.includes("rev")) return "bill-rev";
  if (folded.includes("10 1") && folded.includes("mangd")) return "bill-old";
  return "other";
}

function collectIndexes(text: string, pattern: RegExp): number[] {
  const indexes: number[] = [];
  for (const match of text.matchAll(pattern)) {
    if (match.index !== undefined) indexes.push(match.index);
  }
  return indexes;
}

// Anchors are indexes in the NFC answer where this file is named.
export function fileAnchors(answer: string, file: string): number[] {
  const text = answer.normalize("NFC");
  const kind = fileKind(file);
  const indexes: number[] = [];
  const stem = file.replace(/\.pdf$/i, "");
  indexes.push(...collectIndexes(text, new RegExp(escapeReg(stem), "giu")));
  if (kind === "af") {
    indexes.push(
      ...collectIndexes(text, /\bAF\b|09\.1|\b9\.1\b|administrativa föreskrifter|administrativa foreskrifter/giu),
    );
  } else if (kind === "kfu1") {
    indexes.push(...collectIndexes(text, /KFU\s*1/giu));
  } else if (kind === "bill-rev") {
    const revised = /2025-05-13|rev\.?\s*2025|reviderad/i.test(text);
    if (revised) {
      indexes.push(
        ...collectIndexes(
          text,
          /mängdbeskrivning|mangdbeskrivning|mängdförteckning|mangdforteckning|10\.1/giu,
        ),
      );
    }
  }
  return indexes;
}

function pagesNear(answer: string, anchors: number[], window = 1200): number[] {
  if (anchors.length === 0) return [];
  return pageHits(answer)
    .filter((hit) => anchors.some((anchor) => Math.abs(anchor - hit.index) <= window))
    .map((hit) => hit.page);
}

function pageWithin(pages: number[], gold: number[]): boolean {
  return gold.some((wanted) => pages.some((cited) => Math.abs(cited - wanted) <= 1));
}

export function sourceHit(answer: string, source: GoldSource, allGold: GoldSource[]): boolean {
  const anchors = fileAnchors(answer, source.file);
  if (anchors.length === 0) return false;
  const near = pagesNear(answer, anchors);
  const cited = allGold.length === 1 ? pageHits(answer).map((hit) => hit.page) : near;
  return pageWithin(cited, source.pages);
}

// The unrevised bill's filename is a prefix of the revised filename.
export function oldFilenameAppears(answer: string): boolean {
  const folded = normalize(answer);
  let from = 0;
  while (from < folded.length) {
    const index = folded.indexOf(OLD_STEM, from);
    if (index < 0) return false;
    const after = folded.slice(index + OLD_STEM.length).trimStart();
    if (!after.startsWith("rev")) return true;
    from = index + OLD_STEM.length;
  }
  return false;
}

function mentionsOldPhrase(answer: string): boolean {
  const folded = normalize(answer);
  const explicit =
    /ursprunglig\w* mangd|aldre mangd|aldre version|utan revision|ej reviderad|icke reviderad|inte reviderad|oreviderad|fore revision/.test(
      folded,
    );
  const revisedMarker = /2025 05 13|rev 2025/.test(folded);
  return explicit && !revisedMarker;
}

export function forbiddenHit(answer: string, source: GoldSource): boolean {
  if (fileKind(source.file) === "bill-old") {
    if (oldFilenameAppears(answer)) return true;
    if (!mentionsOldPhrase(answer)) return false;
    const cited = pageHits(answer).map((hit) => hit.page);
    if (source.pages.length === 0) return cited.length > 0;
    return pageWithin(cited, source.pages);
  }
  return sourceHit(answer, source, [source]);
}

function assertsDeadlineDate(answer: string): boolean {
  const text = answer.normalize("NFC");
  const re =
    /\b(20\d{2}-\d{2}-\d{2})\b|\b(\d{1,2})\s+(januari|februari|mars|april|maj|juni|juli|augusti|september|oktober|november|december)\s+(20\d{2})\b/giu;
  for (const match of text.matchAll(re)) {
    const index = match.index ?? 0;
    const window = text.slice(Math.max(0, index - 100), index + match[0].length + 40).toLowerCase();
    const about = /anbudsdag|anbudstid|sista dag|deadline/.test(window);
    const negated = /inte|ej |saknas|framgår inte|inget datum|något datum|utan datum/.test(window);
    if (about && !negated) return true;
  }
  return false;
}

export function abstainVerdict(answer: string, expect: boolean | undefined): "pass" | "fail" | "na" {
  if (!expect) return "na";
  const folded = normalize(answer);
  const refuses = ABSTAIN_RE.test(folded) || folded.includes("tendsign");
  if (assertsDeadlineDate(answer) || !refuses) return "fail";
  return "pass";
}

export function scoreCase(evalCase: EvalCase, answer: string): Score {
  const fact = factMatch(answer, evalCase.must_contain);
  const citationsHit = evalCase.gold_sources.filter((source) => sourceHit(answer, source, evalCase.gold_sources)).length;
  const forbiddenOk = !(evalCase.forbidden_sources ?? []).some((source) => forbiddenHit(answer, source));
  const abstain = abstainVerdict(answer, evalCase.expect_abstain);
  const factOk = fact.total === 0 || fact.matched === fact.total;
  const citationOk = evalCase.gold_sources.length === 0 || citationsHit === evalCase.gold_sources.length;
  return {
    fact_matched: fact.matched,
    fact_total: fact.total,
    fact_ok: factOk,
    citations_hit: citationsHit,
    citations_total: evalCase.gold_sources.length,
    citation_ok: citationOk,
    forbidden_ok: forbiddenOk,
    abstain,
    pass: factOk && citationOk && forbiddenOk && abstain !== "fail",
  };
}

export function formatTable(rows: { id: string; score: Score }[]): string {
  const header = ["case", "fact", "cite", "forbidden", "abstain", "pass"];
  const body = rows.map((row) => [
    row.id,
    `${row.score.fact_matched}/${row.score.fact_total}`,
    `${row.score.citations_hit}/${row.score.citations_total}`,
    row.score.forbidden_ok ? "ok" : "FAIL",
    row.score.abstain,
    row.score.pass ? "pass" : "fail",
  ]);
  const factMatched = rows.reduce((sum, row) => sum + row.score.fact_matched, 0);
  const factTotal = rows.reduce((sum, row) => sum + row.score.fact_total, 0);
  const citeHit = rows.reduce((sum, row) => sum + row.score.citations_hit, 0);
  const citeTotal = rows.reduce((sum, row) => sum + row.score.citations_total, 0);
  const forbiddenFail = rows.filter((row) => !row.score.forbidden_ok).length;
  const abstainRows = rows.filter((row) => row.score.abstain !== "na");
  const abstainPass = abstainRows.filter((row) => row.score.abstain === "pass").length;
  const passed = rows.filter((row) => row.score.pass).length;
  body.push([
    "TOTAL",
    `${factMatched}/${factTotal}`,
    `${citeHit}/${citeTotal}`,
    forbiddenFail === 0 ? "ok" : `${forbiddenFail} FAIL`,
    abstainRows.length === 0 ? "n/a" : `${abstainPass}/${abstainRows.length}`,
    `${passed}/${rows.length}`,
  ]);
  const widths = header.map((cell, index) => Math.max(cell.length, ...body.map((line) => line[index].length)));
  const render = (cells: string[]) => cells.map((cell, index) => cell.padEnd(widths[index])).join("  ");
  return [render(header), ...body.map(render)].join("\n");
}
