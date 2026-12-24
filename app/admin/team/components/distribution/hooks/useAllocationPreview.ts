"use client";

import { useCallback, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { apiFetch, ApiRequestError } from "@/lib/api/client";
import { invalidateCache } from "@/lib/cache/invalidateCache";
import type {
  AllocationPreview,
  AllocationScope,
} from "@/lib/domain/allocation";

const ASSIGNMENTS_API = "/api/assignments";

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
        const previewResult = await apiFetch<AllocationPreview>(ASSIGNMENTS_API, {
          method: "POST",
          body: {
            environmentId,
            dryRun: true,
            ...(scope ? { scope } : {}),
          },
        });
        setPreview(previewResult);
      } catch (err) {
        if (err instanceof ApiRequestError) {
          const message = err.message || "Failed to preview";
          setError(message);
          toast.error(message);
          return;
        }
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
      await apiFetch(ASSIGNMENTS_API, {
        method: "POST",
        body: {
          environmentId,
          dryRun: false,
          seed: preview.seed,
          inputHash: preview.inputHash,
          scope: preview.scope ?? undefined,
        },
      });
      setPreview(null);
      invalidateCache("assignments", "shifts");
      return true;
    } catch (err) {
      if (err instanceof ApiRequestError) {
        const message = err.message || "Failed to commit";
        setError(message);
        toast.error(message);
        setPreview(null);
        return false;
      }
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
