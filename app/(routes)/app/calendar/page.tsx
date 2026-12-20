"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Calendar, Download, RefreshCw, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useToast } from "@/components/ui/Toast";
import dynamic from "next/dynamic";

// ssr:false prevents Next.js from server-rendering React Flow, which uses
// browser-only APIs (ResizeObserver, window) unavailable in the Node.js runtime.
const LaneCalendarCanvas = dynamic(
  () =>
    import("@/components/features/LaneCalendar/LaneCalendarCanvas").then(
      (m) => ({ default: m.LaneCalendarCanvas }),
    ),
  { ssr: false },
);
import { MyShiftsList } from "./components/MyShiftsList";
import { deriveLanesFromTemplates } from "@/lib/types/lane";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import { useCache } from "@/lib/cache/useCache";
import { invalidateEventCache } from "@/lib/cache/invalidateEventCache";
import { ShiftPreferencePanel } from "@/components/features/ShiftPropertiesPanel/ShiftPreferencePanel";
import { useEnvironmentContext } from "@/lib/contexts/EnvironmentContext";
import { unwrapApiResponse } from "@/lib/api-errors";
import { Skeleton, SkeletonList } from "@/components/ui/Skeleton";
import type { LaneCalendarCanvasHandle } from "@/components/features/LaneCalendar/LaneCalendarCanvas";
import type { MarkerLike } from "@/components/features/LaneCalendar/hooks/useMarkerNodes";

type CoverageState = "full" | "partial" | "empty";

interface Assignment {
  id: string;
  role: string;
  assignmentType: string;
  teamMember: { id: string; alias: string; avatarId: string };
  algorithmScore?: { overall?: number } | null;
  notes?: string | null;
}

interface Shift {
  id: string;
  type: string;
  templateId?: string | null;
  template?: { id: string; name: string } | null;
  startTime: string;
  endTime: string;
  priority: string;
  capacity: number;
  desirabilityScore?: number;
  assignments: Assignment[];
  requiredRoles?: { role: string; count: number }[];
  environment: { name: string; id: string };
}

const coverageLabels: Record<CoverageState, string> = {
  full: "Fully Staffed",
  partial: "Partially Staffed",
  empty: "Unstaffed",
};

