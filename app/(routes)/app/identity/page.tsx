"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { User, Plus } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { useEnvironmentContext } from "@/lib/contexts/EnvironmentContext";
import { useAuthSummary } from "@/lib/auth-client";
import { MemberList } from "./components/MemberList";
import { CreateProfileForm } from "./components/CreateProfileForm";
import { EnvironmentSelectionStep } from "./components/EnvironmentSelectionStep";
import { AttributePromptModal } from "@/components/features/Identity/AttributePromptModal";

export default function IdentityPage() {
  const router = useRouter();
  const { selectedEnvironmentId, setSelectedEnvironmentId: setContextEventId, environments } = useEnvironmentContext();
  const tradeWindowOf = (environmentId: string | null) => {
    const environment = environments.find((e) => e.id === environmentId);
    return environment ? { start: environment.startDate, end: environment.endDate } : undefined;
  };
  const { accessibleEnvironmentIds } = useAuthSummary();
  // Profiles are listed and created in one trade: the one the session chose, else the first one it reaches
  const reachable = accessibleEnvironmentIds === "all" ? null : accessibleEnvironmentIds;
  const identityEnvironmentId =
    selectedEnvironmentId && (reachable === null || reachable.includes(selectedEnvironmentId))
      ? selectedEnvironmentId
      : (reachable?.[0] ?? null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [showEventSelection, setShowEventSelection] = useState(false);
  const [showAttributeModal, setShowAttributeModal] = useState(false);
  const [pendingEventId, setPendingEventId] = useState<string | null>(null);
  const [missingDefinitions, setMissingDefinitions] = useState<any[]>([]);
  const [initialAttributeValues, setInitialAttributeValues] = useState<
    Record<string, unknown>
  >({});

  const handleSelectMember = (memberId: string) => {
    setSelectedMemberId(memberId);
    setShowEventSelection(true);
  };

  const proceedToCalendar = (environmentId: string) => {
    if (selectedMemberId) {
      localStorage.setItem("selectedMemberId", selectedMemberId);
      setContextEventId(environmentId);
      router.push("/app/calendar");
    }
  };

  const handleEnvironmentSelected = async (environmentId: string) => {
    if (!selectedMemberId) return;

    try {
      const res = await fetch(
        `/api/environments/${environmentId}/members/${selectedMemberId}/missing-attributes`,
      );
      const { missing, answers } = res.ok
        ? (await res.json()).data
        : { missing: [], answers: [] };

      if (missing.length > 0) {
        const initial: Record<string, unknown> = {};
        for (const v of answers) {
          try {
            initial[v.definition.name] = JSON.parse(v.value);
          } catch {
            initial[v.definition.name] = v.value;
          }
        }
        setMissingDefinitions(missing);
        setInitialAttributeValues(initial);
        setPendingEventId(environmentId);
        setShowAttributeModal(true);
      } else {
        proceedToCalendar(environmentId);
      }
    } catch {
      proceedToCalendar(environmentId);
    }
  };

  const submitAttributeAnswers = async (
    memberId: string,
    environmentId: string,
    values: Record<string, unknown>,
  ) => {
    for (const [key, value] of Object.entries(values)) {
      await fetch(`/api/members/${memberId}/attributes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ environmentId, key, value }),
      });
    }
  };

  const handleAttributeSubmit = async (attributes: Record<string, unknown>) => {
    if (!selectedMemberId || !pendingEventId) return;

    await submitAttributeAnswers(selectedMemberId, pendingEventId, attributes);

    setShowAttributeModal(false);
    setPendingEventId(null);
    setMissingDefinitions([]);
    proceedToCalendar(pendingEventId);
  };

  const handleBackToMemberSelection = () => {
    setSelectedMemberId(null);
    setShowEventSelection(false);
  };

  const handleCreateProfile = async (profileData: any) => {
    try {
      const res = await fetch("/api/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(profileData),
      });

      if (res.ok) {
        const data = await res.json();
        const newMemberId = data.data.id;

        // POST /api/members already registers the profile in its trade; only the answers remain
        if (profileData.attributes && Object.keys(profileData.attributes).length > 0) {
          await submitAttributeAnswers(
            newMemberId,
            profileData.environmentId,
            profileData.attributes,
          );
        }

        setSelectedMemberId(newMemberId);
        setShowCreateForm(false);
        setShowEventSelection(true);
      } else {
        const error = await res.json();
        console.error("Failed to create profile:", error);
        alert(error.message || "Failed to create profile");
      }
    } catch (error) {
      console.error("Failed to create profile:", error);
      alert("Failed to create profile");
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <div className="w-full max-w-4xl space-y-6">
        {!showEventSelection ? (
          <>
            <div className="text-center">
              <div className="flex items-center justify-center mb-4">
                <div className="w-16 h-16 rounded-full bg-primary-100 flex items-center justify-center">
                  <User className="w-8 h-8 text-primary-600" />
                </div>
              </div>
              <h1 className="text-3xl font-bold text-gray-900 mb-2">
                Select Your Identity
              </h1>
              <p className="text-gray-500">
                Choose your profile to view your shifts and preferences
              </p>
            </div>

            {!showCreateForm ? (
              <div className="space-y-4">
                <MemberList environmentId={identityEnvironmentId} onSelectMember={handleSelectMember} />

                <Card className="p-6 text-center border-2 border-dashed border-gray-300 hover:border-primary-400 transition-colors">
                  <Button
                    variant="ghost"
                    onClick={() => setShowCreateForm(true)}
                    className="w-full"
                  >
                    <Plus className="w-5 h-5 mr-2" />
                    Create New Profile
                  </Button>
                </Card>
              </div>
            ) : (
              <Card className="p-6">
                <div className="flex items-center justify-between mb-6">
                  <h2 className="text-xl font-bold text-gray-900">
                    Create New Profile
                  </h2>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowCreateForm(false)}
                  >
                    Cancel
                  </Button>
                </div>
                {identityEnvironmentId ? (
                  <CreateProfileForm
                    environmentId={identityEnvironmentId}
                    onSubmit={handleCreateProfile}
                    tradeWindow={tradeWindowOf(identityEnvironmentId)}
                  />
                ) : (
                  <p className="text-sm text-gray-500">
                    Join a trade with its password before creating a profile.
                  </p>
                )}
              </Card>
            )}
          </>
        ) : (
          <>
            <EnvironmentSelectionStep
              memberId={selectedMemberId!}
              onEnvironmentSelected={handleEnvironmentSelected}
              onBack={handleBackToMemberSelection}
            />
            {showAttributeModal && missingDefinitions.length > 0 && (
              <AttributePromptModal
                definitions={missingDefinitions}
                initialValues={initialAttributeValues}
                tradeWindow={tradeWindowOf(pendingEventId)}
                onSubmit={handleAttributeSubmit}
                onCancel={() => {
                  setShowAttributeModal(false);
                  setPendingEventId(null);
                  setMissingDefinitions([]);
                }}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}
