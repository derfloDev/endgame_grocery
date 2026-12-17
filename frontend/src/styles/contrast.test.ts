import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const stylesDir = path.dirname(fileURLToPath(import.meta.url));
const tokensSource = readFileSync(path.resolve(stylesDir, "tokens.css"), "utf8");
const sharedSource = readFileSync(path.resolve(stylesDir, "shared.css"), "utf8");
const emptyStateSource = readFileSync(
  path.resolve(stylesDir, "../components/ui/EmptyState/EmptyState.module.css"),
  "utf8"
);

function readToken(name: string): string {
  const match = tokensSource.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6});`));

  if (!match) {
    throw new Error(`Token --${name} is missing or not a 6-digit hex color.`);
  }

  return match[1];
}

function relativeLuminance(hex: string): number {
  const channels = [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16) / 255);
  const [red, green, blue] = channels.map((value) =>
    value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  );

  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrastRatio(foreground: string, background: string): number {
  const [lighter, darker] = [relativeLuminance(foreground), relativeLuminance(background)].sort((a, b) => b - a);

  return (lighter + 0.05) / (darker + 0.05);
}

describe("text color contrast", () => {
  const backgrounds = ["bg-base", "bg-surface", "bg-raised"];

  for (const textToken of ["text-primary", "text-secondary", "text-tertiary", "text-accent"]) {
    it(`keeps --${textToken} at WCAG AA (4.5:1) on every background`, () => {
      for (const background of backgrounds) {
        expect(contrastRatio(readToken(textToken), readToken(background))).toBeGreaterThanOrEqual(4.5);
      }
    });
  }

  it("keeps violet chip text readable on the tinted chip background", () => {
    // .eg-chip-purple: rgba(139, 43, 226, 0.12) over --bg-raised.
    const raised = readToken("bg-raised");
    const channels = [1, 3, 5].map((index) => Number.parseInt(raised.slice(index, index + 2), 16));
    const tinted = [139, 43, 226].map((value, index) => Math.round(0.12 * value + 0.88 * channels[index]));
    const tintedHex = `#${tinted.map((value) => value.toString(16).padStart(2, "0")).join("")}`;

    expect(contrastRatio(readToken("text-accent"), tintedHex)).toBeGreaterThanOrEqual(4.5);
    expect(sharedSource).toMatch(/\.eg-chip-purple\s*\{[^}]*color:\s*var\(--text-accent\);/s);
  });

  it("does not use the disabled color for empty state explanations", () => {
    expect(emptyStateSource).not.toContain("--text-disabled");
  });
});
