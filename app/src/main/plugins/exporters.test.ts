import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { emptyEntry, type Entry } from "../scraper/entry";
import { leadSource, runExport } from "./export-runner";
import {
  csvExporter,
  geojsonExporter,
  hasValidCoordinates,
  jsonExporter,
  ndjsonExporter,
} from "./exporters/file";
import { googleSheetsExporter, signJwt, spreadsheetId } from "./exporters/google-sheets";
import { companyProperties, hubspotExporter } from "./exporters/hubspot";
import { requestJson } from "./exporters/http";
import { signPayload, webhookExporter } from "./exporters/webhook";
import { toLead, websiteDomain } from "./lead";
import type { LeadSource } from "./types";

function entry(i: number, over: Partial<Entry> = {}): Entry {
  return {
    ...emptyEntry(),
    title: `Cafe ${i}`,
    category: "Cafe",
    categories: ["Cafe"],
    address: `${i} Main St`,
    webSite: `https://www.cafe${i}.com/menu`,
    phone: `+971 4 000 000${i}`,
    emails: [`hello@cafe${i}.com`],
    websitePhones: [],
    socials: [],
    people: [],
    creditCardsAccepted: [],
    reviewRating: 4.5,
    reviewCount: 10 * i,
    latitude: 25 + i / 100,
    longitude: 55,
    link: `https://maps.google.com/?cid=${i}`,
    placeId: `ChIJ${i}`,
    dataId: `0x${i}:0x${i}`,
    completeAddress: {
      borough: "",
      street: "",
      city: "Dubai",
      postalCode: "",
      state: "",
      country: "AE",
    },
    ...over,
  };
}

function source(entries: Entry[]): LeadSource {
  return leadSource(
    {
      places: (_id, { limit = 1000, offset = 0 }) => entries.slice(offset, offset + limit),
      summary: () => ({ places: entries.length }),
    },
    "job-1",
    "Cafes"
  );
}

type Call = { url: string; init: RequestInit; body: unknown };
function fakeFetch(respond: (url: string, body: unknown) => unknown, calls: Call[] = []) {
  const f = (async (url: string, init: RequestInit = {}) => {
    const raw = typeof init.body === "string" ? init.body : undefined;
    let body: unknown = raw;
    try {
      body = raw ? JSON.parse(raw) : undefined;
    } catch {
      /* form-encoded */
    }
    calls.push({ url, init, body });
    return new Response(JSON.stringify(respond(url, body) ?? {}), { status: 200 });
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe("lead mapping", () => {
  it("derives the bare domain and compact fields", () => {
    expect(websiteDomain("https://www.Cafe1.com/menu")).toBe("cafe1.com");
    expect(websiteDomain("cafe.ae")).toBe("cafe.ae");
    expect(websiteDomain("")).toBe("");
    const l = toLead(entry(1));
    expect(l).toMatchObject({ name: "Cafe 1", domain: "cafe1.com", city: "Dubai", country: "AE" });
  });
});

describe("file exporters", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "exp-"));
  const leads = [entry(1), entry(2, { title: 'Quote "and", comma' })];

  it("csv writes a BOM, the header and one row per lead", async () => {
    const file = path.join(dir, "a.csv");
    const r = await csvExporter.export(source(leads), { config: {}, filePath: file });
    const text = fs.readFileSync(file, "utf-8");
    expect(r.exported).toBe(2);
    expect(text.startsWith("﻿input_id,link,title")).toBe(true);
    expect(text).toContain('"Quote ""and"", comma"');
  });

  it("json is a valid array of compact leads (full on request)", async () => {
    const file = path.join(dir, "a.json");
    await jsonExporter.export(source(leads), { config: {}, filePath: file });
    const parsed = JSON.parse(fs.readFileSync(file, "utf-8")) as Array<Record<string, unknown>>;
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toHaveProperty("domain", "cafe1.com");
    await jsonExporter.export(source(leads), { config: { full: true }, filePath: file });
    expect(JSON.parse(fs.readFileSync(file, "utf-8"))[0]).toHaveProperty("webSite");
  });

  it("ndjson writes one full entry per line", async () => {
    const file = path.join(dir, "a.ndjson");
    await ndjsonExporter.export(source(leads), { config: {}, filePath: file });
    const lines = fs.readFileSync(file, "utf-8").trim().split("\n");
    expect(lines.map((l) => (JSON.parse(l) as Entry).title)).toEqual([
      "Cafe 1",
      'Quote "and", comma',
    ]);
  });

  it("geojson writes an RFC 7946 FeatureCollection and omits invalid coordinates", async () => {
    expect(hasValidCoordinates(-23.55052, -46.633308)).toBe(true);
    expect(hasValidCoordinates(0, 0)).toBe(false);
    expect(hasValidCoordinates(95, 10)).toBe(false);
    expect(hasValidCoordinates(Number.NaN, 10)).toBe(false);

    const mixed = [
      entry(1, { latitude: -23.55052, longitude: -46.633308 }),
      entry(2, { latitude: 0, longitude: 0 }),
      entry(3, { latitude: 99, longitude: 10 }),
      entry(4, { latitude: 25.2, longitude: 55.3 }),
    ];
    const file = path.join(dir, "a.geojson");
    const r = await geojsonExporter.export(source(mixed), { config: {}, filePath: file });
    expect(r.exported).toBe(2);

    const fc = JSON.parse(fs.readFileSync(file, "utf-8")) as {
      type: string;
      features: Array<{
        type: string;
        id?: string;
        geometry: { type: string; coordinates: [number, number] };
        properties: Record<string, unknown>;
      }>;
    };
    expect(fc.type).toBe("FeatureCollection");
    expect(fc.features).toHaveLength(2);
    expect(fc.features[0]).toMatchObject({
      type: "Feature",
      id: "ChIJ1",
      geometry: { type: "Point", coordinates: [-46.633308, -23.55052] },
    });
    expect(fc.features[0]!.properties).toHaveProperty("name", "Cafe 1");
    expect(fc.features[0]!.properties).toHaveProperty("domain", "cafe1.com");

    await geojsonExporter.export(source(mixed), { config: { full: true }, filePath: file });
    const fullFc = JSON.parse(fs.readFileSync(file, "utf-8")) as typeof fc;
    expect(fullFc.features[0]!.properties).toHaveProperty("webSite");

    const viaRegistry = await runExport("geojson", source(mixed), { filePath: file });
    expect(viaRegistry.exported).toBe(2);
  });
});

