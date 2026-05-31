import { definePlugin, PluginKind, type Subject, type SubjectBackend, type SubjectListParams, type SubjectStatus } from "@launchapp-dev/animus-plugin-sdk";

const NAME = "animus-subject-wikimedia-recentchanges";
const VERSION = "0.1.0";
const SUBJECT_KIND = "wikimedia.recentchange";
const DEFAULT_API_URL = "https://www.mediawiki.org/w/api.php";
const DEFAULT_WEB_URL = "https://www.mediawiki.org/wiki";
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 500;
const RC_PROPS = ["title", "ids", "sizes", "flags", "user", "userid", "timestamp", "comment", "parsedcomment", "redirect", "loginfo", "tags"] as const;

interface Config {
  apiUrl: string;
  webUrl: string;
  types?: string;
  namespace?: string;
  show?: string;
  tag?: string;
  user?: string;
  from?: string;
  to?: string;
  dir: "older" | "newer";
  query?: string;
  limit: number;
}

interface RecentChange {
  type?: string;
  ns?: number;
  title?: string;
  pageid?: number;
  revid?: number;
  old_revid?: number;
  rcid?: number;
  user?: string;
  userid?: number;
  timestamp?: string;
  comment?: string;
  parsedcomment?: string;
  oldlen?: number;
  newlen?: number;
  minor?: boolean;
  bot?: boolean;
  anon?: boolean;
  redirect?: boolean;
  logid?: number;
  logtype?: string;
  logaction?: string;
  tags?: string[];
  [key: string]: unknown;
}

interface RecentChangesResponse {
  query?: {
    recentchanges?: RecentChange[];
  };
  continue?: {
    rccontinue?: string;
    continue?: string;
    [key: string]: unknown;
  };
}

function optionalEnv(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  return raw === "" ? undefined : raw;
}

function normalizeBaseUrl(raw: string | undefined, fallback: string): string {
  return (raw ?? fallback).replace(/\/+$/, "");
}

function readPositiveInt(raw: string | undefined, fallback: number, max: number): number {
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < 1) return fallback;
  return Math.min(value, max);
}

function readDir(raw: string | undefined): "older" | "newer" {
  return raw?.toLowerCase() === "newer" ? "newer" : "older";
}

function readConfig(): Config {
  return {
    apiUrl: normalizeBaseUrl(optionalEnv("WIKIMEDIA_API_URL"), DEFAULT_API_URL),
    webUrl: normalizeBaseUrl(optionalEnv("WIKIMEDIA_WEB_URL"), DEFAULT_WEB_URL),
    types: optionalEnv("WIKIMEDIA_RC_TYPES"),
    namespace: optionalEnv("WIKIMEDIA_NAMESPACE"),
    show: optionalEnv("WIKIMEDIA_RC_SHOW"),
    tag: optionalEnv("WIKIMEDIA_RC_TAG"),
    user: optionalEnv("WIKIMEDIA_RC_USER"),
    from: optionalEnv("WIKIMEDIA_RC_FROM"),
    to: optionalEnv("WIKIMEDIA_RC_TO"),
    dir: readDir(optionalEnv("WIKIMEDIA_RC_DIR")),
    query: optionalEnv("WIKIMEDIA_QUERY"),
    limit: readPositiveInt(optionalEnv("WIKIMEDIA_LIMIT"), DEFAULT_LIMIT, MAX_LIMIT),
  };
}

function normalized(value: string | number | undefined | null, maxLength = 80): string | undefined {
  const label = String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return label ? label.slice(0, maxLength).replace(/-+$/g, "") : undefined;
}

