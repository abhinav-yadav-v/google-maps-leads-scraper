/**
 * One CSV for a whole campaign: every business once, from every chunk, with a
 * column saying which chunk found it. Shared by the app's Export button and
 * the MCP `export_campaign` tool.
 */
import fs from "fs";
import path from "path";
import type { MergedLeads } from "./campaign-service";
import { entryToGeoJsonFeature, type GeoJsonFeature } from "./plugins/exporters/file";
import { escapeCsvField } from "./scraper/csv-writer";
import { CSV_HEADERS, entryToCsvRow } from "./scraper/entry";

export const CAMPAIGN_CSV_HEADERS = [...CSV_HEADERS, "campaign_chunk"];

/** A filesystem-safe file name stem from a campaign name. */
export function fileStem(name: string): string {
  const stem = name
    .normalize("NFKD")
    .replace(/[^\w\s.-]+/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 60);
  return stem || "campaign";
}

/** The CSV text: a UTF-8 byte-order mark first, so Excel reads Arabic and accents correctly. */
export function leadsToCsv(leads: MergedLeads["leads"]): string {
  const lines = [CAMPAIGN_CSV_HEADERS.map(escapeCsvField).join(",")];
  for (const { entry, chunk } of leads)
    lines.push([...entryToCsvRow(entry), chunk].map(escapeCsvField).join(","));
  return "﻿" + lines.join("\n") + "\n";
}

/** Write the campaign's merged leads to `filePath` (folders are created). Returns the path. */
export function writeCampaignCsv(filePath: string, leads: MergedLeads["leads"]): string {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, leadsToCsv(leads), "utf-8");
  return filePath;
}

/**
 * RFC 7946 GeoJSON FeatureCollection for a campaign's merged leads.
 * Leads without valid coordinates are omitted.
 */
export function leadsToGeoJson(leads: MergedLeads["leads"]): {
  json: string;
  exported: number;
  skipped: number;
} {
  const features: GeoJsonFeature[] = [];
  let skipped = 0;
  for (const { entry, chunk } of leads) {
    const feature = entryToGeoJsonFeature(entry, false, { campaign_chunk: chunk });
    if (!feature) {
      skipped++;
      continue;
    }
    features.push(feature);
  }
  return {
    json:
      '{\n"type": "FeatureCollection",\n"features": [\n' +
      features.map((f) => JSON.stringify(f)).join(",\n") +
      "\n]\n}\n",
    exported: features.length,
    skipped,
  };
}

/** Write the campaign's merged leads as GeoJSON to `filePath` (folders are created). */
export function writeCampaignGeoJson(
  filePath: string,
  leads: MergedLeads["leads"]
): { path: string; exported: number; skipped: number } {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const { json, exported, skipped } = leadsToGeoJson(leads);
  fs.writeFileSync(filePath, json, "utf-8");
  return { path: filePath, exported, skipped };
}
