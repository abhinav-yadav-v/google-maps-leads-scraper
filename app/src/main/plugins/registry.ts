/**
 * The plugin registry: every built-in plugin, looked up by kind and id.
 * Selecting an id that is unknown or unavailable falls back to the default
 * with a reason, so a stale setting can never stop a job from starting.
 */
import { BROWSER_ENGINES, patchrightChrome } from "./browser-engines";
import { csvExporter, geojsonExporter, jsonExporter, ndjsonExporter } from "./exporters/file";
import { googleSheetsExporter } from "./exporters/google-sheets";
import { hubspotExporter } from "./exporters/hubspot";
import { webhookExporter } from "./exporters/webhook";
import { HTTP_CLIENTS, nodeFetchClient } from "./http-clients";
import {
  platformStatus,
  type AnyPlugin,
  type BrowserEnginePlugin,
  type BrowserRole,
  type ExporterPlugin,
  type HttpClientPlugin,
  type InstallablePlugin,
  type PluginInfo,
  type PluginStatus,
} from "./types";

export const EXPORTERS: readonly ExporterPlugin[] = [
  csvExporter,
  jsonExporter,
  ndjsonExporter,
  geojsonExporter,
  webhookExporter,
  hubspotExporter,
  googleSheetsExporter,
];

export function allPlugins(): AnyPlugin[] {
  return [...HTTP_CLIENTS, ...BROWSER_ENGINES, ...EXPORTERS];
}

/** Platform check first, then the plugin's own (package/binary) check. */
export function statusOf(p: AnyPlugin): PluginStatus {
  return platformStatus(p.meta) ?? p.status();
}

export function pluginInfo(p: AnyPlugin): PluginInfo {
  const info: PluginInfo = { ...p.meta, status: statusOf(p) };
  if ("roles" in p) info.roles = p.roles;
  if ("installable" in p && p.installable) {
    info.installable = true;
    info.installSizeHint = p.installSizeHint;
  }
  if ("target" in p) {
    info.target = p.target;
    info.fileExtension = p.fileExtension;
    info.configFields = p.configFields;
  }
  return info;
}

export function listPlugins(): PluginInfo[] {
  return allPlugins().map(pluginInfo);
}

export interface Resolved<T> {
  plugin: T;
  /** Set when the requested plugin couldn't be used and the default was picked. */
  fallbackReason?: string;
}

function resolve<T extends AnyPlugin>(
  list: readonly T[],
  id: string | undefined,
  fallback: T,
  accept: (p: T) => boolean = () => true
): Resolved<T> {
  if (!id || id === fallback.meta.id) return { plugin: fallback };
  const p = list.find((x) => x.meta.id === id);
  if (!p) return { plugin: fallback, fallbackReason: `Unknown plugin "${id}"` };
  if (!accept(p)) return { plugin: fallback, fallbackReason: `${p.meta.name} can't be used here` };
  const st = statusOf(p);
  if (!st.available)
    return { plugin: fallback, fallbackReason: `${p.meta.name} unavailable: ${st.reason ?? ""}` };
  return { plugin: p };
}

export function resolveHttpClient(id: string | undefined): Resolved<HttpClientPlugin> {
  return resolve(HTTP_CLIENTS, id, nodeFetchClient);
}

export function resolveBrowserEngine(
  id: string | undefined,
  role: BrowserRole
): Resolved<BrowserEnginePlugin> {
  return resolve(BROWSER_ENGINES, id, patchrightChrome, (p) => p.roles.includes(role));
}

export function getInstallable(
  id: string
): (BrowserEnginePlugin & Required<InstallablePlugin>) | undefined {
  const p = BROWSER_ENGINES.find((e) => e.meta.id === id);
  return p?.installable ? (p as BrowserEnginePlugin & Required<InstallablePlugin>) : undefined;
}

export function getExporter(id: string): ExporterPlugin | undefined {
  return EXPORTERS.find((e) => e.meta.id === id);
}