function cleanText(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const cleaned = value
    .replace(/<[^>]*>/g, "")
    .replace(/&#x([0-9a-f]+);/gi, (_match, code: string) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_match, code: string) => String.fromCodePoint(Number.parseInt(code, 10)))
    .replace(/&apos;/g, "'")
    .replace(/&#039;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || undefined;
}

function toIso(value: string | null | undefined, fallback = "1970-01-01T00:00:00.000Z"): string {
  if (!value) return fallback;
  const millis = Date.parse(value);
  return Number.isFinite(millis) ? new Date(millis).toISOString() : fallback;
}

function encodePayload(change: RecentChange): string {
  return Buffer.from(JSON.stringify(change), "utf8").toString("base64url");
}

function decodePayload(payload: string): RecentChange {
  return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as RecentChange;
}

function changeSubjectId(change: RecentChange): string {
  const rcid = change.rcid ?? change.revid ?? change.logid;
  if (rcid === undefined || rcid === null) throw new Error("Wikimedia recent change is missing rcid, revid, and logid");
  return `${SUBJECT_KIND}:${rcid}:${encodePayload(change)}`;
}

function parseChangeSubjectId(id: string): RecentChange {
  const raw = id.startsWith(`${SUBJECT_KIND}:`) ? id.slice(`${SUBJECT_KIND}:`.length) : id;
  const separator = raw.indexOf(":");
  if (separator < 1) throw new Error(`expected id '${SUBJECT_KIND}:<rcid>:<payload>', got '${id}'`);
  const payload = raw.slice(separator + 1);
  if (!payload) throw new Error(`expected id '${SUBJECT_KIND}:<rcid>:<payload>', got '${id}'`);
  return decodePayload(payload);
}

function encodedTitle(title: string): string {
  return title.split("/").map((part) => encodeURIComponent(part.replace(/ /g, "_"))).join("/");
}

function pageUrl(config: Pick<Config, "webUrl">, change: RecentChange): string {
  return `${config.webUrl}/${encodedTitle(change.title ?? "Special:RecentChanges")}`;
}

function changeUrl(config: Pick<Config, "webUrl">, change: RecentChange): string {
  const url = new URL(pageUrl(config, change));
  if (change.revid) url.searchParams.set("diff", String(change.revid));
  if (change.old_revid) url.searchParams.set("oldid", String(change.old_revid));
  return url.toString();
}

function nativeStatus(change: RecentChange): string {
  return change.type ?? "unknown";
}

function statusFromChange(_change: RecentChange): SubjectStatus {
  return "done";
}

function priorityFromChange(change: RecentChange): number {
  if (change.logtype || change.type === "log") return 3;
  if (change.type === "new") return 3;
  if (change.bot || change.minor) return 1;
  return 2;
}

function labelsFromChange(change: RecentChange): string[] {
  const labels = new Set<string>(["wikimedia", "recentchange", `type:${normalized(nativeStatus(change)) ?? "unknown"}`]);
  if (change.ns !== undefined) labels.add(`ns:${change.ns}`);
  const userLabel = normalized(change.user);
  if (userLabel) labels.add(`user:${userLabel}`);
  if (change.minor) labels.add("minor");
  if (change.bot) labels.add("bot");
  if (change.anon) labels.add("anonymous");
  if (change.redirect) labels.add("redirect");
  if (change.logtype) labels.add(`log:${normalized(change.logtype) ?? change.logtype}`);
  for (const tag of change.tags ?? []) {
    const tagLabel = normalized(tag);
    if (tagLabel) labels.add(`tag:${tagLabel}`);
  }
  return [...labels];
}

function subjectFromChange(config: Pick<Config, "webUrl">, change: RecentChange): Subject {
  const changedAt = toIso(change.timestamp);
  const title = change.title ?? `recent change ${change.rcid ?? change.revid ?? change.logid ?? "unknown"}`;
  const comment = cleanText(change.comment) ?? cleanText(change.parsedcomment);
  return {
    id: changeSubjectId(change),
    kind: SUBJECT_KIND,
    title: `${nativeStatus(change)}: ${title}`,
    description: comment ?? `Wikimedia recent change ${change.rcid ?? change.revid ?? change.logid ?? "unknown"}`,
    status: statusFromChange(change),
    created_at: changedAt,
    updated_at: changedAt,
    labels: labelsFromChange(change),
    assignee: change.user,
    url: changeUrl(config, change),
    native_status: nativeStatus(change),
    priority: priorityFromChange(change),
    custom: {
      type: change.type,
      ns: change.ns,
      title: change.title,
      pageid: change.pageid,
      revid: change.revid,
      old_revid: change.old_revid,
      rcid: change.rcid,
      user: change.user,
      userid: change.userid,
      timestamp: change.timestamp,
      comment: change.comment,
      parsedcomment: change.parsedcomment,
      oldlen: change.oldlen,
      newlen: change.newlen,
      minor: Boolean(change.minor),
      bot: Boolean(change.bot),
      anon: Boolean(change.anon),
      redirect: Boolean(change.redirect),
      logid: change.logid,
      logtype: change.logtype,
      logaction: change.logaction,
      tags: change.tags ?? [],
      raw: change,
    },
  };
}

function matchesConfiguredFilters(config: Config, change: RecentChange): boolean {
  if (config.query) {
    const needle = config.query.toLowerCase();
    const haystack = [
      change.type,
      change.ns,
      change.title,
      change.pageid,
      change.revid,
      change.old_revid,
      change.rcid,
      change.user,
      change.timestamp,
      change.comment,
      cleanText(change.parsedcomment),
      change.logtype,
      change.logaction,
      ...(change.tags ?? []),
    ].join(" ").toLowerCase();
    if (!haystack.includes(needle)) return false;
  }
  return true;
}

function matchesFilters(config: Config, change: RecentChange, params: SubjectListParams): boolean {
  if (!matchesConfiguredFilters(config, change)) return false;
  const subject = subjectFromChange(config, change);
  if (params.status && params.status.length > 0 && !params.status.includes(subject.status)) return false;
  if (params.assignee && params.assignee.length > 0 && (!subject.assignee || !params.assignee.includes(subject.assignee))) return false;
  const labels = new Set(subject.labels ?? []);
  if (params.labels_all && !params.labels_all.every((label) => labels.has(label))) return false;
  if (params.labels_any && params.labels_any.length > 0 && !params.labels_any.some((label) => labels.has(label))) return false;
  if (params.updated_since && new Date(subject.updated_at) < new Date(params.updated_since)) return false;
  return true;
}

function recentChangesUrl(config: Config, params: SubjectListParams = {}): URL {
  const url = new URL(config.apiUrl);
  const requestedLimit = params.limit && Number.isFinite(params.limit) && params.limit > 0 ? Math.trunc(params.limit) : config.limit;
  url.searchParams.set("action", "query");
  url.searchParams.set("format", "json");
  url.searchParams.set("formatversion", "2");
  url.searchParams.set("list", "recentchanges");
  url.searchParams.set("rcprop", RC_PROPS.join("|"));
  url.searchParams.set("rclimit", String(Math.min(requestedLimit, config.limit, MAX_LIMIT)));
  url.searchParams.set("rcdir", config.dir);
  if (params.cursor) url.searchParams.set("rccontinue", params.cursor);
  if (config.types) url.searchParams.set("rctype", config.types);
  if (config.namespace) url.searchParams.set("rcnamespace", config.namespace);
  if (config.show) url.searchParams.set("rcshow", config.show);
  if (config.tag) url.searchParams.set("rctag", config.tag);
  if (config.user) url.searchParams.set("rcuser", config.user);
  if (config.from) url.searchParams.set("rcstart", config.from);
  if (config.to) url.searchParams.set("rcend", config.to);
  return url;
}

class WikimediaRecentChangesClient {
  constructor(private readonly config: Config) {}

  async requestJson(url: URL): Promise<RecentChangesResponse> {
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": `${NAME}/${VERSION} (https://github.com/launchapp-dev/${NAME})`,
      },
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`Wikimedia API ${response.status} ${response.statusText}: ${text.slice(0, 500)}`);
    return JSON.parse(text) as RecentChangesResponse;
  }

  async list(params: SubjectListParams): Promise<{ changes: RecentChange[]; nextCursor: string | null }> {
    const response = await this.requestJson(recentChangesUrl(this.config, params));
    return {
      changes: response.query?.recentchanges ?? [],
      nextCursor: response.continue?.rccontinue ?? null,
    };
  }

  async get(id: string): Promise<RecentChange> {
    return parseChangeSubjectId(id);
  }
}

