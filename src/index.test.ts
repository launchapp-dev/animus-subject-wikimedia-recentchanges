import { describe, expect, it } from "vitest";
import {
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
} from "./index";

const config = {
  apiUrl: "https://www.mediawiki.org/w/api.php",
  webUrl: "https://www.mediawiki.org/wiki",
  dir: "older" as const,
  limit: 50,
};

const change = {
  type: "edit",
  ns: 12,
  title: "Help:Temporary accounts",
  pageid: 123,
  revid: 456,
  old_revid: 455,
  rcid: 789,
  user: "Example User",
  userid: 42,
  timestamp: "2026-05-31T00:36:42Z",
  comment: "Updated help text &amp; examples",
  parsedcomment: "<span>Updated help text</span>",
  oldlen: 100,
  newlen: 120,
  minor: false,
  bot: false,
  anon: false,
  redirect: false,
  tags: ["mobile edit", "visualeditor"],
};

describe("Wikimedia recent changes helpers", () => {
  it("cleans text, normalizes timestamps, builds ids, and parses ids", () => {
    const id = changeSubjectId(change);
    expect(id.startsWith("wikimedia.recentchange:789:")).toBe(true);
    expect(parseChangeSubjectId(id)).toEqual(change);
    expect(cleanText("<p>One &amp; two</p>")).toBe("One & two");
    expect(toIso("2026-05-31T00:36:42Z")).toBe("2026-05-31T00:36:42.000Z");
    expect(toIso("bad")).toBe("1970-01-01T00:00:00.000Z");
    expect(() => parseChangeSubjectId("wikimedia.recentchange:789")).toThrow(/expected id/);
  });

  it("builds API and web URLs", () => {
    expect(recentChangesUrl(config, { limit: 3, cursor: "20260531003642|789" }).toString()).toBe(
      "https://www.mediawiki.org/w/api.php?action=query&format=json&formatversion=2&list=recentchanges&rcprop=title%7Cids%7Csizes%7Cflags%7Cuser%7Cuserid%7Ctimestamp%7Ccomment%7Cparsedcomment%7Credirect%7Cloginfo%7Ctags&rclimit=3&rcdir=older&rccontinue=20260531003642%7C789",
    );
    expect(
      recentChangesUrl({ ...config, types: "edit|new", namespace: "0", show: "!bot", tag: "visualeditor", user: "Example User", from: "2026-05-31T00:00:00Z", to: "2026-05-30T00:00:00Z" }).toString(),
    ).toBe(
      "https://www.mediawiki.org/w/api.php?action=query&format=json&formatversion=2&list=recentchanges&rcprop=title%7Cids%7Csizes%7Cflags%7Cuser%7Cuserid%7Ctimestamp%7Ccomment%7Cparsedcomment%7Credirect%7Cloginfo%7Ctags&rclimit=50&rcdir=older&rctype=edit%7Cnew&rcnamespace=0&rcshow=%21bot&rctag=visualeditor&rcuser=Example+User&rcstart=2026-05-31T00%3A00%3A00Z&rcend=2026-05-30T00%3A00%3A00Z",
    );
    expect(pageUrl(config, change)).toBe("https://www.mediawiki.org/wiki/Help%3ATemporary_accounts");
    expect(changeUrl(config, change)).toBe("https://www.mediawiki.org/wiki/Help%3ATemporary_accounts?diff=456&oldid=455");
  });

  it("maps status, priority, and labels", () => {
    expect(nativeStatus(change)).toBe("edit");
    expect(statusFromChange(change)).toBe("done");
    expect(priorityFromChange(change)).toBe(2);
    expect(priorityFromChange({ ...change, type: "new" })).toBe(3);
    expect(priorityFromChange({ ...change, type: "log", logtype: "delete" })).toBe(3);
    expect(priorityFromChange({ ...change, minor: true })).toBe(1);
    expect(labelsFromChange(change)).toEqual([
      "wikimedia",
      "recentchange",
      "type:edit",
      "ns:12",
      "user:example-user",
      "tag:mobile-edit",
      "tag:visualeditor",
    ]);
  });

  it("maps recent changes to Animus subjects", () => {
    const subject = subjectFromChange(config, change);
    expect(subject.id).toBe(changeSubjectId(change));
    expect(subject.kind).toBe("wikimedia.recentchange");
    expect(subject.title).toBe("edit: Help:Temporary accounts");
    expect(subject.description).toBe("Updated help text & examples");
    expect(subject.status).toBe("done");
    expect(subject.native_status).toBe("edit");
    expect(subject.priority).toBe(2);
    expect(subject.created_at).toBe("2026-05-31T00:36:42.000Z");
    expect(subject.updated_at).toBe("2026-05-31T00:36:42.000Z");
    expect(subject.assignee).toBe("Example User");
    expect(subject.custom?.rcid).toBe(789);
    expect(subject.custom?.tags).toContain("visualeditor");
  });
});
