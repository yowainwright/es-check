import { useEffect, useRef, useState } from "react";

export function useScrollAnimation(threshold = 0.1, { once = true, immediate = false } = {}) {
  const ref = useRef<HTMLDivElement>(null);
  const [isVisible, setIsVisible] = useState(immediate);
  const complete = once && isVisible;

  useEffect(() => {
    if (complete) return;
    if (immediate) {
      setIsVisible(true);
      return;
    }
    const element = ref.current;
    if (!element) return;

    const observer = new IntersectionObserver(([entry]) => setIsVisible(entry.isIntersecting), {
      threshold,
    });

    observer.observe(element);
    return observer.disconnect.bind(observer);
  }, [threshold, complete, immediate]);

  return { ref, isVisible };
}