function buildBackend(): SubjectBackend {
  let cached: { client: WikimediaRecentChangesClient; config: Config } | null = null;
  const runtime = (): { client: WikimediaRecentChangesClient; config: Config } => {
    if (!cached) {
      const config = readConfig();
      cached = { client: new WikimediaRecentChangesClient(config), config };
    }
    return cached;
  };
  return {
    async list(params) {
      const { client, config } = runtime();
      const response = await client.list(params);
      const changes = response.changes.filter((change) => matchesFilters(config, change, params));
      return {
        subjects: changes.map((change) => subjectFromChange(config, change)),
        next_cursor: response.nextCursor,
        fetched_at: new Date().toISOString(),
      };
    },
    async get(params) {
      const { client, config } = runtime();
      return subjectFromChange(config, await client.get(params.id));
    },
    schema() {
      return {
        kinds: [SUBJECT_KIND],
        status_values: ["ready", "in-progress", "blocked", "done", "cancelled"],
        supports_watch: false,
        supports_create: false,
        supports_pagination: true,
        native_status_values: ["edit", "new", "log", "categorize", "external", "unknown"],
        status_dispatch_hints: [
          { native_status: "edit", status: "done" },
          { native_status: "new", status: "done" },
          { native_status: "log", status: "done" },
          { native_status: "categorize", status: "done" },
          { native_status: "external", status: "done" },
          { native_status: "unknown", status: "done" },
        ],
        custom_fields: [
          "type",
          "ns",
          "title",
          "pageid",
          "revid",
          "old_revid",
          "rcid",
          "user",
          "userid",
          "timestamp",
          "comment",
          "parsedcomment",
          "oldlen",
          "newlen",
          "minor",
          "bot",
          "anon",
          "redirect",
          "logid",
          "logtype",
          "logaction",
          "tags",
          "raw",
        ],
      };
    },
    async health() {
      try {
        const { client } = runtime();
        await client.list({ limit: 1 });
        return { status: "healthy", uptime_ms: null, memory_usage_bytes: null, last_error: null };
      } catch (err) {
        return { status: "unhealthy", uptime_ms: null, memory_usage_bytes: null, last_error: String(err) };
      }
    },
  };
}

