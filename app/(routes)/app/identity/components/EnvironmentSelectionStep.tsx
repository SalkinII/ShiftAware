"use client";

import { useState, useEffect } from "react";
import { ArrowLeft, Calendar, CheckCircle } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";

export type EntryRoute =
  | { type: "join" }
  | { type: "direct"; environmentId: string }
  | { type: "picker" };

export function resolveEntryRoute(
  registrations: { environmentId: string; festivalId: string }[],
): EntryRoute {
  if (registrations.length === 0) return { type: "join" };
  if (registrations.length === 1) return { type: "direct", environmentId: registrations[0].environmentId };
  return { type: "picker" };
}

interface EnvironmentSummary {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  status: string;
}

interface EnvironmentSelectionStepProps {
  memberId: string;
  onEnvironmentSelected: (environmentId: string) => void;
  onBack: () => void;
}

export function EnvironmentSelectionStep({
  memberId,
  onEnvironmentSelected,
  onBack,
}: EnvironmentSelectionStepProps) {
  const [environments, setEvents] = useState<EnvironmentSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [allEnvironments, setAllEnvironments] = useState<EnvironmentSummary[]>([]);
  const [showAllEnvironments, setShowAllEnvironments] = useState(false);

  useEffect(() => {
    fetchRegisteredEnvironments();
    fetchAllEnvironments();
  }, [memberId]);

  async function fetchRegisteredEnvironments() {
    try {
      const res = await fetch(`/api/members/${memberId}`);
      if (res.ok) {
        const data = await res.json();
        const memberData = data.data;
        const registrations = memberData?.environmentRegistrations || [];
        const registeredEnvironments = registrations
          .filter((r: any) => r.environment)
          .map((r: any) => r.environment);
        setEvents(registeredEnvironments);

        // Auto-forward only on first visit, not when user navigated back
        const autoForwardKey = `shiftaware:environmentAutoForward:${memberId}`;
        if (
          registeredEnvironments.length === 1 &&
          !sessionStorage.getItem(autoForwardKey)
        ) {
          sessionStorage.setItem(autoForwardKey, "done");
          onEnvironmentSelected(registeredEnvironments[0].id);
        }
      } else {
        console.error("Failed to fetch member:", res.status);
      }
    } catch (error) {
      console.error("Failed to fetch registered environments:", error);
    } finally {
      setLoading(false);
    }
  }

  async function fetchAllEnvironments() {
    try {
      const res = await fetch("/api/environments");
      if (res.ok) {
        const data = await res.json();
        setAllEnvironments(data.data || []);
      }
    } catch (error) {
      console.error("Failed to fetch all environments:", error);
    }
  }

  const handleRegisterForEnvironment = async (environmentId: string) => {
    try {
      const res = await fetch(`/api/environments/${environmentId}/registrations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId }),
      });

      if (res.ok) {
        onEnvironmentSelected(environmentId);
      } else {
        const error = await res.json();
        alert(error.message || "Failed to register for environment");
      }
    } catch (error) {
      console.error("Failed to register for environment:", error);
      alert("Failed to register for environment");
    }
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  };

  const availableEnvironments = allEnvironments.filter(
    (environment) => !environments.find((e) => e.id === environment.id),
  );

  if (loading) {
    return (
      <Card className="p-8">
        <div className="animate-pulse space-y-4">
          <div className="h-6 bg-gray-200 rounded w-1/3" />
          <div className="h-20 bg-gray-200 rounded" />
          <div className="h-20 bg-gray-200 rounded" />
        </div>
      </Card>
    );
  }

  return (
    <>
      <div className="flex items-center gap-4 mb-6">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="w-4 h-4 mr-2" />
          Back
        </Button>
        <div className="flex-1 text-center">
          <h1 className="text-3xl font-bold text-gray-900 mb-2">
            Select Your Environment
          </h1>
          <p className="text-gray-500">Choose which environment you want to view</p>
        </div>
      </div>

      {environments.length > 0 && (
        <div className="space-y-4">
          <h2 className="text-lg font-semibold text-gray-900">
            Your Registered Events
          </h2>
          <div className="grid grid-cols-1 gap-4">
            {environments.map((environment) => (
              <Card
                key={environment.id}
                className="p-6 cursor-pointer transition-all hover:shadow-lg hover:scale-[1.02] hover:border-primary-300"
                onClick={() => onEnvironmentSelected(environment.id)}
              >
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-full bg-primary-100 flex items-center justify-center">
                    <Calendar className="w-6 h-6 text-primary-600" />
                  </div>
                  <div className="flex-1">
                    <h3 className="font-bold text-gray-900">{environment.name}</h3>
                    <p className="text-sm text-gray-500">
                      {formatDate(environment.startDate)} -{" "}
                      {formatDate(environment.endDate)}
                    </p>
                    <span
                      className={cn(
                        "inline-block text-xs font-semibold px-2 py-1 rounded mt-1",
                        environment.status === "ACTIVE"
                          ? "bg-green-100 text-green-700"
                          : environment.status === "PLANNING"
                            ? "bg-blue-100 text-blue-700"
                            : "bg-gray-100 text-gray-700",
                      )}
                    >
                      {environment.status}
                    </span>
                  </div>
                  <CheckCircle className="w-6 h-6 text-primary-600" />
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}

      {environments.length === 0 && !showAllEnvironments && (
        <Card className="p-8 text-center">
          <Calendar className="w-16 h-16 text-gray-400 mx-auto mb-4" />
          <h3 className="text-lg font-semibold text-gray-900 mb-2">
            No Events Found
          </h3>
          <p className="text-gray-500 mb-6">
            You haven't registered for any environments yet.
          </p>
          <Button variant="primary" onClick={() => setShowAllEnvironments(true)}>
            Browse Available Events
          </Button>
        </Card>
      )}

      {(showAllEnvironments || (environments.length > 0 && availableEnvironments.length > 0)) && (
        <div className="space-y-4 mt-8">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-gray-900">
              Available Events
            </h2>
            {environments.length > 0 && showAllEnvironments && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowAllEnvironments(false)}
              >
                Hide
              </Button>
            )}
          </div>
          <div className="grid grid-cols-1 gap-4">
            {availableEnvironments.map((environment) => (
              <Card
                key={environment.id}
                className="p-6 cursor-pointer transition-all hover:shadow-lg hover:scale-[1.02] hover:border-primary-300 border-2 border-dashed"
                onClick={() => handleRegisterForEnvironment(environment.id)}
              >
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center">
                    <Calendar className="w-6 h-6 text-gray-600" />
                  </div>
                  <div className="flex-1">
                    <h3 className="font-bold text-gray-900">{environment.name}</h3>
                    <p className="text-sm text-gray-500">
                      {formatDate(environment.startDate)} -{" "}
                      {formatDate(environment.endDate)}
                    </p>
                    <span
                      className={cn(
                        "inline-block text-xs font-semibold px-2 py-1 rounded mt-1",
                        environment.status === "ACTIVE"
                          ? "bg-green-100 text-green-700"
                          : environment.status === "PLANNING"
                            ? "bg-blue-100 text-blue-700"
                            : "bg-gray-100 text-gray-700",
                      )}
                    >
                      {environment.status}
                    </span>
                  </div>
                  <span className="text-sm text-primary-600 font-medium">
                    Register →
                  </span>
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
