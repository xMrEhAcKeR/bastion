export function CodeSnippet({ snippet, line }: { snippet: string; line?: number | null }) {
  if (!snippet) return null;

  return (
    <div className="snippet">
      <div className="snippet-head">
        <span>{line != null ? `Line ${line}` : "Snippet"}</span>
        <span>redacted</span>
      </div>
      <pre>
        <code>{snippet}</code>
      </pre>
    </div>
  );
}
