import { defineConfig } from 'vite';

export default defineConfig({
  // サブフォルダへの配置（GitHub Pages など）でも動くよう、相対パスで出力する
  base: './',
  build: {
    target: 'es2023',
    sourcemap: false,
  },
});
