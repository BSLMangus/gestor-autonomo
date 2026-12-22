/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

declare module "*.sql?raw" {
  const content: string;
  export default content;
}

declare module "pdfmake/build/vfs_fonts";

interface ImportMetaEnv {
  readonly VITE_WHISPER_MODEL_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Navigator {
  readonly deviceMemory?: number;
  readonly gpu?: unknown;
}