export {
  WikimediaRecentChangesClient,
  changeSubjectId,
  changeUrl,
  cleanText,
  labelsFromChange,
  nativeStatus,
  pageUrl,
  parseChangeSubjectId,
  priorityFromChange,
  recentChangesUrl,
  statusFromChange,
  subjectFromChange,
  toIso,
};

const plugin = definePlugin({
  kind: PluginKind.SubjectBackend,
  name: NAME,
  version: VERSION,
  description: "Wikimedia MediaWiki recent changes subject backend plugin for Animus",
  subject_kinds: [SUBJECT_KIND],
  env_required: [
    { name: "WIKIMEDIA_API_URL", description: `MediaWiki API URL. Defaults to ${DEFAULT_API_URL}.`, required: false },
    { name: "WIKIMEDIA_WEB_URL", description: `MediaWiki page URL base. Defaults to ${DEFAULT_WEB_URL}.`, required: false },
    { name: "WIKIMEDIA_RC_TYPES", description: "Optional recent changes type filter such as edit|new|log.", required: false },
    { name: "WIKIMEDIA_NAMESPACE", description: "Optional namespace id filter such as 0, 1, or 12.", required: false },
    { name: "WIKIMEDIA_RC_SHOW", description: "Optional rcshow filter such as !bot, bot, anon, !minor, or patrolled.", required: false },
    { name: "WIKIMEDIA_RC_TAG", description: "Optional tag filter.", required: false },
    { name: "WIKIMEDIA_RC_USER", description: "Optional exact username filter.", required: false },
    { name: "WIKIMEDIA_RC_FROM", description: "Optional start timestamp for rcstart.", required: false },
    { name: "WIKIMEDIA_RC_TO", description: "Optional end timestamp for rcend.", required: false },
    { name: "WIKIMEDIA_RC_DIR", description: "Recent changes direction, older or newer. Defaults to older.", required: false },
    { name: "WIKIMEDIA_QUERY", description: "Optional local text query applied to recent change metadata.", required: false },
    { name: "WIKIMEDIA_LIMIT", description: `Optional list page size from 1 to ${MAX_LIMIT}. Defaults to ${DEFAULT_LIMIT}.`, required: false },
  ],
  impl: buildBackend(),
});

function isDirectRun(): boolean {
  const entry = process.argv[1] ?? "";
  return entry.endsWith("index.cjs") || entry.endsWith("index.js") || entry.endsWith(NAME);
}

if (isDirectRun()) {
  plugin.run().catch((err) => {
    process.stderr.write(`[${NAME}] fatal: ${String(err)}\n`);
    process.exit(1);
  });
}
