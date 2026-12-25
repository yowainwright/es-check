import { useState, useEffect, useEffectEvent, useCallback } from "react";
import { useScrollAnimation } from "@/hooks/useScrollAnimation";
import type { AnimatedTerminalProps, TerminalDemo, TerminalLine, CodeBlockProps } from "./types";
import {
  DEFAULT_TYPING_SPEED,
  DEFAULT_LOOP,
  DEFAULT_PAUSE_DURATION,
  INTERSECTION_OBSERVER_OPTIONS,
} from "./constants";
import { useTypingAnimation } from "./useTypingAnimation";
import { useLineProcessor } from "./useLineProcessor";

export function AnimatedTerminal({
  demos,
  loop = DEFAULT_LOOP,
  typingSpeed = DEFAULT_TYPING_SPEED,
  onComplete,
  autoStart = true,
}: AnimatedTerminalProps) {
  const { threshold } = INTERSECTION_OBSERVER_OPTIONS;
  const { ref, isVisible } = useScrollAnimation(threshold, { immediate: !autoStart });
  const { currentLine, visibleLines, moveToNextLine } = useDemoLines(demos, loop, onComplete);
  const activeLine = isVisible ? currentLine : undefined;
  const { isTyping, setIsTyping } = useLineProcessor(activeLine, visibleLines, moveToNextLine);
  const text = currentLine?.text ?? "";
  const { displayedText, isComplete } = useTypingAnimation(text, typingSpeed, isTyping);

  useEffect(() => {
    const lineFinished = isComplete && isTyping;
    if (!lineFinished) return;
    setIsTyping(false);
    moveToNextLine();
  }, [isComplete, isTyping, moveToNextLine, setIsTyping]);

  return (
    <div ref={ref}>
      <CompletedLines lines={visibleLines} />
      <CodeBlock isTyping={isTyping} currentLine={currentLine} displayedText={displayedText} />
    </div>
  );
}

function useDemoLines(demos: TerminalDemo[], loop: boolean, onComplete?: () => void) {
  const [demoIndex, setDemoIndex] = useState(0);
  const [lineIndex, setLineIndex] = useState(0);
  const demo = demos[demoIndex];
  const currentLine = demo?.lines[lineIndex];
  const visibleLines = demo?.lines.slice(0, lineIndex) ?? [];
  const moveToNextLine = useCallback(() => setLineIndex(lineIndex + 1), [lineIndex]);

  const moveToNextDemo = useEffectEvent(() => {
    const isLastDemo = demoIndex === demos.length - 1;
    const finished = isLastDemo && !loop;
    if (finished) {
      onComplete?.();
      return;
    }
    const nextIndex = isLastDemo ? 0 : demoIndex + 1;
    setDemoIndex(nextIndex);
    setLineIndex(0);
  });

  const atEnd = lineIndex > 0 && lineIndex === demo?.lines.length;
  const pause = demo?.pauseAfter ?? DEFAULT_PAUSE_DURATION;
  useEffect(() => {
    if (!atEnd) return;
    const timer = setTimeout(moveToNextDemo, pause);
    return () => clearTimeout(timer);
  }, [atEnd, pause]);

  return { currentLine, visibleLines, moveToNextLine };
}

function CompletedLines({ lines }: { lines: TerminalLine[] }) {
  return lines.map(({ prefix = "", className = "", text }, index) => (
    <pre key={index} data-prefix={prefix} className={className}>
      <code dangerouslySetInnerHTML={{ __html: text }} />
    </pre>
  ));
}

export const CodeBlock = ({ isTyping, currentLine, displayedText }: CodeBlockProps) => {
  const isInactive = !isTyping || !currentLine;
  if (isInactive) return;
  const dataPrefix = currentLine.prefix ?? "";
  const className = currentLine.className ?? "";
  const text = { __html: displayedText };
  return (
    <pre data-prefix={dataPrefix} className={className}>
      <code>
        <span dangerouslySetInnerHTML={text} />
        <span className="cursor" />
      </code>
    </pre>
  );
};

export type { AnimatedTerminalProps, TerminalDemo, TerminalLine, CodeBlockProps } from "./types";
