/** The part of the bundler's import.meta.glob that locale-files.ts uses (tests supply the same shape). */
interface ImportMeta {
  glob<T>(pattern: string | string[], options: { eager: true; import: 'default' }): Record<string, T>;
  glob<T>(pattern: string | string[], options: { import: 'default' }): Record<string, () => Promise<T>>;
}
