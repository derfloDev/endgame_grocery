// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const srcDir = path.resolve(import.meta.dirname, "..");
const read = (relativePath: string) => readFileSync(path.resolve(srcDir, relativePath), "utf8");

describe("sheet action footers", () => {
  it("gives cancel and the primary action the same width", () => {
    expect(read("styles/shared.css")).toMatch(
      /\.sheet-actions\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*1fr 1fr;/s
    );
  });

  for (const sheet of [
    "components/NewListSheet/NewListSheet.tsx",
    "components/RenameListSheet/RenameListSheet.tsx",
    "components/AddItemSheet/AddItemSheet.tsx",
    "components/ui/ConfirmSheet/ConfirmSheet.tsx"
  ]) {
    it(`puts cancel first and the primary action last in ${path.basename(sheet)}`, () => {
      const source = read(sheet);
      const footer = source.slice(source.indexOf("sheet-actions"));

      expect(footer).toMatch(/common\.cancel[\s\S]*eg-btn-(primary|danger)/);
    });
  }
});
