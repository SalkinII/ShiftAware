"use client";

import { useCallback, useState } from "react";
import { useEnvironmentContext } from "@/lib/contexts/EnvironmentContext";

/**
 * The festival the setup page shows. A selected trade always decides it; the festival picker's
 * choice applies only while no trade is selected. Picking another festival clears a trade that
 * belongs to a different one, so the header and the setup page never disagree.
 */
export function useSetupFestival(): { festivalId: string | null; selectFestival: (id: string) => void } {
  const { selectedEnvironmentId, environments, setSelectedEnvironmentId } = useEnvironmentContext();
  const [pickedFestivalId, setPickedFestivalId] = useState<string | null>(null);

  // Read the trade from the list by id: the context's selectedEnvironment follows one render later.
  const tradeFestivalId =
    environments.find((environment) => environment.id === selectedEnvironmentId)?.festivalId ?? null;

  const selectFestival = useCallback(
    (id: string) => {
      setPickedFestivalId(id);
      if (tradeFestivalId && tradeFestivalId !== id) setSelectedEnvironmentId(null);
    },
    [tradeFestivalId, setSelectedEnvironmentId],
  );

  return { festivalId: tradeFestivalId ?? pickedFestivalId, selectFestival };
}
