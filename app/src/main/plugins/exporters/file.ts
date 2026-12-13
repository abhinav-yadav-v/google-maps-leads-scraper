/**
 * File exporters: CSV (the full 42-column format, Excel-friendly), JSON,
 * NDJSON and GeoJSON (RFC 7946 FeatureCollection). All stream from the
 * checkpoint DB page by page.
 */
import fs from "fs";
import { escapeCsvField } from "../../scraper/csv-writer";
import { CSV_HEADERS, entryToCsvRow, type Entry } from "../../scraper/entry";
import { toLead } from "../lead";
import type { ExportContext, ExporterPlugin, ExportResult, LeadSource } from "../types";

const ALL: ExporterPlugin["meta"]["platforms"] = ["darwin", "win32", "linux"];

async function streamToFile(
  source: LeadSource,
  ctx: ExportContext,
  o: { head?: string; tail?: string; row: (e: Entry, index: number) => string }
): Promise<ExportResult> {
  if (!ctx.filePath) throw new Error("No destination file chosen.");
  const out = fs.createWriteStream(ctx.filePath, { encoding: "utf-8" });
  const write = async (chunk: string) => {
    if (!out.write(chunk)) await new Promise<void>((r) => out.once("drain", () => r()));
  };
  let n = 0;
  try {
    if (o.head) await write(o.head);
    for await (const batch of source.batches(1000)) {
      if (ctx.signal?.aborted) throw new Error("Export cancelled");
      await write(batch.map((e) => o.row(e, n++)).join(""));
      ctx.onProgress?.(n, source.total);
    }
    if (o.tail) await write(o.tail);
  } finally {
    await new Promise<void>((resolve, reject) =>
      out.end((err?: Error | null) => (err ? reject(err) : resolve()))
    );
  }
  return { exported: n, location: ctx.filePath };
}

export const csvExporter: ExporterPlugin = {
  meta: {
    id: "csv",
    kind: "exporter",
    name: "CSV file",
    description:
      "All 42 columns. UTF-8 with BOM so Excel opens Arabic and accented text correctly.",
    licence: "built-in",
    platforms: ALL,
  },
  target: "file",
  fileExtension: "csv",
  configFields: [],
  status: () => ({ available: true }),
  validate: () => null,
  export: (source, ctx) =>
    streamToFile(source, ctx, {
      head: "﻿" + CSV_HEADERS.map(escapeCsvField).join(",") + "\n",
      row: (e) => entryToCsvRow(e).map(escapeCsvField).join(",") + "\n",
    }),
};

export const jsonExporter: ExporterPlugin = {
  meta: {
    id: "json",
    kind: "exporter",
    name: "JSON file",
    description:
      "An array of compact lead objects (name, contact details, socials, rating, coordinates).",
    licence: "built-in",
    platforms: ALL,
  },
  target: "file",
  fileExtension: "json",
  configFields: [
    {
      key: "full",
      label: "Include every field (reviews, images, hours)",
      type: "boolean",
      default: false,
    },
  ],
  status: () => ({ available: true }),
  validate: () => null,
  export: (source, ctx) =>
    streamToFile(source, ctx, {
      head: "[\n",
      tail: "\n]\n",
      row: (e, i) => (i > 0 ? ",\n" : "") + JSON.stringify(ctx.config.full ? e : toLead(e)),
    }),
};

export const ndjsonExporter: ExporterPlugin = {
  meta: {
    id: "ndjson",
    kind: "exporter",
    name: "NDJSON file",
    description: "One full lead per line, for jq, BigQuery, DuckDB or a data pipeline.",
    licence: "built-in",
    platforms: ALL,
  },
  target: "file",
  fileExtension: "ndjson",
  configFields: [],
  status: () => ({ available: true }),
  validate: () => null,
  export: (source, ctx) => streamToFile(source, ctx, { row: (e) => JSON.stringify(e) + "\n" }),
};

/**
 * Whether (lat, lon) is a usable WGS 84 coordinate.
 * Treats (0, 0) ("Null Island") as missing, since the parser defaults absent
 * coordinates to 0.
 */
export function hasValidCoordinates(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180 &&
    !(lat === 0 && lon === 0)
  );
}

export interface GeoJsonFeature {
  type: "Feature";
  id?: string;
  geometry: {
    type: "Point";
    coordinates: [number, number];
  };
  properties: Record<string, unknown>;
}

/**
 * Convert an Entry into an RFC 7946 GeoJSON Point Feature, or null when the
 * entry has no valid coordinates.
 */
export function entryToGeoJsonFeature(
  e: Entry,
  full = false,
  extraProperties?: Record<string, unknown>
): GeoJsonFeature | null {
  if (!hasValidCoordinates(e.latitude, e.longitude)) return null;
  const id = e.placeId || e.dataId || undefined;
  const base = (full ? e : toLead(e)) as unknown as Record<string, unknown>;
  const properties = extraProperties ? { ...base, ...extraProperties } : base;
  return {
    type: "Feature",
    ...(id ? { id } : {}),
    geometry: {
      type: "Point",
      coordinates: [e.longitude, e.latitude],
    },
    properties,
  };
}

export const geojsonExporter: ExporterPlugin = {
  meta: {
    id: "geojson",
    kind: "exporter",
    name: "GeoJSON file",
    description:
      "Georeferenced RFC 7946 FeatureCollection (WGS 84) for QGIS, Kepler.gl, PostGIS and GIS tools. Leads without valid coordinates are omitted.",
    licence: "built-in",
    platforms: ALL,
  },
  target: "file",
  fileExtension: "geojson",
  configFields: [
    {
      key: "full",
      label: "Include every field (reviews, images, hours)",
      type: "boolean",
      default: false,
    },
  ],
  status: () => ({ available: true }),
  validate: () => null,
  export: async (source, ctx) => {
    if (!ctx.filePath) throw new Error("No destination file chosen.");
    const out = fs.createWriteStream(ctx.filePath, { encoding: "utf-8" });
    const write = async (chunk: string) => {
      if (!out.write(chunk)) await new Promise<void>((r) => out.once("drain", () => r()));
    };
    const full = Boolean(ctx.config.full);
    let seen = 0;
    let exported = 0;
    try {
      await write('{\n"type": "FeatureCollection",\n"features": [\n');
      for await (const batch of source.batches(1000)) {
        if (ctx.signal?.aborted) throw new Error("Export cancelled");
        let chunk = "";
        for (const e of batch) {
          seen++;
          const feature = entryToGeoJsonFeature(e, full);
          if (!feature) continue;
          chunk += (exported > 0 ? ",\n" : "") + JSON.stringify(feature);
          exported++;
        }
        if (chunk) await write(chunk);
        ctx.onProgress?.(seen, source.total);
      }
      await write("\n]\n}\n");
    } finally {
      await new Promise<void>((resolve, reject) =>
        out.end((err?: Error | null) => (err ? reject(err) : resolve()))
      );
    }
    return { exported, location: ctx.filePath };
  },
};