// User Calendar View - Read-only schedule display
export default function UserCalendarPage() {
  const toast = useToast();
  const canvasRef = useRef<LaneCalendarCanvasHandle>(null);
  const { selectedEnvironmentId, selectedEnvironment } = useEnvironmentContext();
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [loading, setLoading] = useState(true);
  const [calendarView, setCalendarView] = useState<
    "my-shifts" | "full-schedule"
  >("my-shifts");
  const [, setCurrentEventDate] = useState<string>();
  const [selectedShift, setSelectedShift] = useState<Shift | null>(null);

  const [coverageFilter, setCoverageFilter] = useState<CoverageState | "all">(
    "all",
  );
  const [memberFilter, setMemberFilter] = useState<string>("all");

  // Swap request state
  const [swapModalOpen, setSwapModalOpen] = useState(false);
  const [swapFromAssignmentId, setSwapFromAssignmentId] = useState<
    string | null
  >(null);
  const [swapFromShift, setSwapFromShift] = useState<Shift | null>(null);
  const [availableShifts, setAvailableShifts] = useState<Shift[]>([]);
  const [swapRequests, setSwapRequests] = useState<
    Array<{
      id: string;
      fromAssignmentId: string;
      status: "PENDING" | "MATCHED" | "DECLINED" | "APPROVED";
    }>
  >([]);

  const eventStartDate = useMemo(
    () => (selectedEnvironment ? new Date(selectedEnvironment.startDate) : null),
    [selectedEnvironment?.startDate],
  );
  const eventEndDate = useMemo(
    () => (selectedEnvironment ? new Date(selectedEnvironment.endDate) : null),
    [selectedEnvironment?.endDate],
  );

  // Fetch templates for lane derivation
  const { data: eventTemplates } = useCache<any[]>({
    key: selectedEnvironmentId
      ? `event-templates-${selectedEnvironmentId}`
      : "event-templates-none",
    fetchFn: async () => {
      if (!selectedEnvironmentId) return [];
      const res = await fetch(`/api/environments/${selectedEnvironmentId}/templates`);
      if (!res.ok) return [];
      const json = await res.json();
      const result = unwrapApiResponse<{
        assigned?: any[];
        eventSpecific?: any[];
      }>(json);
      return [...(result?.assigned ?? []), ...(result?.eventSpecific ?? [])];
    },
    enabled: !!selectedEnvironmentId,
  });

  const derivedLanes = useMemo(() => {
    const fromTemplates = deriveLanesFromTemplates(eventTemplates ?? []);
    if (fromTemplates.length > 0) return fromTemplates;
    // No templates: single Unassigned lane so shifts can display
    if (shifts.length > 0) {
      return [
        {
          id: "unassigned",
          templateId: null,
          label: "Unassigned",
          color: "#6b7280",
          order: 0,
          type: "MOBILE_TEAM",
        },
      ];
    }
    return [];
  }, [eventTemplates, shifts.length]);

  // Use cache for shifts data
  const {
    data: cachedShifts,
    loading: cacheLoading,
    refetch: refetchShifts,
  } = useCache<Shift[]>({
    key: selectedEnvironmentId
      ? `calendar-shifts-${selectedEnvironmentId}`
      : "calendar-shifts-none",
    fetchFn: async () => {
      if (!selectedEnvironmentId) return [];
      const res = await fetch(`/api/shifts?environmentId=${selectedEnvironmentId}`);
      if (!res.ok) throw new Error("Failed to fetch shifts");
      const data = await res.json();
      return unwrapApiResponse<Shift[]>(data);
    },
    enabled: !!selectedEnvironmentId,
  });

  const { data: cachedMarkers } = useCache<MarkerLike[]>({
    key: selectedEnvironmentId ? `markers-${selectedEnvironmentId}` : "markers-none",
    fetchFn: async () => {
      if (!selectedEnvironmentId) return [];
      const res = await fetch(`/api/markers?environmentId=${selectedEnvironmentId}`);
      if (!res.ok) return [];
      const json = await res.json();
      return unwrapApiResponse<MarkerLike[]>(json);
    },
    enabled: !!selectedEnvironmentId,
  });
  const markers = Array.isArray(cachedMarkers) ? cachedMarkers : [];

  // Auto-refresh shift data every 30 seconds for live preference updates
  useEffect(() => {
    if (!selectedEnvironmentId) return;
    const interval = setInterval(() => {
      refetchShifts();
    }, 30_000);
    return () => clearInterval(interval);
  }, [selectedEnvironmentId, refetchShifts]);

  // Update shifts when cache data changes
  useEffect(() => {
    if (cachedShifts) {
      // Ensure shifts is always an array
      const shiftsArray = Array.isArray(cachedShifts) ? cachedShifts : [];
      setShifts(shiftsArray);
      setLoading(false);
    } else if (!cacheLoading) {
      setLoading(false);
    } else {
      setLoading(true);
    }
  }, [cachedShifts, cacheLoading]);

  // Set calendar anchor date based on selected event or fallback to earliest shift
  useEffect(() => {
    if (selectedEnvironment?.startDate) {
      setCurrentEventDate(
        format(new Date(selectedEnvironment.startDate), "yyyy-MM-dd"),
      );
    } else if (shifts.length > 0) {
      const earliest = shifts.reduce(
        (earliestDate: string | undefined, shift: Shift) => {
          const start = shift.startTime.split("T")[0];
          if (!earliestDate) return start;
          return new Date(start) < new Date(earliestDate)
            ? start
            : earliestDate;
        },
        undefined as string | undefined,
      );
      setCurrentEventDate(earliest);
    }
  }, [selectedEnvironment, shifts]);

  function coverageState(shift: Shift): CoverageState {
    const filled = shift.assignments?.length || 0;
    if (filled >= shift.capacity) return "full";
    if (filled > 0) return "partial";
    return "empty";
  }

  const memberOptions = useMemo(() => {
    const members = new Map<string, string>();
    shifts.forEach((shift) => {
      shift.assignments?.forEach((a) =>
        members.set(a.teamMember.id, a.teamMember.alias),
      );
    });
    return Array.from(members.entries()).sort((a, b) =>
      a[1].localeCompare(b[1]),
    );
  }, [shifts]);

  const filteredShifts = useMemo(() => {
    return shifts.filter((shift) => {
      const state = coverageState(shift);
      if (coverageFilter !== "all" && state !== coverageFilter) return false;
      if (memberFilter !== "all") {
        const hasMember = shift.assignments?.some(
          (a) => a.teamMember.id === memberFilter,
        );
        if (!hasMember) return false;
      }
      return true;
    });
  }, [shifts, coverageFilter, memberFilter]);

  function handleShiftClick(data: { id: string }) {
    const shift = filteredShifts.find((s) => s.id === data.id);
    setSelectedShift(shift || null);
  }

  function handleVoteWant(shiftId: string) {
    const memberId =
      typeof window !== "undefined"
        ? localStorage.getItem("selectedMemberId")
        : null;
    if (!memberId) {
      toast.error("Please select your identity first");
      return;
    }

    fetch("/api/preferences", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        teamMemberId: memberId,
        shiftId,
        wantLevel: "WANT",
      }),
    })
      .then(async (res) => {
        if (res.ok) {
          toast.success("Preference saved: Want this shift");
          if (selectedEnvironmentId) {
            invalidateEventCache(selectedEnvironmentId, "preferences", "shifts");
          }
          refetchShifts();
          refetchPreferences();
        } else {
          const error = await res.json();
          toast.error(error.message || "Failed to save preference");
        }
      })
      .catch((error) => {
        console.error("Failed to save preference:", error);
        toast.error("Failed to save preference");
      });
  }

  function handleVoteDontWant(shiftId: string) {
    const memberId =
      typeof window !== "undefined"
        ? localStorage.getItem("selectedMemberId")
        : null;
    if (!memberId) {
      toast.error("Please select your identity first");
      return;
    }

    fetch("/api/preferences", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        teamMemberId: memberId,
        shiftId,
        wantLevel: "DONT_WANT",
      }),
    })
      .then(async (res) => {
        if (res.ok) {
          toast.success("Preference saved: Don't want this shift");
          if (selectedEnvironmentId) {
            invalidateEventCache(selectedEnvironmentId, "preferences", "shifts");
          }
          refetchShifts();
          refetchPreferences();
        } else {
          const error = await res.json();
          toast.error(error.message || "Failed to save preference");
        }
      })
      .catch((error) => {
        console.error("Failed to save preference:", error);
        toast.error("Failed to save preference");
      });
  }

  function handleVoteNeutral(shiftId: string) {
    const memberId =
      typeof window !== "undefined"
        ? localStorage.getItem("selectedMemberId")
        : null;
    if (!memberId) {
      toast.error("Please select your identity first");
      return;
    }

    fetch(
      `/api/preferences?teamMemberId=${memberId}&shiftId=${shiftId}`,
      { method: "DELETE" },
    )
      .then(async (res) => {
        if (res.ok) {
          toast.success("Preference removed");
          if (selectedEnvironmentId) {
            invalidateEventCache(selectedEnvironmentId, "preferences", "shifts");
          }
          refetchPreferences();
        } else {
          const error = await res.json();
          toast.error(error.message || "Failed to remove preference");
        }
      })
      .catch(() => toast.error("Failed to remove preference"));
  }

  function handleRequestSwap(assignmentId: string) {
    setSwapFromAssignmentId(assignmentId);

    // Find the assignment to get the current shift and event
    const assignment = shifts
      .flatMap((s) =>
        (s.assignments || []).map((a) => ({
          ...a,
          shiftId: s.id,
          environmentId: s.environment.id,
          shift: s,
        })),
      )
      .find((a) => a.id === assignmentId);

    if (!assignment) {
      toast.error("Assignment not found");
      return;
    }

    setSwapFromShift(assignment.shift);

    // Fetch available shifts for swap (same event, different from current)
    fetch(`/api/shifts?environmentId=${assignment.environmentId}`)
      .then(async (res) => {
        if (res.ok) {
          const data = await res.json();
          const allShifts = unwrapApiResponse<Shift[]>(data) || [];
          // Filter out shifts user is already assigned to
          const memberId =
            typeof window !== "undefined"
              ? localStorage.getItem("selectedMemberId")
              : null;
          const available = allShifts.filter(
            (s) =>
              s.id !== assignment.shiftId &&
              !(s.assignments || []).some((a) => a.teamMember?.id === memberId),
          );
          setAvailableShifts(available);
          setSwapModalOpen(true);
        } else {
          toast.error("Failed to load available shifts");
        }
      })
      .catch((error) => {
        console.error("Failed to fetch shifts:", error);
        toast.error("Failed to load available shifts");
      });
  }

  function handleSubmitSwapRequest(toShiftId: string) {
    if (!swapFromAssignmentId) return;

    fetch("/api/swap-requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fromAssignmentId: swapFromAssignmentId,
        toShiftId,
      }),
    })
      .then(async (res) => {
        if (res.ok) {
          toast.success("Swap request submitted");
          fetchSwapRequests();
          setSwapModalOpen(false);
          setSwapFromAssignmentId(null);
          setSwapFromShift(null);
        } else {
          const error = await res.json();
          toast.error(error.message || "Failed to submit swap request");
        }
      })
      .catch((error) => {
        console.error("Failed to submit swap request:", error);
        toast.error("Failed to submit swap request");
      });
  }

  // Get current user ID from localStorage (set during identity selection).
  // Must use useState/useEffect — reading localStorage at render time causes a
  // server/client HTML mismatch (server has no window) and triggers a hydration error.
  const [userId, setUserId] = useState("");
  useEffect(() => {
    setUserId(localStorage.getItem("selectedMemberId") || "");
  }, []);

  function fetchSwapRequests() {
    if (!userId || !selectedEnvironmentId) return;
    fetch(`/api/swap-requests?memberId=${userId}&environmentId=${selectedEnvironmentId}`)
      .then(async (res) => {
        if (res.ok) {
          const data = await res.json();
          const requests = unwrapApiResponse<any[]>(data) || [];
          setSwapRequests(
            requests
              .filter(
                (r): r is typeof r & { status: "PENDING" | "MATCHED" | "DECLINED" | "APPROVED" } =>
                  r.status === "PENDING" ||
                  r.status === "MATCHED" ||
                  r.status === "DECLINED" ||
                  r.status === "APPROVED",
              )
              .map((r) => ({
                id: r.id,
                fromAssignmentId: r.fromAssignmentId,
                status: r.status,
              })),
          );
        }
      })
      .catch(console.error);
  }

  useEffect(() => {
    fetchSwapRequests();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, selectedEnvironmentId]);

  function handleCancelSwap(swapRequestId: string) {
    fetch(`/api/swap-requests/${swapRequestId}`, { method: "DELETE" })
      .then(async (res) => {
        if (res.ok) {
          toast.success("Swap request cancelled");
          fetchSwapRequests();
        } else {
          const error = await res.json();
          toast.error(error.message || "Failed to cancel swap request");
        }
      })
      .catch(() => toast.error("Failed to cancel swap request"));
  }

  async function handleExportPng() {
    if (!canvasRef.current) {
      toast.error("Canvas not available");
      return;
    }
    const dataUrl = await canvasRef.current.exportToPng();
    if (!dataUrl) {
      toast.error("Failed to export PNG — see browser console for details");
      return;
    }
    const link = document.createElement("a");
    link.download = `schedule-${selectedEnvironment?.name ?? "export"}.png`;
    link.href = dataUrl;
    link.click();
  }

  // Fetch preferences for vote panel and My Preferences section
  const shouldFetchPreferences = !!userId && !!selectedEnvironmentId;
  const { data: preferences, refetch: refetchPreferences } = useCache<
    Array<{ shiftId: string; wantLevel?: "WANT" | "DONT_WANT" }>
  >({
    key: shouldFetchPreferences
      ? `preferences-${userId}-${selectedEnvironmentId}`
      : "preferences-none",
    fetchFn: async () => {
      if (!userId) return [];
      const res = await fetch(`/api/preferences?teamMemberId=${userId}`);
      if (!res.ok) return [];
      const json = await res.json();
      const result =
        unwrapApiResponse<Array<{ shiftId: string; wantLevel?: string }>>(json);
      return result ?? [];
    },
    enabled: shouldFetchPreferences,
  });

  const preferencesWithShifts = useMemo(() => {
    if (!preferences || preferences.length === 0) return [];
    return preferences
      .filter(
        (p): p is { shiftId: string; wantLevel: "WANT" | "DONT_WANT" } =>
          !!p.wantLevel,
      )
      .map((p) => {
        const shift = shifts.find((s) => s.id === p.shiftId);
        if (!shift) return null;
        return {
          ...p,
          shift: {
            id: shift.id,
            type: shift.type,
            template: shift.template,
            startTime: shift.startTime,
            endTime: shift.endTime,
          },
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [preferences, shifts]);

  const userVoteForShift = useMemo(() => {
    if (!selectedShift || !preferences) return null;
    const pref = preferences.find((p) => p.shiftId === selectedShift.id);
    return (pref?.wantLevel as "WANT" | "DONT_WANT") || null;
  }, [selectedShift, preferences]);

  const preferenceMap = useMemo(() => {
    const map = new Map<string, "WANT" | "DONT_WANT">();
    (preferences ?? []).forEach((p) => {
      if (p.wantLevel) map.set(p.shiftId, p.wantLevel as "WANT" | "DONT_WANT");
    });
    return map;
  }, [preferences]);

  // Debug: log userId and assignment data for My Shifts
  useEffect(() => {
    if (shifts.length > 0) {
      const allAssignmentMemberIds = shifts.flatMap((s) =>
        (s.assignments || []).map((a) => a.teamMember?.id),
      );
      const uniqueIds = [...new Set(allAssignmentMemberIds)];
      if (!userId) {
        console.warn(
          "[My Shifts] No userId in localStorage (selectedMemberId). Re-select identity.",
        );
      } else if (!uniqueIds.includes(userId)) {
        console.warn(
          `[My Shifts] userId "${userId}" not found in ${uniqueIds.length} assigned member IDs:`,
          uniqueIds,
        );
      } else {
        console.info(
          `[My Shifts] userId "${userId}" matched. ${shifts.filter((s) => s.assignments?.some((a) => a.teamMember?.id === userId)).length} shifts assigned.`,
        );
      }
    }
  }, [shifts, userId]);

  if (!selectedEnvironmentId) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-center">
        <Calendar className="w-16 h-16 text-gray-400 mb-4" />
        <h2 className="text-xl font-bold text-gray-900 mb-2">
          No Event Selected
        </h2>
        <p className="text-gray-500 mb-6">
          Go to the identity page to select your event.
        </p>
        <a
          href="/app/identity"
          className="text-primary-600 font-medium hover:underline"
        >
          Go to Identity →
        </a>
      </div>
    );
  }

  if (loading && shifts.length === 0) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-64" variant="text" />
        <SkeletonList count={3} />
      </div>
    );
  }

  return (
    <div className="space-y-8 relative min-h-[700px]">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 tracking-tight">
            My Schedule
          </h1>
          <p className="text-gray-500 font-medium">
            View your shift assignments and team coverage
          </p>
          {selectedEnvironment && (
            <p className="text-xs text-gray-400 mt-1">
              Event:{" "}
              <span className="font-medium text-gray-600">
                {selectedEnvironment.name}
              </span>
              {" · "}
              <a
                href="/app/identity"
                className="text-primary-500 hover:underline"
                onClick={() => {
                  // Ensure EnvironmentSelectionStep shows list instead of auto-forwarding
                  const memberId = localStorage.getItem("selectedMemberId");
                  if (memberId) {
                    sessionStorage.setItem(
                      `shiftaware:environmentAutoForward:${memberId}`,
                      "done",
                    );
                  }
                }}
              >
                Change
              </a>
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <div className="bg-gray-100 rounded-xl p-1 flex">
            <button
              onClick={() => setCalendarView("my-shifts")}
              className={cn(
                "px-4 py-2 rounded-lg text-xs font-bold uppercase tracking-widest transition-all",
                calendarView === "my-shifts"
                  ? "bg-white text-gray-900 shadow-sm"
                  : "text-gray-500 hover:text-gray-700",
              )}
            >
              My Shifts
            </button>
            <button
              onClick={() => setCalendarView("full-schedule")}
              className={cn(
                "px-4 py-2 rounded-lg text-xs font-bold uppercase tracking-widest transition-all",
                calendarView === "full-schedule"
                  ? "bg-white text-gray-900 shadow-sm"
                  : "text-gray-500 hover:text-gray-700",
              )}
            >
              Full Schedule
            </button>
          </div>

          {calendarView === "full-schedule" && (
            <Button
              onClick={handleExportPng}
              variant="secondary"
              className="shadow-sm flex items-center gap-2"
            >
              <Download className="w-4 h-4" /> Export
            </Button>
          )}

          <Button
            onClick={() => refetchShifts()}
            variant="secondary"
            className="shadow-sm"
          >
            <RefreshCw className={cn("w-4 h-4", loading && "animate-spin")} />
          </Button>
        </div>
      </div>

      {calendarView === "my-shifts" ? (
        <MyShiftsList
          shifts={shifts}
          userId={userId}
          teamMemberId={userId ?? ""}
          preferences={preferencesWithShifts}
          eventStatus={selectedEnvironment?.status ?? "PLANNING"}
          onVoteWant={handleVoteWant}
          onVoteDontWant={handleVoteDontWant}
          onVoteNeutral={handleVoteNeutral}
          onRequestSwap={handleRequestSwap}
          onCancelSwap={handleCancelSwap}
          swapRequests={swapRequests}
        />
      ) : (
        <>
          <Card className="p-4 bg-white border border-gray-200 shadow-sm rounded-2xl">
            <div className="flex items-center gap-2 mb-4 text-sm font-semibold text-gray-700">
              <SlidersHorizontal className="w-4 h-4 text-primary-500" />
              Filters
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-xs font-black uppercase tracking-widest text-gray-500">
                  Coverage
                </label>
                <div className="flex gap-2 flex-wrap">
                  {(["all", "full", "partial", "empty"] as const).map(
                    (option) => (
                      <button
                        key={option}
                        onClick={() => setCoverageFilter(option)}
                        className={cn(
                          "px-3 py-2 text-xs font-bold rounded-xl border transition-colors",
                          coverageFilter === option
                            ? "border-primary-500 bg-primary-50 text-primary-700"
                            : "border-gray-200 text-gray-600 hover:border-primary-200 hover:text-primary-700",
                        )}
                      >
                        {option === "all" ? "All" : coverageLabels[option]}
                      </button>
                    ),
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-black uppercase tracking-widest text-gray-500">
                  Member
                </label>
                <select
                  value={memberFilter}
                  onChange={(e) => setMemberFilter(e.target.value)}
                  className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-700 bg-white focus:border-primary-400 focus:outline-none"
                >
                  <option value="all">All members</option>
                  {memberOptions.map(([id, alias]) => (
                    <option key={id} value={id}>
                      {alias}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </Card>

          {/* Desirability legend */}
          <div className="flex flex-wrap items-center gap-3 px-4 py-2 bg-white rounded-lg border border-gray-100 text-xs text-gray-600">
            <span className="font-medium">Shift Desirability:</span>
            <span className="inline-flex items-center gap-1">
              <span className="w-4 h-4 rounded bg-blue-400/30 inline-block" />
              1-2 = easier to get
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-4 h-4 rounded bg-gray-400/30 inline-block" />3 = moderate
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-4 h-4 rounded bg-orange-400/30 inline-block" />
              4-5 = popular, harder to get
            </span>
            {selectedEnvironment?.status !== "PLANNING" && (
              <>
                <span className="text-gray-300">|</span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-green-500 inline-block" />
                  you want this shift
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-red-500 inline-block" />
                  you don&apos;t want this shift
                </span>
                {(selectedEnvironment?.status === "ASSIGNING" ||
                  selectedEnvironment?.status === "FINALIZED" ||
                  selectedEnvironment?.status === "COMPLETED") && (
                  <span className="inline-flex items-center gap-1">
                    <span className="w-4 h-4 rounded-full border-2 border-green-500 inline-block" />
                    assigned to you
                  </span>
                )}
              </>
            )}
          </div>

          {selectedEnvironment?.status === "PLANNING" && (
            <div className="flex flex-col items-center justify-center py-20 text-gray-400">
              <Calendar className="w-12 h-12 mb-4" />
              <p className="text-lg font-medium">Schedule is being prepared</p>
              <p className="text-sm">Check back when shifts are published.</p>
            </div>
          )}

          {selectedEnvironment?.status === "ASSIGNING" && (
            <div className="bg-amber-50 border border-amber-200 px-4 py-2 rounded-lg text-sm text-amber-800">
              Assignments are in progress. You&apos;ll be notified when the
              schedule is finalized.
            </div>
          )}

          {selectedEnvironment?.status !== "PLANNING" && (
            <div
              className="flex flex-row rounded-2xl shadow-xl overflow-hidden"
              data-event-status={selectedEnvironment?.status}
              style={{
                backgroundColor: "var(--status-bg)",
                transition: "background-color 500ms",
                minHeight: 600,
              }}
            >
              <div className="flex-1 min-w-0">
                <LaneCalendarCanvas
                  ref={canvasRef}
                  shifts={filteredShifts}
                  markers={markers}
                  lanes={derivedLanes}
                  eventStart={eventStartDate}
                  eventEnd={eventEndDate}
                  environmentId={selectedEnvironmentId}
                  readOnly
                  selectedMemberId={userId || null}
                  onShiftSelected={(id) => {
                    if (id) handleShiftClick({ id });
                    else setSelectedShift(null);
                  }}
                  onVoteWant={
                    selectedEnvironment?.status === "OPEN_FOR_PREFERENCES"
                      ? handleVoteWant
                      : undefined
                  }
                  onVoteDontWant={
                    selectedEnvironment?.status === "OPEN_FOR_PREFERENCES"
                      ? handleVoteDontWant
                      : undefined
                  }
                  preferences={preferenceMap}
                />
              </div>

              {selectedShift &&
              selectedEnvironment?.status === "OPEN_FOR_PREFERENCES" ? (
                <div className="w-80 flex-shrink-0 overflow-y-auto">
                  <ShiftPreferencePanel
                    shift={{
                      ...selectedShift,
                      templateName: selectedShift.template?.name,
                      assignmentCount: selectedShift.assignments?.length ?? 0,
                    }}
                    teamMemberId={userId ?? ""}
                    currentVote={userVoteForShift}
                    onVoteWant={handleVoteWant}
                    onVoteDontWant={handleVoteDontWant}
                    onVoteNeutral={handleVoteNeutral}
                    onClose={() => setSelectedShift(null)}
                  />
                </div>
              ) : selectedShift ? (
                <div className="w-80 flex-shrink-0 border-l border-gray-200 overflow-y-auto bg-[var(--glass-bg)] backdrop-blur-[var(--glass-blur)]">
                  <div className="p-4 border-b border-gray-200 flex items-center justify-between">
                    <h3 className="text-sm font-bold text-gray-900">
                      {selectedShift.template?.name ??
                        selectedShift.type.replace(/_/g, " ")}
                    </h3>
                    <button
                      onClick={() => setSelectedShift(null)}
                      className="p-1 rounded hover:bg-gray-100 text-gray-400"
                    >
                      ×
                    </button>
                  </div>
                  <div className="p-4 space-y-4">
                    <div className="text-xs text-gray-500">
                      {format(new Date(selectedShift.startTime), "EEEE, MMM d")}
                      {" · "}
                      {format(
                        new Date(selectedShift.startTime),
                        "HH:mm",
                      )} – {format(new Date(selectedShift.endTime), "HH:mm")}
                    </div>
                    <div>
                      <p className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">
                        Assignments ({selectedShift.assignments?.length ?? 0}/
                        {selectedShift.capacity})
                      </p>
                      {selectedShift.assignments?.length > 0 ? (
                        <div className="space-y-2">
                          {selectedShift.assignments.map((a) => (
                            <div
                              key={a.id}
                              className="flex items-center gap-2 p-2 rounded-lg bg-gray-50"
                            >
                              <div className="w-8 h-8 rounded-lg bg-white shadow-sm flex items-center justify-center text-lg border border-gray-100">
                                {a.teamMember.avatarId}
                              </div>
                              <div>
                                <p className="text-xs font-bold text-gray-900">
                                  {a.teamMember.alias}
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-gray-400">
                          No assignments yet.
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="p-4 border-t border-gray-100">
                    <Button
                      variant="secondary"
                      onClick={() => setSelectedShift(null)}
                      className="w-full text-xs"
                    >
                      Close
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </>
      )}

      {/* Swap Request Modal — rendered regardless of active view */}
      {swapModalOpen && (
        <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-md z-[100] flex items-center justify-center p-4">
          <Card className="max-w-xl w-full bg-white border-none shadow-2xl rounded-3xl overflow-hidden">
            <div className="bg-primary-600 p-6 text-white">
              <h2 className="text-xl font-bold">Request Shift Swap</h2>
              {swapFromShift && (
                <p className="text-primary-200 text-xs font-semibold uppercase tracking-wider mt-1">
                  From:{" "}
                  <span className="text-white font-bold">
                    {swapFromShift.template?.name ??
                      swapFromShift.type.replace(/_/g, " ")}
                  </span>
                  {" · "}
                  {format(new Date(swapFromShift.startTime), "EEE dd.MM HH:mm")}
                  {" – "}
                  {format(new Date(swapFromShift.endTime), "HH:mm")}
                </p>
              )}
              <p className="text-primary-100 text-sm mt-2">
                Select the shift you'd like to swap to
              </p>
            </div>
            <div className="p-6 max-h-96 overflow-y-auto space-y-3">
              {availableShifts.length === 0 ? (
                <p className="text-gray-500 text-center py-8">
                  No available shifts to swap to
                </p>
              ) : (
                availableShifts.map((shift) => (
                  <button
                    key={shift.id}
                    onClick={() => handleSubmitSwapRequest(shift.id)}
                    className="w-full p-4 rounded-xl border border-gray-200 hover:border-primary-300 hover:bg-primary-50 transition-all text-left"
                  >
                    <div className="font-bold text-gray-900">
                      {shift.template?.name ?? shift.type.replace(/_/g, " ")}
                    </div>
                    <div className="text-sm text-gray-600 mt-1">
                      {format(
                        new Date(shift.startTime),
                        "EEE, dd.MM.yyyy HH:mm",
                      )}{" "}
                      -{format(new Date(shift.endTime), "HH:mm")}
                    </div>
                  </button>
                ))
              )}
            </div>
            <div className="p-6 border-t border-gray-100 flex justify-end">
              <Button
                variant="secondary"
                onClick={() => {
                  setSwapModalOpen(false);
                  setSwapFromAssignmentId(null);
                  setSwapFromShift(null);
                }}
              >
                Cancel
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
