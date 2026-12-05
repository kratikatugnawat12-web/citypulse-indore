"use client";

import type { ReactNode } from "react";

/**
 * Lightweight, XSS-safe editorial Markdown renderer tailored to CityPulse's typography.
 * Supports headings (### / ##), bold (**text**), italic (*text*), inline code (`code`),
 * bullet lists (- / *), numbered lists (1.), and blockquotes (>).
 */
function renderInline(text: string): ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
  return tokens.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-forest">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded-sm border border-line-subtle bg-surface-panel px-1.5 py-0.5 font-mono text-[11px] text-forest"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return (
        <em key={idx} className="italic text-ink-primary">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export function PulseMarkdown({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i] ?? "";
    const line = raw.trim();

    if (!line) {
      i += 1;
      continue;
    }

    if (line.startsWith("### ")) {
      blocks.push(
        <h3
          key={i}
          className="font-serif text-base font-medium tracking-tight text-forest first:mt-0 mt-3"
        >
          {renderInline(line.slice(4))}
        </h3>,
      );
      i += 1;
      continue;
    }

    if (line.startsWith("## ")) {
      blocks.push(
        <h2
          key={i}
          className="font-serif text-lg font-medium tracking-tight text-forest first:mt-0 mt-3"
        >
          {renderInline(line.slice(3))}
        </h2>,
      );
      i += 1;
      continue;
    }

    if (line.startsWith("> ")) {
      blocks.push(
        <blockquote
          key={i}
          className="border-l-2 border-gold bg-surface-panel/50 px-3 py-1.5 font-serif text-xs italic text-ink-secondary"
        >
          {renderInline(line.slice(2))}
        </blockquote>,
      );
      i += 1;
      continue;
    }

    // Bullet list
    if (/^[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^[-*]\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="space-y-1.5 pl-4 text-xs leading-relaxed text-ink-secondary">
          {items.map((item, idx) => (
            <li key={idx} className="relative pl-1.5 before:absolute before:-left-3 before:top-2 before:h-1 before:w-1 before:rounded-full before:bg-signal">
              {renderInline(item)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Numbered list
    if (/^\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ol
          key={`ol-${i}`}
          className="space-y-1.5 text-xs leading-relaxed text-ink-secondary"
        >
          {items.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2">
              <span className="mt-0.5 shrink-0 font-mono text-[10px] font-semibold text-signal">
                {String(idx + 1).padStart(2, "0")}.
              </span>
              <span className="flex-1">{renderInline(item)}</span>
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // Paragraph
    blocks.push(
      <p key={i} className="text-xs leading-[1.7] text-ink-secondary">
        {renderInline(line)}
      </p>,
    );
    i += 1;
  }

  return <div className="space-y-2">{blocks}</div>;
}
