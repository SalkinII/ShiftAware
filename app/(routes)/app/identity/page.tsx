"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { User, Plus } from "lucide-react";
import { apiFetch, apiGet, ApiRequestError } from "@/lib/api/client";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { useEnvironmentContext } from "@/lib/contexts/EnvironmentContext";
import { useAuthSummary } from "@/lib/auth-client";
import { MemberList } from "./components/MemberList";
import { CreateProfileForm } from "./components/CreateProfileForm";
import { EnvironmentSelectionStep } from "./components/EnvironmentSelectionStep";
import { AttributePromptModal } from "@/components/features/Identity/AttributePromptModal";
import { parseStoredAttributeValue } from "@/lib/utils/attribute-value";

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
      const { missing, answers } = await apiGet<{
        missing: any[];
        answers: any[];
      }>(`/api/environments/${environmentId}/members/${selectedMemberId}/missing-attributes`);

      if (missing.length > 0) {
        const initial: Record<string, unknown> = {};
        for (const v of answers) {
          initial[v.definition.name] = parseStoredAttributeValue(v.value);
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
    await Promise.all(
      Object.entries(values).map(([key, value]) =>
        apiFetch(`/api/members/${memberId}/attributes`, {
          method: "POST",
          body: { environmentId, key, value },
        }),
      ),
    );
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
    let newMemberId: string;
    try {
      const data = await apiFetch<{ id: string }>("/api/members", {
        method: "POST",
        body: profileData,
      });
      newMemberId = data.id;
    } catch (error) {
      if (error instanceof ApiRequestError) {
        console.error("Failed to create profile:", error);
        alert(error.message || "Failed to create profile");
      } else {
        console.error("Failed to create profile:", error);
        alert("Failed to create profile");
      }
      return;
    }

    // POST /api/members already registers the profile in its trade; only the answers remain.
    // A failed answer must not make the flow look like profile creation failed, because
    // retrying would hit the alias conflict.
    let attributeError: string | null = null;
    if (profileData.attributes && Object.keys(profileData.attributes).length > 0) {
      try {
        await submitAttributeAnswers(
          newMemberId,
          profileData.environmentId,
          profileData.attributes,
        );
      } catch (error) {
        attributeError =
          error instanceof Error ? error.message : "Could not save all attributes";
      }
    }

    setSelectedMemberId(newMemberId);
    setShowCreateForm(false);
    setShowEventSelection(true);
    if (attributeError) {
      alert(
        `Profile created, but some attributes could not be saved: ${attributeError}. You can complete them after selecting a trade.`,
      );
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
