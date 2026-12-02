// Bundles the app into one executable so it runs from any folder
// (bunfig preload only applies when bun runs inside this project).
import solidPlugin from "@opentui/solid/bun-plugin"

const result = await Bun.build({
  entrypoints: ["./src/index.tsx"],
  target: "bun",
  plugins: [solidPlugin],
  compile: { outfile: "./dist/agy-tui" },
})
if (!result.success) {
  for (const log of result.logs) console.error(log)
  process.exit(1)
}
console.log("built dist/agy-tui")
