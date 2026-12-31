import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

const useHttps = process.env.VITE_HTTPS === '1';
const buildVersion = new Date().toISOString();

function versionManifestPlugin(version: string): Plugin {
  return {
    name: 'piano-studio-version-manifest',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify({ version }),
      });
    },
  };
}

export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(buildVersion),
  },
  plugins: [
    react(),
    tailwindcss(),
    versionManifestPlugin(buildVersion),
    ...(useHttps ? [basicSsl()] : []),
  ],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
