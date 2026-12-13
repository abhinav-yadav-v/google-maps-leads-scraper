import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  CAMPAIGN_CSV_HEADERS,
  fileStem,
  leadsToCsv,
  leadsToGeoJson,
  writeCampaignCsv,
  writeCampaignGeoJson,
} from "./campaign-export";
import { emptyEntry } from "./scraper/entry";

const lead = (title: string, chunk: string) => ({
  entry: { ...emptyEntry(), title, category: "Software company", emails: ["a@b.sa"] },
  chunk,
});

describe("leadsToCsv", () => {
  it("starts with a byte-order mark and the headers, then one row per lead with its chunk last", () => {
    const csv = leadsToCsv([lead("شركة برمجيات", "Chunk 1"), lead("Acme, Inc.", "Chunk 2")]);
    expect(csv.startsWith("﻿")).toBe(true);
    const lines = csv.slice(1).trimEnd().split("\n");
    expect(lines[0]).toBe(CAMPAIGN_CSV_HEADERS.join(","));
    expect(lines).toHaveLength(3);
    expect(lines[1]!.endsWith(",Chunk 1")).toBe(true);
    expect(lines[1]).toContain("شركة برمجيات");
    expect(lines[2]).toContain('"Acme, Inc."'); // commas are quoted
  });

  it("is just the header for no leads", () => {
    expect(leadsToCsv([]).slice(1).trimEnd()).toBe(CAMPAIGN_CSV_HEADERS.join(","));
  });
});

describe("fileStem", () => {
  it("makes a safe file name", () => {
    expect(fileStem("Riyadh IT / software: 2026")).toBe("Riyadh-IT-software-2026");
    expect(fileStem("   ")).toBe("campaign");
    expect(fileStem("../../etc/passwd")).not.toContain("/");
  });
});

describe("writeCampaignCsv", () => {
  it("creates the folder and writes the file", () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "cexp-")), "a", "b.csv");
    expect(writeCampaignCsv(file, [lead("X", "Chunk 1")])).toBe(file);
    expect(fs.readFileSync(file, "utf-8")).toContain("Chunk 1");
  });
});

describe("leadsToGeoJson & writeCampaignGeoJson", () => {
  it("writes valid RFC 7946 features with campaign_chunk and omits unlocated leads", () => {
    const located = {
      entry: {
        ...emptyEntry(),
        placeId: "ChIJ-sp",
        title: "Imobiliária Centro",
        latitude: -23.55052,
        longitude: -46.633308,
      },
      chunk: "Centro",
    };
    const unlocated = lead("Sem Coordenada", "Norte");
    const res = leadsToGeoJson([located, unlocated]);
    expect(res.exported).toBe(1);
    expect(res.skipped).toBe(1);

    const parsed = JSON.parse(res.json) as {
      type: string;
      features: Array<{
        id?: string;
        geometry: { type: string; coordinates: [number, number] };
        properties: Record<string, unknown>;
      }>;
    };
    expect(parsed.type).toBe("FeatureCollection");
    expect(parsed.features).toHaveLength(1);
    expect(parsed.features[0]).toMatchObject({
      id: "ChIJ-sp",
      geometry: { type: "Point", coordinates: [-46.633308, -23.55052] },
      properties: { name: "Imobiliária Centro", campaign_chunk: "Centro" },
    });

    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "cexp-geo-")), "a", "b.geojson");
    const written = writeCampaignGeoJson(file, [located, unlocated]);
    expect(written).toEqual({ path: file, exported: 1, skipped: 1 });
    expect(JSON.parse(fs.readFileSync(file, "utf-8")).features).toHaveLength(1);
  });
});
