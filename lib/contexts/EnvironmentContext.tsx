"use client";

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
} from "react";
import { apiGet } from "@/lib/api/client";
import { formatDayOfMonth, formatMonth } from "@/lib/utils/date-format";

export interface EnvironmentSummary {
  id: string;
  festivalId: string;
  name: string;
  startDate: string;
  endDate: string;
  status: string;
  adminPasswordSet?: boolean;
  memberPasswordSet?: boolean;
  config?: {
    bufferDaysBefore?: number;
    bufferDaysAfter?: number;
    minShiftsPerPerson?: number;
    [key: string]: unknown;
  };
  _count?: {
    shifts?: number;
    [key: string]: unknown;
  };
}

export interface EnvironmentContextState {
  selectedEnvironmentId: string | null;
  selectedEnvironment: EnvironmentSummary | null;
  environments: EnvironmentSummary[];
  loading: boolean;
  setSelectedEnvironmentId: (id: string | null) => void;
  refreshEnvironments: () => Promise<void>;
}

const EnvironmentContext = createContext<EnvironmentContextState | null>(null);

const STORAGE_KEY_USER = "selectedEnvironmentId";
const STORAGE_KEY_ADMIN = "adminSelectedEnvironmentId";

interface EnvironmentContextProviderProps {
  isAdmin: boolean;
  children: React.ReactNode;
}

export function EnvironmentContextProvider({
  isAdmin,
  children,
}: EnvironmentContextProviderProps) {
  const storageKey = isAdmin ? STORAGE_KEY_ADMIN : STORAGE_KEY_USER;
  // The selected trade is shared between /app and /admin; both keys are written so older tabs keep working.
  const otherStorageKey = isAdmin ? STORAGE_KEY_USER : STORAGE_KEY_ADMIN;

  const [selectedEnvironmentId, setSelectedEnvironmentIdState] = useState<string | null>(
    null,
  );
  const [selectedEnvironment, setSelectedEnvironment] = useState<EnvironmentSummary | null>(
    null,
  );
  const [environments, setEnvironments] = useState<EnvironmentSummary[]>([]);
  const [loading, setLoading] = useState(true);

  const setSelectedEnvironmentId = useCallback(
    (id: string | null) => {
      setSelectedEnvironmentIdState(id);
      if (id) {
        localStorage.setItem(storageKey, id);
        localStorage.setItem(otherStorageKey, id);
      } else {
        localStorage.removeItem(storageKey);
        localStorage.removeItem(otherStorageKey);
      }
    },
    [storageKey, otherStorageKey],
  );

  const refreshEnvironments = useCallback(async (): Promise<void> => {
    try {
      const environmentsList = (await apiGet<EnvironmentSummary[]>("/api/environments")) || [];
      setEnvironments(environmentsList);
    } catch (error) {
      console.error("Failed to load environments:", error);
    }
  }, []);

  // Load events on mount
  useEffect(() => {
    async function init() {
      setLoading(true);
      await refreshEnvironments();
      setLoading(false);
    }
    init();
  }, [refreshEnvironments]);

  // Restore selection after events are loaded
  useEffect(() => {
    if (environments.length > 0 && !selectedEnvironmentId) {
      const savedId = localStorage.getItem(storageKey) ?? localStorage.getItem(otherStorageKey);
      if (savedId && environments.some((e) => e.id === savedId)) {
        setSelectedEnvironmentIdState(savedId);
      }
    }
  }, [environments, storageKey, otherStorageKey, selectedEnvironmentId]);

  // Update selectedEnvironment when ID or events list changes
  useEffect(() => {
    if (selectedEnvironmentId) {
      const event = environments.find((e) => e.id === selectedEnvironmentId);
      setSelectedEnvironment(event || null);
    } else {
      setSelectedEnvironment(null);
    }
  }, [selectedEnvironmentId, environments]);

  return (
    <EnvironmentContext.Provider
      value={{
        selectedEnvironmentId,
        selectedEnvironment,
        environments,
        loading,
        setSelectedEnvironmentId,
        refreshEnvironments,
      }}
    >
      {children}
    </EnvironmentContext.Provider>
  );
}

/**
 * Consumer hook — must be used within EnvironmentContextProvider.
 * The `isAdmin` parameter is accepted for backward compatibility but ignored;
 * admin vs user behavior is determined by the provider wrapping the layout.
 */
export function useEnvironmentContext(): EnvironmentContextState {
  const context = useContext(EnvironmentContext);
  if (!context) {
    throw new Error(
      "useEnvironmentContext must be used within an EnvironmentContextProvider",
    );
  }
  return context;
}

/**
 * Format event dates for display (e.g., "26-29 Jun")
 */
export function formatEnvironmentDateRange(
  startDate: string,
  endDate: string,
): string {
  const start = new Date(startDate);
  const end = new Date(endDate);

  const startMonth = formatMonth(start);
  const endMonth = formatMonth(end);
  const startDay = formatDayOfMonth(start);
  const endDay = formatDayOfMonth(end);

  if (startMonth === endMonth) {
    return `${startDay}-${endDay} ${startMonth}`;
  }
  return `${startDay} ${startMonth} - ${endDay} ${endMonth}`;
}