describe("runExport", () => {
  it("refuses empty jobs, unknown exporters and invalid config", async () => {
    await expect(runExport("csv", source([]), { filePath: "/tmp/x.csv" })).rejects.toThrow(
      /no leads/
    );
    await expect(runExport("nope", source([entry(1)]), {})).rejects.toThrow(/Unknown exporter/);
    await expect(
      runExport("webhook", source([entry(1)]), { config: { url: "ftp://x" } })
    ).rejects.toThrow(/http/);
    await expect(runExport("csv", source([entry(1)]), {})).rejects.toThrow(/destination file/);
  });
});

describe("webhook exporter", () => {
  it("signs with HMAC-SHA256 (RFC 4231 test case 2)", () => {
    expect(signPayload("Jefe", "what do ya want for nothing?")).toBe(
      "sha256=5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
    );
  });

  it("posts batches with a verifiable signature", async () => {
    const { f, calls } = fakeFetch(() => ({}));
    const r = await webhookExporter.export(source([entry(1), entry(2), entry(3)]), {
      config: { url: "https://hook.example/x", secret: "s3cret", batchSize: 2 },
      fetch: f,
    });
    expect(r).toEqual({ exported: 3, location: "hook.example" });
    expect(calls).toHaveLength(2);
    const first = calls[0]!;
    const headers = first.init.headers as Record<string, string>;
    expect(headers["X-Leads-Signature"]).toBe(signPayload("s3cret", first.init.body as string));
    expect(first.body).toMatchObject({ batch: 1, job: { id: "job-1", total: 3 } });
    expect((first.body as { leads: unknown[] }).leads).toHaveLength(2);
  });
});

describe("requestJson", () => {
  it("retries 429 honouring Retry-After, but not 400", async () => {
    let n = 0;
    const slept: number[] = [];
    const f = (async () => {
      n++;
      return n === 1
        ? new Response("slow down", { status: 429, headers: { "retry-after": "2" } })
        : new Response('{"ok":true}', { status: 200 });
    }) as unknown as typeof fetch;
    await expect(
      requestJson("https://api.example/x", { fetch: f, sleep: async (ms) => void slept.push(ms) })
    ).resolves.toEqual({ ok: true });
    expect(slept).toEqual([2000]);

    const bad = (async () => new Response("nope", { status: 400 })) as unknown as typeof fetch;
    await expect(
      requestJson("https://api.example/x", { fetch: bad, sleep: async () => {} })
    ).rejects.toThrow(/400/);
  });
});

