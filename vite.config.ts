import { defineConfig } from "vite";

export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          "react-runtime": ["react", "react/jsx-runtime", "react-dom/client"],
        },
      },
    },
  },
});
