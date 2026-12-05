import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "/",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    assetsInlineLimit: 0,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "vendor-react", test: /node_modules[\\/](?:react|react-dom|scheduler)[\\/]/ },
            { name: "vendor-katex", test: /node_modules[\\/](?:katex|rehype-katex)[\\/]/ },
            { name: "vendor-markdown", test: /node_modules[\\/](?:react-markdown|remark-|rehype-|unified|mdast-|hast-|micromark|unist-|vfile)/ },
          ],
        },
      },
    },
  },
  server: { host: "127.0.0.1" },
});