describe("hubspot exporter", () => {
  it("updates companies found by domain, creates the rest, upserts and associates contacts", async () => {
    const { f, calls } = fakeFetch((url, body) => {
      if (url.endsWith("/companies/search"))
        return { results: [{ id: "c-existing", properties: { domain: "cafe1.com" } }] };
      if (url.endsWith("/companies/batch/create"))
        return {
          results: (body as { inputs: unknown[] }).inputs.map((_, i) => ({
            id: `c-new-${i}`,
            properties: {},
          })),
        };
      if (url.endsWith("/companies/batch/update")) return { results: [] };
      if (url.endsWith("/contacts/batch/upsert"))
        return {
          results: (body as { inputs: Array<{ id: string }> }).inputs.map((x, i) => ({
            id: `p-${i}`,
            properties: { email: x.id },
          })),
        };
      return {};
    });
    const r = await hubspotExporter.export(source([entry(1), entry(2), entry(2)]), {
      config: { token: "pat-x", contacts: true },
      fetch: f,
    });
    const paths = calls.map((c) => new URL(c.url).pathname);
    expect(paths).toEqual([
      "/crm/v3/objects/companies/search",
      "/crm/v3/objects/companies/batch/create",
      "/crm/v3/objects/companies/batch/update",
      "/crm/v3/objects/contacts/batch/upsert",
      "/crm/v4/associations/contacts/companies/batch/associate/default",
    ]);
    // cafe2.com appears twice in the batch but is created once.
    expect((calls[1]!.body as { inputs: unknown[] }).inputs).toHaveLength(1);
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe("Bearer pat-x");
    const assoc = (
      calls[4]!.body as { inputs: Array<{ from: { id: string }; to: { id: string } }> }
    ).inputs;
    expect(assoc).toEqual([
      { from: { id: "p-0" }, to: { id: "c-new-0" } },
      { from: { id: "p-1" }, to: { id: "c-existing" } },
    ]);
    expect(r.exported).toBe(2);
  });

  it("omits blank company properties", () => {
    const p = companyProperties(toLead(entry(1, { webSite: "", phone: "" })));
    expect(p).not.toHaveProperty("phone");
    expect(p).not.toHaveProperty("domain");
    expect(p.name).toBe("Cafe 1");
  });
});

describe("google sheets exporter", () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const sa = {
    client_email: "bot@proj.iam.gserviceaccount.com",
    private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  };

  it("signs a verifiable RS256 JWT for the Sheets scope", () => {
    const jwt = signJwt(sa, 1_700_000_000);
    const [h, c, sig] = jwt.split(".") as [string, string, string];
    const ok = crypto
      .createVerify("RSA-SHA256")
      .update(`${h}.${c}`)
      .verify(publicKey, Buffer.from(sig, "base64url"));
    expect(ok).toBe(true);
    expect(JSON.parse(Buffer.from(c, "base64url").toString())).toMatchObject({
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/spreadsheets",
      exp: 1_700_003_600,
    });
  });

  it("parses spreadsheet URLs", () => {
    expect(spreadsheetId("https://docs.google.com/spreadsheets/d/abc_DEF-123/edit#gid=0")).toBe(
      "abc_DEF-123"
    );
    expect(spreadsheetId(" abc ")).toBe("abc");
  });

  it("creates the tab, writes a header to an empty sheet, then appends rows", async () => {
    const { f, calls } = fakeFetch((url) => {
      if (url.includes("oauth2")) return { access_token: "tok" };
      if (url.includes("fields=sheets")) return { sheets: [{ properties: { title: "Sheet1" } }] };
      if (url.includes("/values/") && !url.includes(":append")) return {};
      return {};
    });
    const r = await googleSheetsExporter.export(source([entry(1), entry(2)]), {
      config: { spreadsheet: "sid", sheet: "Leads", serviceAccount: JSON.stringify(sa) },
      fetch: f,
    });
    const kinds = calls.map((c) =>
      c.url.includes("oauth2")
        ? "token"
        : c.url.includes(":batchUpdate")
          ? "addSheet"
          : c.url.includes(":append")
            ? "append"
            : c.url.includes("fields=")
              ? "meta"
              : "read"
    );
    expect(kinds).toEqual(["token", "meta", "addSheet", "read", "append", "append"]);
    const header = (calls[4]!.body as { values: string[][] }).values[0]!;
    expect(header.slice(0, 3)).toEqual(["Name", "Category", "Phone"]);
    expect((calls[5]!.body as { values: unknown[][] }).values).toHaveLength(2);
    expect(r).toEqual({ exported: 2, location: "https://docs.google.com/spreadsheets/d/sid" });
  });

  it("validates the service account key", () => {
    expect(googleSheetsExporter.validate({ spreadsheet: "x", serviceAccount: "{}" })).toMatch(
      /client_email/
    );
    expect(
      googleSheetsExporter.validate({ spreadsheet: "x", serviceAccount: JSON.stringify(sa) })
    ).toBeNull();
  });
});
