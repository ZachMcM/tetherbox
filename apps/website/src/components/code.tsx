import { cn } from "@tetherbox/ui/lib/utils";

const tokenPattern =
  /(\/\/.*$)|("(?:[^"\\]|\\.)*")|\b(const|let|await|async|for|of|return|if|import|type|from|export|default|function|new)\b|\b(\d+)\b|([A-Za-z_$][\w$]*)(?=\()|([A-Za-z_$][\w$]*)(?=\s*:)/g;

const tokenClasses = [
  "text-muted-foreground/70 italic",
  "text-[oklch(0.82_0.11_150)]",
  "text-[oklch(0.75_0.12_300)]",
  "text-[oklch(0.82_0.12_70)]",
  "text-[oklch(0.8_0.1_230)]",
  "text-foreground/90",
];

function highlight(line: string) {
  const parts: { text: string; className?: string }[] = [];
  let last = 0;

  for (const match of line.matchAll(tokenPattern)) {
    const index = match.index;
    const group = match.slice(1).findIndex((value) => value !== undefined);

    if (index > last) parts.push({ text: line.slice(last, index) });

    const className = tokenClasses[group];

    parts.push(className === undefined ? { text: match[0] } : { text: match[0], className });
    last = index + match[0].length;
  }

  if (last < line.length) parts.push({ text: line.slice(last) });

  return parts;
}

export function Code({
  code,
  className,
  lineNumbers = false,
  highlightLines = [],
}: {
  code: string;
  className?: string;
  lineNumbers?: boolean;
  highlightLines?: number[];
}) {
  const lines = code.replace(/\n$/, "").split("\n");

  return (
    <pre className={cn("overflow-x-auto font-mono text-[12px] leading-[1.7]", className)}>
      <code>
        {lines.map((line, index) => (
          <span
            key={index}
            className={cn(
              "block pr-4",
              highlightLines.includes(index + 1) && "bg-foreground/[0.04]",
            )}
          >
            {lineNumbers && (
              <span className="inline-block w-8 pr-3 text-right text-muted-foreground/40 select-none">
                {index + 1}
              </span>
            )}
            {highlight(line).map((part, partIndex) => (
              <span key={partIndex} className={part.className ?? "text-foreground/75"}>
                {part.text}
              </span>
            ))}
            {line === "" && " "}
          </span>
        ))}
      </code>
    </pre>
  );
}
