import { useEffect, useRef, useState, type RefObject } from "react";

type Play = "waiting" | "playing" | undefined;

/**
 * Plays a scene once, when it first comes into view. Until the script runs, with reduced motion, or
 * when the scene is already on screen at load, the state is undefined and the scene stands finished.
 */
export default function usePlayOnce<T extends Element>(): [RefObject<T | null>, Play] {
  const ref = useRef<T>(null);
  const [play, setPlay] = useState<Play>();

  useEffect(() => {
    const scene = ref.current;
    if (
      !scene ||
      scene.getBoundingClientRect().top < window.innerHeight ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return undefined;
    }
    setPlay("waiting");
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setPlay("playing");
          observer.disconnect();
        }
      },
      { rootMargin: "0px 0px -20% 0px" },
    );
    observer.observe(scene);
    return () => observer.disconnect();
  }, []);

  return [ref, play];
}
