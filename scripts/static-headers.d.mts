import type { CspManifest } from "./csp-manifest.mjs";

export const HEADERS_FILE: string;
export const MAX_RULES: number;
export const MAX_LINE_LENGTH: number;

export function indexingEnabled(
  env?: Readonly<Record<string, string | undefined>>,
): boolean;

export function indexingOfBuild(robotsText: string): boolean;

export interface HeadersInput {
  manifest: Pick<CspManifest, "routes" | "fallback">;
  indexing: boolean;
}

export function renderHeadersFile(input: HeadersInput): string;

export interface HeaderRule {
  pattern: string;
  headers: { name: string; value: string }[];
  detach: string[];
}

export function parseHeadersFile(text: string): {
  rules: HeaderRule[];
  problems: string[];
};
export function ruleMatches(pattern: string, pathname: string): boolean;
export function checkHeadersFile(text: string, input: HeadersInput): string[];
export function writeHeadersFile(
  outDirectory: string,
  manifest: HeadersInput["manifest"],
  indexing: boolean,
): { text: string; problems: string[] };
