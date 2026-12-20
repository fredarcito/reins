export async function loadMessages(locale: string): Promise<{ greeting: string }> {
  const loaded = await import(`../locales/${locale}`);
  return loaded.default;
}
