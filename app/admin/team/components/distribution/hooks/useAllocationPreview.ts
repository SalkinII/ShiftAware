"use client";

import { useCallback, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { unwrapApiResponse } from "@/lib/api-errors";
import type {
  AllocationPreview,
  AllocationScope,
} from "@/lib/domain/allocation";

const ASSIGNMENTS_API = "/api/assignments";

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const json = await res.json();
    return json?.message || json?.error || fallback;
  } catch {
    return fallback;
  }
}

export function useAllocationPreview(environmentId: string) {
  const toast = useToast();
  const [preview, setPreview] = useState<AllocationPreview | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runPreview = useCallback(
    async (scope?: AllocationScope) => {
      setIsBusy(true);
      setError(null);
      try {
        const res = await fetch(ASSIGNMENTS_API, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            environmentId,
            dryRun: true,
            ...(scope ? { scope } : {}),
          }),
        });
        if (!res.ok) {
          const message = await readErrorMessage(res, "Failed to preview");
          setError(message);
          toast.error(message);
          return;
        }
        setPreview(unwrapApiResponse<AllocationPreview>(await res.json()));
      } catch {
        const message = "Failed to preview algorithm results";
        setError(message);
        toast.error(message);
      } finally {
        setIsBusy(false);
      }
    },
    [environmentId, toast],
  );

  const discard = useCallback(() => {
    setPreview(null);
    setError(null);
  }, []);

  const commit = useCallback(async (): Promise<boolean> => {
    if (!preview) return false;
    setIsBusy(true);
    setError(null);
    try {
      const res = await fetch(ASSIGNMENTS_API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          environmentId,
          dryRun: false,
          seed: preview.seed,
          inputHash: preview.inputHash,
          scope: preview.scope ?? undefined,
        }),
      });
      if (!res.ok) {
        const message = await readErrorMessage(res, "Failed to commit");
        setError(message);
        toast.error(message);
        setPreview(null);
        return false;
      }
      setPreview(null);
      window.dispatchEvent(
        new CustomEvent("shiftaware:cache-invalidate", {
          detail: { keys: ["assignments", "shifts"] },
        }),
      );
      return true;
    } catch {
      const message = "Failed to commit assignments";
      setError(message);
      toast.error(message);
      setPreview(null);
      return false;
    } finally {
      setIsBusy(false);
    }
  }, [environmentId, preview, toast]);

  return { preview, isBusy, error, runPreview, commit, discard };
}
