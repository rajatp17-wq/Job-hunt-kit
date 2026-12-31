#!/usr/bin/env node

// src/cli.ts
import { execFileSync } from "node:child_process";
import { readFileSync as readFileSync2 } from "node:fs";
import { resolve as resolve2 } from "node:path";

// src/config.ts
var LEVELS = ["intern", "junior", "mid", "senior", "lead", "director", "executive"];
var DEFAULT_RULES = {
  profile: "",
  guidance: "",
  titles: [],
  excludeTitles: [],
  keywords: [],
  seniority: [],
  seniorityFlexible: true,
  locations: [],
  flexibleLocations: [],
  remote: "any",
  remoteFrom: [],
  excludeCompanies: [],
  excludeKeywords: [],
  minPay: null,
  workAuth: null,
  boards: [],
  useDirectory: true,
  boardsPerDay: 20,
  strongScore: 80,
  okayScore: 60,
  scoringNotes: "",
  maxStrong: 10,
  minBriefing: 5,
  maxWorthALook: 2,
  locationAliases: [],
  seniorityWords: [],
  languages: [],
  maxPerCompany: 2
};
var DEFAULT_SETTINGS = {
  hour: 8,
  timeZone: "UTC",
  shadow: true,
  notify: "email",
  workspaceUrl: "",
  forwarders: [],
  includeTrash: false,
  agentSync: false,
  sharedDefaults: true,
  tracker: null
};
var b = (kind, slug, company, tags) => ({ kind, slug, company, tags: tags.split(" ") });
var DIRECTORY = [
  b("greenhouse", "stripe", "Stripe", "payments fintech"),
  b("greenhouse", "airbnb", "Airbnb", "travel marketplace"),
  b("greenhouse", "figma", "Figma", "design saas"),
  b("greenhouse", "gitlab", "GitLab", "devtools saas remote"),
  b("greenhouse", "monzo", "Monzo", "fintech banking"),
  b("greenhouse", "n26", "N26", "fintech banking"),
  b("greenhouse", "ebanx", "EBANX", "payments fintech"),
  b("greenhouse", "xendit", "Xendit", "payments fintech"),
  b("greenhouse", "thunes", "Thunes", "payments fintech"),
  b("greenhouse", "ebury", "Ebury", "payments fintech"),
  b("greenhouse", "careem", "Careem", "marketplace fintech"),
  b("greenhouse", "razorpaysoftwareprivatelimited", "Razorpay", "payments fintech"),
  b("greenhouse", "groww", "Groww", "fintech"),
  b("lever", "nium", "Nium", "payments fintech"),
  b("lever", "meesho", "Meesho", "ecommerce marketplace"),
  b("lever", "zeta", "Zeta", "fintech banking"),
  b("lever", "swile", "Swile", "fintech"),
  b("lever", "palantir", "Palantir", "data ai"),
  b("ashby", "airwallex", "Airwallex", "payments fintech"),
  b("ashby", "checkout.com", "Checkout.com", "payments fintech"),
  b("ashby", "ramp", "Ramp", "fintech ai"),
  b("ashby", "plaid", "Plaid", "fintech payments"),
  b("ashby", "qonto", "Qonto", "fintech banking"),
  b("ashby", "notion", "Notion", "saas ai"),
  b("ashby", "linear", "Linear", "devtools saas")
];
var LIMITS = { boardsPerDay: [0, 300], strongScore: [50, 100], okayScore: [30, 95], maxStrong: [1, 20], minBriefing: [0, 15], maxWorthALook: [0, 5], maxPerCompany: [0, 20] };
var pair = (s) => {
  const [a, b2, c] = s.split("=").map((x) => x.trim().toLowerCase());
  return a && b2 && c === void 0 ? [a, b2] : null;
};
var fail = (m) => {
  throw new Error("Invalid config: " + m);
};
var str = (v, k, max = 200) => typeof v === "string" && v.length <= max ? v.trim() : fail(k);
var list = (v, k, max = 150) => Array.isArray(v) && v.length <= max ? v.map((x) => str(x, k)).filter(Boolean) : fail(k);
var bool = (v, k) => typeof v === "boolean" ? v : fail(k);
var num = (v, k, lo, hi) => typeof v === "number" && isFinite(v) && v >= lo && v <= hi ? v : fail(`${k} must be ${lo}-${hi}`);
var oneOf = (v, k, opts) => opts.indexOf(v) >= 0 ? v : fail(`${k} must be one of ${opts.join(", ")}`);
function parseBoard(x) {
  const slug = str(x?.slug, "board slug", 80);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(slug)) fail("board slug " + slug);
  return { kind: oneOf(x.kind, "board kind", ["greenhouse", "lever", "ashby"]), slug, company: str(x.company || slug, "company"), eu: x.eu === true };
}
function parseRules(input, base = DEFAULT_RULES) {
  if (!input || typeof input !== "object" || Array.isArray(input)) fail("rules must be an object");
  const r = { ...base };
  for (const k of Object.keys(input)) {
    const v = input[k];
    if (!Object.prototype.hasOwnProperty.call(DEFAULT_RULES, k)) fail("unknown rule " + k);
    const d = DEFAULT_RULES[k];
    if (k === "boards") {
      if (!Array.isArray(v) || v.length > 100) fail("boards");
      r.boards = v.map(parseBoard);
    } else if (k === "minPay") {
      r.minPay = v === null ? null : {
        amount: num(v?.amount, "minPay.amount", 1, 1e9),
        currency: str(v.currency, "currency", 3).toUpperCase(),
        period: oneOf(v.period, "period", ["year", "month"]),
        flexible: v.flexible !== false,
        margin: num(v.margin ?? 0.15, "margin", 0, 0.5)
      };
    } else if (k === "workAuth") r.workAuth = v === null ? null : list(v, k);
    else if (k === "remote") r.remote = oneOf(v, k, ["any", "from", "none"]);
    else if (LIMITS[k]) r[k] = Math.round(num(v, k, LIMITS[k][0], LIMITS[k][1]));
    else if (k === "scoringNotes") r[k] = str(v, k, 1e3);
    else if (Array.isArray(d)) r[k] = list(v, k);
    else if (typeof d === "boolean") r[k] = bool(v, k);
    else r[k] = str(v, k, 2500);
  }
  r.seniority = r.seniority.map((s) => oneOf(s.toLowerCase(), "seniority", LEVELS));
  if (!r.titles.length) fail("add at least one title");
  if (r.okayScore >= r.strongScore) fail("okayScore must be below strongScore");
  for (const a of r.locationAliases) if (!pair(a)) fail('locationAliases entries look like "alias=place"');
  for (const a of r.seniorityWords) if (!pair(a) || LEVELS.indexOf(pair(a)[1]) < 0) fail('seniorityWords entries look like "word=level"');
  return r;
}
function parseSettings(input, base) {
  const s = { ...base };
  for (const k of Object.keys(input || {})) {
    const v = input[k];
    if (k === "hour") s.hour = Math.floor(num(v, k, 0, 23));
    else if (k === "timeZone") {
      s.timeZone = /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(str(v, k, 60)) ? v : fail(k);
    } else if (k === "notify") s.notify = oneOf(v, k, ["email", "none"]);
    else if (k === "workspaceUrl") s.workspaceUrl = v && !/^https:\/\/[^\s"'<>]+$/.test(v) ? fail(k) : str(v, k, 500);
    else if (k === "forwarders") s.forwarders = list(v, k, 5).map((e) => /^[\w.+-]+@[\w.-]+\.\w+$/.test(e) ? e.toLowerCase() : fail("forwarder email"));
    else if (k === "includeTrash" || k === "agentSync" || k === "sharedDefaults") s[k] = bool(v, k);
    else fail("unknown setting " + k);
  }
  return s;
}

// src/prefs.ts
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
var real = (p) => existsSync(p) || dirname(p) === p ? realpathSync(p) : join(real(dirname(p)), basename(p));
var inside = (root, p) => {
  const r = relative(root, p);
  return r === "" || r !== ".." && !r.startsWith(".." + sep) && !isAbsolute(r);
};
function dataDir(env = process.env, repo = resolve(dirname(fileURLToPath(import.meta.url)), ".."), store = "/cursor/stores/self") {
  const dir = real(resolve((env.JOBKIT_DATA || (existsSync(store) ? join(store, "job-kit-data") : join(homedir(), ".job-kit"))).replace(/^~(?=$|[\\/])/, homedir())));
  let root = real(repo);
  for (let p = root; ; p = dirname(p)) {
    if (existsSync(join(p, ".git"))) {
      root = p;
      break;
    }
    if (dirname(p) === p) break;
  }
  if (inside(root, dir)) throw new Error(`Refusing data directory inside the repo checkout (${root}). Set JOBKIT_DATA to a private folder outside it.`);
  mkdirSync(dir, { recursive: true, mode: 448 });
  return dir;
}
var KEYS = Object.keys(DEFAULT_RULES);
var TEXT = ["profile", "guidance", "scoringNotes"];
var ADDED = KEYS.slice(KEYS.indexOf("strongScore"));
var PAY = ["amount", "currency", "period", "flexible", "margin"];
var HINTS = {
  remote: "any, from or none",
  locationAliases: "- alias=place",
  seniorityWords: "- word=level",
  languages: "languages you can work in",
  maxPerCompany: "0 for no limit",
  workAuth: "countries where you need no visa sponsorship; off disables the rule",
  minPay: 'none, or one "- field: value" per line',
  boards: "- kind/slug Company, add [eu] for EU Lever boards"
};
var same = (a, b2) => a === b2 || !!a && !!b2 && typeof a === "object" && typeof b2 === "object" && Object.keys(a).length === Object.keys(b2).length && Object.keys(a).every((k) => same(a[k], b2[k]));
var plain = (s) => s !== "" && s === s.trim() && !/[\r\n]/.test(s) && !s.startsWith('"');
var enc = (s) => plain(s) ? s : JSON.stringify(s);
var dec = (s) => s.startsWith('"') ? JSON.parse(s) : s;
var val = (s) => s === "true" ? true : s === "false" ? false : s !== "" && isFinite(Number(s)) ? Number(s) : s;
var fail2 = (m) => {
  throw new Error("preferences.md: " + m);
};
var encText = (s) => s !== s.trim() || s.includes("\r") || s.startsWith("json:") ? "json: " + JSON.stringify(s) : s.split("\n").map((l) => /^(\\+|## )/.test(l) ? "\\" + l : l).join("\n");
var decText = (s) => s.startsWith("json:") ? JSON.parse(s.slice(5)) : s.split("\n").map((l) => /^\\(\\+|## )/.test(l) ? l.slice(1) : l).join("\n");
function decBoard(s) {
  if (s.startsWith("{")) return JSON.parse(s);
  const m = /^(\w+)\/(\S+) (.+?)( \[eu\])?$/.exec(s) || fail2('board must look like "lever/slug Company": ' + s);
  return { kind: m[1], slug: m[2], company: m[3], eu: !!m[4] };
}
function encBoard(b2) {
  const s = `${b2.kind}/${b2.slug} ${b2.company}${b2.eu ? " [eu]" : ""}`;
  try {
    if (plain(s) && same(decBoard(s), b2)) return s;
  } catch {
  }
  return JSON.stringify(b2);
}
function encField(k, v) {
  if (TEXT.includes(k)) return encText(v);
  if (k === "minPay") return v ? Object.keys(v).map((f) => `- ${f}: ${v[f]}`).join("\n") : "none";
  if (k === "workAuth" && v === null) return "off";
  if (Array.isArray(v)) return v.map((x) => "- " + (k === "boards" ? encBoard(x) : enc(x))).join("\n");
  return String(v);
}
function decField(k, s) {
  const d = DEFAULT_RULES[k];
  if (TEXT.includes(k)) return decText(s);
  if (k === "remote") return s;
  if (k === "minPay" && (s === "none" || s === "")) return null;
  if (k === "workAuth" && s === "off") return null;
  if (k !== "minPay" && k !== "workAuth" && !Array.isArray(d)) return val(s);
  const items = s.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => /^[-*] /.test(l) ? l.slice(2).trim() : fail2(`${k}: expected "- item", got "${l}"`));
  if (k === "boards") return items.map(decBoard);
  if (k !== "minPay") return items.map(dec);
  const pay = {};
  for (const i of items) {
    const m = /^(\w+):\s*(.*)$/.exec(i);
    if (!m || !PAY.includes(m[1])) fail2(`minPay: expected one of ${PAY.join(", ")}, got "${i}"`);
    pay[m[1]] = m[1] === "currency" || m[1] === "period" ? m[2] : val(m[2]);
  }
  return pay;
}
function toMarkdown(r) {
  return "# Job preferences\n\nLocal copy of the rules in your Google Sheet. Edit the values and keep every heading. Run `diff-prefs` to review, `push-prefs --confirmed` to apply.\n" + KEYS.map((k) => `
## ${k}${HINTS[k] ? ` (${HINTS[k]})` : ""}

${encField(k, r[k])}
`.replace(/\n\n\n$/, "\n")).join("");
}
function fromMarkdown(md) {
  const out = {};
  let key, buf = [];
  const flush = () => {
    if (key) out[key] = decField(key, buf.join("\n").trim());
    buf = [];
  };
  for (const line of md.replace(/\r\n/g, "\n").split("\n")) {
    if (!line.startsWith("## ")) {
      if (key) buf.push(line);
      continue;
    }
    flush();
    key = line.slice(3).trim().split(/\s/)[0];
    if (!KEYS.includes(key)) fail2("unknown section " + key);
    if (key in out) fail2("duplicate section " + key);
  }
  flush();
  if (!("workAuth" in out) && "titles" in out) out.workAuth = null;
  if ("titles" in out) {
    for (const k of ADDED) if (!(k in out)) out[k] = DEFAULT_RULES[k];
  }
  const missing = KEYS.filter((k) => !(k in out));
  if (missing.length) fail2("missing sections " + missing.join(", "));
  return out;
}
var changed = (a, b2) => KEYS.filter((k) => !same(a[k], b2[k]));
var show = (k, v) => k === "minPay" && v ? PAY.map((f) => `${f}=${v[f]}`).join(" ") : encField(k, v);
function diffRules(from, to) {
  return changed(from, to).map((k) => {
    const a = from[k], b2 = to[k];
    let lines;
    if (Array.isArray(a)) {
      const x = a.map((i) => encField(k, [i]).slice(2)), y = b2.map((i) => encField(k, [i]).slice(2));
      lines = [...x.filter((i) => !y.includes(i)).map((i) => "- " + i), ...y.filter((i) => !x.includes(i)).map((i) => "+ " + i)];
      if (!lines.length) lines = ["- " + x.join(", "), "+ " + y.join(", ")];
    } else lines = [["- ", a], ["+ ", b2]].flatMap(([p, v]) => show(k, v).split("\n").map((l) => p + l));
    return `${k}:
${lines.join("\n")}`;
  }).join("\n\n");
}
function prefs(dir, sync2) {
  const file = join(dir, "preferences.md"), baseFile = join(dir, ".preferences-base.json");
  const base = () => existsSync(baseFile) ? JSON.parse(readFileSync(baseFile, "utf8")) : null;
  const need = () => existsSync(file) && base() || (() => {
    throw new Error("No local preferences. Run pull-prefs first.");
  })();
  const local = () => fromMarkdown(readFileSync(file, "utf8"));
  const remote = async () => {
    const r = await sync2({ action: "get_rules" });
    return { v: r.v, rules: { ...DEFAULT_RULES, ...r.rules } };
  };
  const save = (b2) => {
    writeFileSync(file, toMarkdown(b2.rules), { mode: 384 });
    writeFileSync(baseFile, JSON.stringify(b2), { mode: 384 });
  };
  const stale = (b2, r) => b2.v !== r.v || changed(b2.rules, r.rules).length > 0;
  const view = (b2, r, l) => `Remote v${r.v} (-), local based on v${b2.v} (+)

${diffRules(r.rules, l) || "No differences."}`;
  const conflict = (b2, r, l) => {
    throw new Error(`Remote rules changed since your pull. Nothing was pushed.
${view(b2, r, l)}`);
  };
  return {
    async pull(force = false) {
      const b2 = base();
      if (!force && existsSync(file)) {
        let dirty = true;
        try {
          dirty = !b2 || changed(b2.rules, local()).length > 0;
        } catch {
        }
        if (dirty) throw new Error(`${file} has unpushed edits. Review with diff-prefs, or discard them with pull-prefs --force.`);
      }
      const r = await remote();
      save(r);
      return { file, version: r.v };
    },
    async diff() {
      const b2 = need(), l = local(), r = await remote();
      return (stale(b2, r) ? "Remote changed since your pull.\n" : "") + view(b2, r, l);
    },
    async push(confirmed) {
      if (!confirmed) throw new Error("Rule changes need user confirmation (--confirmed)");
      const b2 = need(), l = parseRules(local());
      const r = await remote();
      if (stale(b2, r)) conflict(b2, r, l);
      const keys = changed(b2.rules, l);
      if (!keys.length) {
        save(r);
        return { file, version: r.v, pushed: [] };
      }
      const patch = Object.fromEntries(keys.map((k) => [k, l[k]]));
      let res;
      try {
        res = await sync2({ action: "set_rules", version: b2.v, patch, confirmed: true });
      } catch (e) {
        if (/Rules changed/.test(e.message)) conflict(b2, await remote(), l);
        throw e;
      }
      save(await remote());
      return { file, ...res, pushed: keys };
    }
  };
}

// src/text.ts
var ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", middot: "\xB7", ndash: "\u2013", mdash: "\u2014", bull: "\u2022", rsquo: "\u2019", lsquo: "\u2018", hellip: "\u2026" };
var decode = (s) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
  if (e[0] !== "#") return ENT[e.toLowerCase()] ?? m;
  const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n > 0 && n < 1114112 ? String.fromCodePoint(n) : " ";
});
var htmlToText = (h) => decode(h.replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, " ").replace(/<(br|\/p|\/div|\/li|\/tr|\/td|\/h\d|\/a|li)\b[^>]*>/gi, "\n").replace(/<[^>]*>/g, " ")).replace(/[ \t\u00a0]+/g, " ").replace(/ ?\n[\s]*/g, "\n").trim();
var clean = (v, max = 200) => String(v ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
var safeUrl = (v) => {
  const s = String(v ?? "").trim();
  return /^https?:\/\/[^\s"'<>\\`]+$/i.test(s) && s.length < 1e3 ? s : "";
};
var FX = { USD: 1, EUR: 1.1, GBP: 1.3, SGD: 0.75, INR: 0.012, AED: 0.272, THB: 0.029, CAD: 0.72, AUD: 0.66, CHF: 1.15, JPY: 67e-4, HKD: 0.128, SEK: 0.1, PLN: 0.26, MYR: 0.23, IDR: 62e-6, PHP: 0.017, BRL: 0.18, MXN: 0.055, DKK: 0.15, NOK: 0.095 };
var rates = FX;
var PER = { year: 1, month: 12, hour: 2080 };
var yearlyUsd = (amount, currency, period) => rates[currency] > 0 && typeof rates[currency] === "number" ? amount * rates[currency] * PER[period] : null;
function makePay(min, max, currency, interval) {
  const lo = Number(min) || Number(max), hi = Number(max) || Number(min);
  if (!(lo > 0) || !currency) return void 0;
  const i = String(interval || "year").toLowerCase();
  const period = /hour/.test(i) ? "hour" : /month/.test(i) ? "month" : /year|annual/.test(i) ? "year" : null;
  return period ? { min: lo, max: hi, currency: String(currency).toUpperCase(), period } : void 0;
}
var payLabel = (p) => p ? `${p.currency} ${p.min}${p.max !== p.min ? "-" + p.max : ""}/${p.period}` : "";
function parsePay(text) {
  const cur = "(USD|EUR|GBP|SGD|INR|AED|US\\$|S\\$|\\$|\xA3|\u20AC|\u20B9)";
  const n = "(\\d[\\d,]*(?:\\.\\d+)?)\\s?([kK])?";
  const m = text.match(new RegExp(`${cur}\\s?${n}\\s?(?:-|\u2013|\u2014|to)\\s?(?:${cur})?\\s?${n}(.{0,25})`));
  if (!m) return void 0;
  const map = { "$": "USD", "US$": "USD", "S$": "SGD", "\xA3": "GBP", "\u20AC": "EUR", "\u20B9": "INR" };
  const c = map[m[1]] || m[1];
  const val2 = (x, k) => parseFloat(x.replace(/,/g, "")) * (k ? 1e3 : 1);
  const lo = val2(m[2], m[3] || m[6]), hi = val2(m[5], m[6]);
  const tail = m[7].toLowerCase();
  const period = /^.{0,8}(hour|hr)/.test(tail) ? "hour" : /^.{0,8}(month|\/mo)/.test(tail) ? "month" : "year";
  const y = yearlyUsd(hi, c, period) || 0;
  return hi >= lo && y >= 1e4 && y <= 15e5 ? { min: lo, max: hi, currency: c, period } : void 0;
}

// src/sources.ts
var MAX_DESC = 9e3;
var desc = (s) => s.replace(/[ \t\u00a0]+/g, " ").replace(/\n\s*\n+/g, "\n").trim().slice(0, MAX_DESC);
function feedUrl(b2) {
  if (b2.kind === "greenhouse") return `https://boards-api.greenhouse.io/v1/boards/${b2.slug}/jobs`;
  if (b2.kind === "lever") return `https://api${b2.eu ? ".eu" : ""}.lever.co/v0/postings/${b2.slug}?mode=json`;
  return `https://api.ashbyhq.com/posting-api/job-board/${b2.slug}?includeCompensation=true`;
}
var boardKey = (b2) => `${b2.kind}:${b2.slug}${b2.eu ? ":eu" : ""}`;
var detailUrl = (slug, id) => `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs/${encodeURIComponent(id)}?pay_transparency=true`;
function job(b2, id, title, loc, url, extra = {}) {
  const location = clean(loc, 200);
  return {
    id: `${b2.kind}:${clean(id, 60)}`,
    source: b2.kind,
    title: clean(title),
    company: clean(b2.company),
    location,
    url: safeUrl(url),
    verified: true,
    tags: b2.tags,
    board: boardKey(b2),
    ...extra,
    remote: extra.remote ?? /\bremote\b/i.test(location)
  };
}
var uniq = (a) => a.filter((x, i) => x && a.indexOf(x) === i).join(" / ");
function parseFeed(b2, body, want = () => true) {
  const d = JSON.parse(body);
  const rows = b2.kind === "lever" ? d : d.jobs;
  if (!Array.isArray(rows)) throw new Error("unexpected feed format");
  const out = [];
  for (const r of rows) {
    const title = String((b2.kind === "lever" ? r.text : r.title) || "");
    if (!r.id || !want(title)) continue;
    let j;
    if (b2.kind === "greenhouse") {
      j = job(b2, r.id, title, r.location?.name, r.absolute_url, { detailUrl: detailUrl(b2.slug, String(r.id)) });
    } else if (b2.kind === "lever") {
      const c = r.categories || {}, s = r.salaryRange;
      const text = [r.descriptionPlain, ...(r.lists || []).map((l) => `${l.text}
${htmlToText(l.content || "")}`), r.additionalPlain].join("\n");
      const pay = s && makePay(s.min, s.max, s.currency, s.interval) || parsePay(text);
      j = job(
        b2,
        r.id,
        title,
        uniq([c.location, ...c.allLocations || []]),
        r.hostedUrl,
        { description: desc(text), pay, payText: payLabel(pay), remote: r.workplaceType ? r.workplaceType === "remote" : void 0 }
      );
    } else {
      if (r.isListed === false) continue;
      const text = r.descriptionPlain || htmlToText(r.descriptionHtml || "");
      const s = (r.compensation?.summaryComponents || []).find((x) => x.compensationType === "Salary");
      const pay = s && makePay(s.minValue, s.maxValue, s.currencyCode, s.interval) || parsePay(text);
      const loc = uniq([r.location, r.address?.postalAddress?.addressCountry, ...(r.secondaryLocations || []).map((l) => l.location)]);
      j = job(b2, r.id, title, loc, r.jobUrl, {
        description: desc(text),
        pay,
        payText: clean(r.compensation?.compensationTierSummary, 100) || payLabel(pay),
        remote: r.workplaceType ? r.workplaceType === "Remote" : void 0
      });
    }
    if (j.url) out.push(j);
  }
  return out;
}
var SENDERS = ["jobalerts-noreply", "jobs-noreply", "jobs-listings"];
var LI_FROM = new RegExp(`(${SENDERS.join("|")})@linkedin\\.com`, "i");

// src/cli.ts
var HELP = `jobkit <command>
  data                       private data directory (override with JOBKIT_DATA)
  check [config.json]        validate a config file in that directory
  status                     run state and spend
  briefing [--more]          latest briefing
  applied <ref> [note]       mark applied
  skip <ref> <reason>        skip with a reason
  later <ref> [days]         snooze (default 2 days)
  rules                      show rules
  pull-prefs [--force]       copy rules to preferences.md
  diff-prefs                 compare preferences.md with remote rules
  push-prefs --confirmed     apply preferences.md edits
  set-rules <version> <patch.json> --confirmed
  revert-rules --confirmed
  smoke [slug]               fetch one public board
Needs JOBKIT_URL and JOBKIT_TOKEN in the environment.`;
async function sync(body) {
  const url = process.env.JOBKIT_URL || "", token = process.env.JOBKIT_TOKEN || "";
  if (!/^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/.test(url)) throw new Error("Set JOBKIT_URL to the Apps Script /exec URL");
  if (!token) throw new Error("Set JOBKIT_TOKEN as a secret in your agent settings");
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, token }), redirect: "follow", signal: AbortSignal.timeout(9e4) });
  let d;
  try {
    d = JSON.parse(await res.text());
  } catch {
    throw new Error(`No JSON from the script (HTTP ${res.status}). Check that JOBKIT_URL is the deployment with access "Anyone".`);
  }
  if (d.error) throw new Error(d.error);
  return d.ok;
}
var json = (f) => {
  if (!f) throw new Error("Missing file");
  return JSON.parse(readFileSync2(resolve2(dataDir(), f), "utf8"));
};
async function main([cmd, ...a]) {
  const confirmed = a.includes("--confirmed");
  switch (cmd) {
    case "data":
      return dataDir();
    case "check": {
      const c = json(a[0] || "config.json");
      parseRules(c.rules || c);
      parseSettings(c.settings || {}, DEFAULT_SETTINGS);
      return { valid: true };
    }
    case "status":
      return sync({ action: "status" });
    case "briefing": {
      const st = await sync({ action: "status" });
      const stale = st.live && st.lastRun && (st.lastRun.hoursAgo > 26 || st.lastRun.phase !== "done" && st.lastRun.hoursAgo > 2);
      const b2 = await sync({ action: "briefing", more: a.includes("--more") });
      return { warning: st.stopped ? "The kit is stopped." : !st.live ? "The kit is not live." : stale ? "No fresh run. Open the settings page and press Go live, or check Executions at script.google.com." : void 0, ...b2 };
    }
    case "applied":
      return sync({ action: "applied", ref: a[0], reason: a.slice(1).join(" ") });
    case "skip":
      return sync({ action: "skip", ref: a[0], reason: a.slice(1).join(" ") });
    case "later":
      return sync({ action: "later", ref: a[0], days: Number(a[1]) || 2 });
    case "rules":
      return sync({ action: "get_rules" });
    case "pull-prefs":
      return prefs(dataDir(), sync).pull(a.includes("--force"));
    case "diff-prefs":
      return prefs(dataDir(), sync).diff();
    case "push-prefs":
      return prefs(dataDir(), sync).push(confirmed);
    case "set-rules":
      return sync({ action: "set_rules", version: Number(a[0]), patch: json(a[1]), confirmed });
    case "revert-rules":
      return sync({ action: "revert_rules", confirmed });
    case "smoke": {
      const b2 = DIRECTORY.find((x) => x.slug === (a[0] || "xendit"));
      if (!b2) throw new Error("Unknown board");
      const jobs = parseFeed(b2, execFileSync("curl", ["-fsSL", "-m", "30", feedUrl(b2)], { encoding: "utf8", maxBuffer: 64e6 }));
      if (!jobs.length) throw new Error("Board returned no jobs");
      return { board: b2.company, jobs: jobs.length, sample: { title: jobs[0].title, location: jobs[0].location, url: jobs[0].url } };
    }
    default:
      console.log(HELP);
      process.exitCode = cmd ? 1 : 0;
  }
}
main(process.argv.slice(2)).then((o) => {
  if (o !== void 0) console.log(typeof o === "string" ? o : JSON.stringify(o, null, 1));
}).catch((e) => {
  console.error("Error: " + e.message);
  process.exitCode = 1;
});
