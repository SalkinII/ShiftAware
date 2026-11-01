import React from "react";
import "@testing-library/jest-dom/vitest";

// Vitest with jsdom needs React in scope for JSX when using preserve mode
(globalThis as unknown as { React: typeof React }).React = React;

// Node 26's experimental localStorage is undefined without --localstorage-file and shadows jsdom's, so tests get an in-memory one
if (typeof globalThis.localStorage?.getItem !== "function") {
  const items = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      get length() {
        return items.size;
      },
      clear: () => items.clear(),
      getItem: (key: string) => items.get(key) ?? null,
      key: (index: number) => [...items.keys()][index] ?? null,
      removeItem: (key: string) => {
        items.delete(key);
      },
      setItem: (key: string, value: string) => {
        items.set(key, String(value));
      },
    },
  });
}
