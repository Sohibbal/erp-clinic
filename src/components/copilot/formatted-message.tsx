'use client';

import React, { useEffect, useState } from 'react';

function sanitizeBotText(raw: string): string {
  let text = (raw || '')
    .replace(/\*{4,}/g, '**')
    .replace(/\*{3}/g, '**')
    .replace(/(\*\*)\s*(\*\*)/g, '');

  // Limit emoji count to at most 2 per message
  let emojiCount = 0;
  text = text.replace(/\p{Extended_Pictographic}/gu, (match) => {
    emojiCount += 1;
    return emojiCount <= 2 ? match : '';
  });

  return text;
}

function renderInline(line: string, keyPrefix: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      parts.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={`${keyPrefix}-b-${idx}`} className="font-semibold text-on-surface">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(
        <em key={`${keyPrefix}-i-${idx}`} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={`${keyPrefix}-c-${idx}`}
          className="px-1.5 py-0.5 rounded bg-surface-container text-[12px] font-mono text-primary"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIndex = regex.lastIndex;
    idx += 1;
  }

  if (lastIndex < line.length) {
    parts.push(line.slice(lastIndex));
  }
  return parts;
}

export function FormattedMessage({ text }: { text: string }) {
  const clean = sanitizeBotText(text);
  const lines = clean.split('\n');

  return (
    <div className="space-y-1 text-[13.5px] leading-relaxed break-words">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return <div key={idx} className="h-1" />;

        if (/^[-•*]\s+/.test(line)) {
          const content = line.replace(/^[-•*]\s+/, '');
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="text-primary font-bold mt-0.5">•</span>
              <span className="flex-1">{renderInline(content, `li-${idx}`)}</span>
            </div>
          );
        }

        return <p key={idx}>{renderInline(line, `p-${idx}`)}</p>;
      })}
    </div>
  );
}

export function TypewriterText({
  text,
  shouldAnimate,
  onComplete,
}: {
  text: string;
  shouldAnimate: boolean;
  onComplete?: () => void;
}) {
  const [visibleLen, setVisibleLen] = useState(shouldAnimate ? 0 : text.length);

  useEffect(() => {
    if (!shouldAnimate) {
      setVisibleLen(text.length);
      return;
    }

    setVisibleLen(0);
    const step = Math.max(2, Math.ceil(text.length / 45));
    const interval = setInterval(() => {
      setVisibleLen((prev) => {
        const next = prev + step;
        if (next >= text.length) {
          clearInterval(interval);
          onComplete?.();
          return text.length;
        }
        return next;
      });
    }, 18);

    return () => clearInterval(interval);
  }, [text, shouldAnimate, onComplete]);

  return <FormattedMessage text={text.slice(0, visibleLen)} />;
}
