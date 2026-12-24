"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { EnvironmentSwitcher } from "@/components/ui/EnvironmentSwitcher";
import { useToast } from "@/components/ui/Toast";
import { AttributePromptModal } from "@/components/features/Identity/AttributePromptModal";
import { useEnvironmentContext, type EnvironmentSummary } from "@/lib/contexts/EnvironmentContext";
import { useMemberContext } from "@/lib/hooks/useMemberContext";
import { apiFetch, apiGet, ApiRequestError } from "@/lib/api/client";
import type { AttributeDefinitionLike } from "@/lib/utils/attribute-check";

interface PendingQuestions {
  environmentId: string;
  definitions: AttributeDefinitionLike[];
  initialValues: Record<string, unknown>;
}

export function MemberEnvironmentSwitcher() {
  const pathname = usePathname();
  const toast = useToast();
  const { selectedMemberId } = useMemberContext();
  const { environments, selectedEnvironment, setSelectedEnvironmentId, refreshEnvironments } = useEnvironmentContext();
  const [festivalNames, setFestivalNames] = useState<Record<string, string>>({});
  const [registeredIds, setRegisteredIds] = useState<string[] | null>(null);
  const [pendingQuestions, setPendingQuestions] = useState<PendingQuestions | null>(null);

  const loadMemberLists = useCallback(async () => {
    if (!selectedMemberId) return;
    const memberBody = await apiGet<{
      environmentRegistrations?: { environment: { id: string } | null }[];
    }>(`/api/members/${selectedMemberId}`).catch(() => null);
    const registrations = memberBody?.environmentRegistrations ?? [];
    setRegisteredIds(registrations.filter((r) => r.environment).map((r) => r.environment!.id));
  }, [selectedMemberId]);

  useEffect(() => {
    loadMemberLists();
  }, [loadMemberLists]);

  const festivalIdsKey = environments.map((e) => e.festivalId).join(",");

  useEffect(() => {
    apiGet<{ id: string; name: string }[]>("/api/festivals")
      .then((festivals) => {
        setFestivalNames(Object.fromEntries((festivals ?? []).map((f) => [f.id, f.name])));
      })
      .catch(() => setFestivalNames({}));
  }, [festivalIdsKey]);

  const pendingEnvironment = environments.find((e) => e.id === pendingQuestions?.environmentId);

  const toSummary = (environment: EnvironmentSummary) => ({
    id: environment.id,
    name: environment.name,
    festivalId: environment.festivalId,
    festivalName: festivalNames[environment.festivalId] ?? "",
    status: environment.status,
    shiftCount: environment._count?.shifts ?? 0,
  });

  // Admin pages manage every environment; a member sees the environments they joined and can join another by password
  const isMember =
    !pathname.startsWith("/admin") && Boolean(selectedMemberId) && registeredIds !== null;
  const myEnvironments = (
    isMember ? environments.filter((e) => registeredIds!.includes(e.id)) : environments
  ).map(toSummary);

  if (!isMember && myEnvironments.length === 0) return null;

  // Switching into an environment asks first for the questions the member has not answered
  async function enterEnvironment(environmentId: string) {
    let missing: AttributeDefinitionLike[];
    let answers: { definition: { name: string }; value: any }[];
    try {
      const data = await apiGet<{
        missing: AttributeDefinitionLike[];
        answers: { definition: { name: string }; value: any }[];
      }>(`/api/environments/${environmentId}/members/${selectedMemberId}/missing-attributes`);
      missing = data.missing;
      answers = data.answers;
    } catch {
      toast.error("Could not check this trade's questions. Try again.");
      return;
    }
    if (missing.length === 0) {
      setSelectedEnvironmentId(environmentId);
      return;
    }
    const initialValues: Record<string, unknown> = {};
    for (const answer of answers) {
      try {
        initialValues[answer.definition.name] = JSON.parse(answer.value);
      } catch {
        initialValues[answer.definition.name] = answer.value;
      }
    }
    setPendingQuestions({ environmentId, definitions: missing, initialValues });
  }

  async function submitAnswers(values: Record<string, unknown>) {
    if (!pendingQuestions || !selectedMemberId) return;
    const { environmentId } = pendingQuestions;
    for (const [key, value] of Object.entries(values)) {
      try {
        await apiFetch(`/api/members/${selectedMemberId}/attributes`, {
          method: "POST",
          body: { environmentId, key, value },
        });
      } catch {
        toast.error("Could not save your answers. Try again.");
        return;
      }
    }
    setPendingQuestions(null);
    setSelectedEnvironmentId(environmentId);
  }

  // The grant carries the selected profile into the trade; the server registers it there
  async function joinWithPassword(password: string): Promise<string | null> {
    let body: { environmentId?: string };
    try {
      body = await apiFetch<{ environmentId?: string }>("/api/auth/grants", {
        method: "POST",
        body: { password, memberId: selectedMemberId },
      });
    } catch (error) {
      if (error instanceof ApiRequestError) {
        return error.message || "Could not join this trade. Try again.";
      }
      return "Could not join this trade. Try again.";
    }

    await refreshEnvironments();
    await loadMemberLists();
    if (body.environmentId) await enterEnvironment(body.environmentId);
    return null;
  }

  return (
    <>
      <EnvironmentSwitcher
        activeEnvironment={selectedEnvironment ? toSummary(selectedEnvironment) : null}
        myEnvironments={myEnvironments}
        onSelect={(environmentId) =>
          isMember ? enterEnvironment(environmentId) : setSelectedEnvironmentId(environmentId)
        }
        onJoin={isMember ? joinWithPassword : undefined}
      />
      {pendingQuestions &&
        createPortal(
          <AttributePromptModal
            definitions={pendingQuestions.definitions}
            initialValues={pendingQuestions.initialValues}
            onSubmit={submitAnswers}
            onCancel={() => setPendingQuestions(null)}
            tradeWindow={
              pendingEnvironment ? { start: pendingEnvironment.startDate, end: pendingEnvironment.endDate } : undefined
            }
          />,
          document.body,
        )}
    </>
  );
}
