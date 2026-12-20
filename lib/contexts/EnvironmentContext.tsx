"use client";

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
} from "react";
import { unwrapApiResponse } from "@/lib/api-errors";

export interface EnvironmentContextEnvironment {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  status: string;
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
  selectedEnvironment: EnvironmentContextEnvironment | null;
  environments: EnvironmentContextEnvironment[];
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

  const [selectedEnvironmentId, setSelectedEnvironmentIdState] = useState<string | null>(
    null,
  );
  const [selectedEnvironment, setSelectedEnvironment] = useState<EnvironmentContextEnvironment | null>(
    null,
  );
  const [environments, setEnvironments] = useState<EnvironmentContextEnvironment[]>([]);
  const [loading, setLoading] = useState(true);

  const setSelectedEnvironmentId = useCallback(
    (id: string | null) => {
      setSelectedEnvironmentIdState(id);
      if (id) {
        localStorage.setItem(storageKey, id);
      } else {
        localStorage.removeItem(storageKey);
      }
    },
    [storageKey],
  );

  const refreshEnvironments = useCallback(async (): Promise<void> => {
    try {
      const res = await fetch("/api/environments");
      if (res.ok) {
        const data = await res.json();
        const environmentsList = unwrapApiResponse<EnvironmentContextEnvironment[]>(data) || [];
        setEnvironments(environmentsList);
      }
    } catch (error) {
      console.error("Failed to load environments:", error);
    }
  }, []);

  useEffect(() => {
    async function init() {
      setLoading(true);
      await refreshEnvironments();
      setLoading(false);
    }
    init();
  }, [refreshEnvironments]);

  useEffect(() => {
    if (environments.length > 0 && !selectedEnvironmentId) {
      const savedId = localStorage.getItem(storageKey);
      if (savedId && environments.some((e) => e.id === savedId)) {
        setSelectedEnvironmentIdState(savedId);
      }
    }
  }, [environments, storageKey, selectedEnvironmentId]);

  useEffect(() => {
    if (selectedEnvironmentId) {
      const env = environments.find((e) => e.id === selectedEnvironmentId);
      setSelectedEnvironment(env || null);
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

export function useEnvironmentContext(): EnvironmentContextState {
  const context = useContext(EnvironmentContext);
  if (!context) {
    throw new Error(
      "useEnvironmentContext must be used within an EnvironmentContextProvider",
    );
  }
  return context;
}

export function formatEnvironmentDateRange(
  startDate: string,
  endDate: string,
): string {
  const start = new Date(startDate);
  const end = new Date(endDate);

  const startMonth = start.toLocaleDateString("en-US", { month: "short" });
  const endMonth = end.toLocaleDateString("en-US", { month: "short" });
  const startDay = start.getDate();
  const endDay = end.getDate();

  if (startMonth === endMonth) {
    return `${startMonth} ${startDay}-${endDay}`;
  }
  return `${startMonth} ${startDay} - ${endMonth} ${endDay}`;
}
