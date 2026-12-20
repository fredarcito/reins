export function Badge({ tone }: { tone: 'ok' | 'down' }) {
  return <span data-tone={tone}>{tone}</span>;
}
