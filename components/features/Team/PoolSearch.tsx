"use client";

import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/Input";
import { unwrapApiResponse } from "@/lib/api-errors";

export interface PoolMember {
  id: string;
  alias: string;
}

interface PoolSearchProps {
  environmentId: string;
  excludeIds: string[];
  onPick: (member: PoolMember) => void;
}

const MIN_CHARS = 2;
const DEBOUNCE_MS = 250;

export function PoolSearch({ environmentId, excludeIds, onPick }: PoolSearchProps) {
  const [text, setText] = useState("");
  // null: no completed search for the current text
  const [results, setResults] = useState<PoolMember[] | null>(null);
  const [failed, setFailed] = useState(false);
  const requestId = useRef(0);

  useEffect(() => {
    const term = text.trim();
    const current = ++requestId.current;
    if (term.length < MIN_CHARS) {
      setResults(null);
      setFailed(false);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/members?environmentId=${encodeURIComponent(environmentId)}&pool=${encodeURIComponent(term)}`,
        );
        if (current !== requestId.current) return;
        if (!res.ok) {
          setFailed(true);
          setResults(null);
          return;
        }
        const json = await res.json();
        if (current !== requestId.current) return;
        setFailed(false);
        setResults(unwrapApiResponse<PoolMember[]>(json) || []);
      } catch {
        if (current === requestId.current) {
          setFailed(true);
          setResults(null);
        }
      }
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      requestId.current++;
    };
  }, [text, environmentId]);

  const visible = (results ?? []).filter((m) => !excludeIds.includes(m.id));

  return (
    <div className="space-y-2">
      <Input
        label="Find someone by alias"
        value={text}
        onChange={(e) => setText(e.target.value)}
        autoComplete="off"
      />
      {failed && (
        <p className="text-sm text-red-600">Search failed. Try again.</p>
      )}
      {!failed && results !== null && visible.length === 0 && (
        <p className="text-sm text-gray-500">No one with that alias</p>
      )}
      {visible.length > 0 && (
        <ul className="space-y-1">
          {visible.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => onPick({ id: m.id, alias: m.alias })}
                className="w-full p-2 rounded-lg border border-gray-200 hover:border-primary-300 hover:bg-primary-50 text-left text-sm"
              >
                {m.alias}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
