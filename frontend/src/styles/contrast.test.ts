import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const stylesDir = path.dirname(fileURLToPath(import.meta.url));
const tokensSource = readFileSync(path.resolve(stylesDir, "tokens.css"), "utf8");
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

  for (const textToken of ["text-primary", "text-secondary", "text-tertiary"]) {
    it(`keeps --${textToken} at WCAG AA (4.5:1) on every background`, () => {
      for (const background of backgrounds) {
        expect(contrastRatio(readToken(textToken), readToken(background))).toBeGreaterThanOrEqual(4.5);
      }
    });
  }

  it("does not use the disabled color for empty state explanations", () => {
    expect(emptyStateSource).not.toContain("--text-disabled");
  });
});
