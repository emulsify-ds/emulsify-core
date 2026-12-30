import type { PluginOption } from 'vite';

export default async function plugins(): Promise<PluginOption[]> {
  const { default: tailwindcss } = await import('@tailwindcss/vite');
  return [tailwindcss()];
}

export function extendConfig() {
  return {
    css: {
      preprocessorOptions: {
        scss: { additionalData: '$badge-space: 12px;' },
      },
    },
  };
}
