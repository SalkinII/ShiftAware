"use client";

import { useState, useEffect, useCallback } from "react";
import { Plus, Trash2, Edit, Save, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { useToast } from "@/components/ui/Toast";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useEnvironmentContext } from "@/lib/contexts/EnvironmentContext";
import { useAuthSummary } from "@/lib/auth-client";
import { ScopeBadge } from "@/components/ui/ScopeBadge";
import { apiFetch, apiGet, ApiRequestError } from "@/lib/api/client";

type QuestionType = "BOOLEAN" | "SELECT" | "MULTISELECT" | "TEXT" | "TIME_CONSTRAINT";

// A question of the festival library, with the trades that use it and the members who answered it.
interface LibraryQuestion {
  id: string;
  name: string;
  label: string;
  type: QuestionType;
  options: string[];
  usedBy: string[];
  answeredCount: number;
}

// A row exists only for a question this trade has picked; required says whether members must answer it.
interface RequirementRow {
  id: string;
  required: boolean;
}

const emptyForm = {
  name: "",
  label: "",
  type: "BOOLEAN" as QuestionType,
  options: [] as string[],
  required: false,
};

export function AttributeDefinitions({ festivalId: festivalIdProp }: { festivalId?: string | null } = {}) {
  const toast = useToast();
  const { selectedEnvironmentId, selectedEnvironment } = useEnvironmentContext();
  const { roles, festivalAdminIds } = useAuthSummary();
  // The setup page passes its festival; without it, the selected trade's festival.
  const festivalId = festivalIdProp ?? selectedEnvironment?.festivalId ?? null;
  // Creating and editing questions belongs to the festival admin of this trade's festival, or the global admin.
  const canManageLibrary =
    roles.includes("global") || (festivalId !== null && festivalAdminIds.includes(festivalId));
  const [library, setLibrary] = useState<LibraryQuestion[]>([]);
  const [requirements, setRequirements] = useState<RequirementRow[]>([]);
  const [editingId, setEditingId] = useState<string | "new" | null>(null);
  const [formData, setFormData] = useState(emptyForm);
  const [optionsInput, setOptionsInput] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const loadRequirements = useCallback(async () => {
    try {
      const data = await apiGet<RequirementRow[]>(`/api/environments/${selectedEnvironmentId}/attribute-requirements`);
      setRequirements(data ?? []);
    } catch (error) {
      console.error("Failed to load attribute requirements:", error);
    }
  }, [selectedEnvironmentId]);

  const loadLibrary = useCallback(async () => {
    try {
      const data = await apiGet<LibraryQuestion[]>(`/api/festivals/${festivalId}/attribute-definitions`);
      setLibrary(data ?? []);
    } catch (error) {
      console.error("Failed to load the question library:", error);
    }
  }, [festivalId]);

  useEffect(() => {
    if (selectedEnvironmentId && festivalId) {
      loadRequirements();
      loadLibrary();
    } else {
      setLibrary([]);
      setRequirements([]);
    }
  }, [selectedEnvironmentId, festivalId, loadRequirements, loadLibrary]);

  const requirementFor = (questionId: string) => requirements.find((r) => r.id === questionId);

  async function saveRequirement(definitionId: string, required: boolean) {
    try {
      await apiFetch(`/api/environments/${selectedEnvironmentId}/attribute-requirements`, {
        method: "POST",
        body: { definitionId, required },
      });
      loadRequirements();
    } catch {
      toast.error("Could not save the question for this trade");
    }
  }

  async function removeRequirement(definitionId: string) {
    try {
      await apiFetch(`/api/environments/${selectedEnvironmentId}/attribute-requirements`, {
        method: "DELETE",
        body: { definitionId },
      });
      loadRequirements();
    } catch {
      toast.error("Could not remove the question from this trade");
    }
  }

  function handleStartEdit(question: LibraryQuestion) {
    setEditingId(question.id);
    setFormData({
      name: question.name,
      label: question.label,
      type: question.type,
      options: question.options,
      required: false,
    });
    setOptionsInput(question.options.join(", "));
    setFormError(null);
  }

  function handleStartNew() {
    setEditingId("new");
    setFormData(emptyForm);
    setOptionsInput("");
    setFormError(null);
  }

  function handleCancel() {
    setEditingId(null);
    setFormData(emptyForm);
    setOptionsInput("");
    setFormError(null);
  }

  async function handleSave() {
    if (!formData.name || !formData.label) {
      toast.error("Name and label are required");
      return;
    }

    // Parse options from input - split, trim, filter empty
    const options = optionsInput
      .split(",")
      .map((o) => o.trim())
      .filter((o) => o.length > 0);

    // An edit leaves required alone: the list's select sets it, and a PUT with required would link the question here
    const payload =
      editingId === "new"
        ? { ...formData, options }
        : { name: formData.name, label: formData.label, type: formData.type, options };

    try {
      const url =
        editingId === "new"
          ? `/api/environments/${selectedEnvironmentId}/attributes`
          : `/api/environments/${selectedEnvironmentId}/attributes/${editingId}`;

      const method = editingId === "new" ? "POST" : "PUT";

      await apiFetch(url, {
        method,
        body: payload,
      });
      toast.success(editingId === "new" ? "Attribute created" : "Attribute updated");
      loadLibrary();
      loadRequirements();
      handleCancel();
    } catch (error) {
      if (error instanceof ApiRequestError) {
        // A 400 names the field at fault; the form stays open so it can be corrected
        const details = error.details as Array<{ message?: string }> | undefined;
        setFormError(details?.[0]?.message ?? error.message ?? "Failed to save attribute");
      } else {
        setFormError("Failed to save attribute");
      }
    }
  }

  function handleDelete(id: string) {
    setPendingDeleteId(id);
  }

  async function confirmDelete() {
    const id = pendingDeleteId;
    if (!id) return;
    setPendingDeleteId(null);

    try {
      await apiFetch(
        `/api/environments/${selectedEnvironmentId}/attributes/${id}`,
        {
          method: "DELETE",
        },
      );
      toast.success("Question removed from this trade");
      loadRequirements();
    } catch (error) {
      toast.error(
        error instanceof ApiRequestError
          ? error.message || "Failed to delete attribute"
          : "Failed to delete attribute",
      );
    }
  }

  if (!selectedEnvironmentId) {
    return (
      <Card className="p-8 text-center">
        <p className="text-sm text-amber-600">
          Select a trade from the header to manage attributes.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-lg font-bold text-gray-900 mb-2">
            Team Attributes
          </h3>
          <p className="text-sm text-gray-500">
            Questions asked of team members. Pick the ones this trade needs.
          </p>
        </div>
        {selectedEnvironment && (
          <span className="text-sm font-bold text-gray-700 bg-gray-50 px-4 py-2 rounded-lg">
            {selectedEnvironment.name}
          </span>
        )}
      </div>

      {canManageLibrary && !editingId && (
        <Button onClick={handleStartNew}>
          <Plus className="w-4 h-4 mr-2" />
          Add Attribute
        </Button>
      )}

      {canManageLibrary && editingId && (
        <Card className="p-6 bg-gray-50">
          <h4 className="text-md font-bold text-gray-900 mb-4">
            {editingId === "new" ? "New Attribute" : "Edit Attribute"}
          </h4>
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Internal Name"
                placeholder="e.g., can_drive"
                value={formData.name}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    name: e.target.value.toLowerCase().replace(/\s/g, "_"),
                  })
                }
              />
              <Input
                label="Display Label"
                placeholder="e.g., Can Drive"
                value={formData.label}
                onChange={(e) =>
                  setFormData({ ...formData, label: e.target.value })
                }
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Select
                label="Type"
                value={formData.type}
                onChange={(e) =>
                  setFormData({ ...formData, type: e.target.value as QuestionType })
                }
              >
                <option value="BOOLEAN">Boolean (Yes/No)</option>
                <option value="SELECT">Single Select</option>
                <option value="MULTISELECT">Multi Select</option>
                <option value="TEXT">Free Text</option>
                <option value="TIME_CONSTRAINT">Availability Window</option>
              </Select>
              {editingId === "new" && (
                <div className="flex items-center gap-2 pt-6">
                  <input
                    type="checkbox"
                    id="required"
                    checked={formData.required}
                    onChange={(e) =>
                      setFormData({ ...formData, required: e.target.checked })
                    }
                    className="w-4 h-4"
                  />
                  <label
                    htmlFor="required"
                    className="text-sm font-medium text-gray-700"
                  >
                    Required
                  </label>
                </div>
              )}
            </div>
            {(formData.type === "SELECT" ||
              formData.type === "MULTISELECT") && (
              <Input
                label="Options (comma-separated)"
                placeholder="e.g., Morning, Afternoon, Evening"
                value={optionsInput}
                onChange={(e) => setOptionsInput(e.target.value)}
              />
            )}
            {formError && (
              <p role="alert" className="text-sm text-error-600">
                {formError}
              </p>
            )}
            <div className="flex gap-2 justify-end">
              <Button variant="ghost" onClick={handleCancel}>
                <X className="w-4 h-4 mr-1" /> Cancel
              </Button>
              <Button onClick={handleSave}>
                <Save className="w-4 h-4 mr-1" /> Save
              </Button>
            </div>
          </div>
        </Card>
      )}

      <div className="flex flex-col gap-1 text-sm text-gray-600">
        <span className="flex flex-wrap items-center gap-2">
          <ScopeBadge level="festival" /> Questions are shared by every trade in this festival.
        </span>
        <span className="flex flex-wrap items-center gap-2">
          <ScopeBadge level="trade" /> The checkbox and required/optional picker apply to{" "}
          {selectedEnvironment ? selectedEnvironment.name : "the selected trade"} only.
        </span>
      </div>

      <div className="space-y-3">
        {library.length === 0 ? (
          <Card className="p-8 text-center">
            <p className="text-gray-500">No questions in the festival library yet.</p>
          </Card>
        ) : (
          library.map((question) => {
            const requirement = requirementFor(question.id);
            return (
              <Card
                key={question.id}
                className="p-4 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <input
                    type="checkbox"
                    className="mt-1 w-4 h-4"
                    aria-label={question.label}
                    checked={Boolean(requirement)}
                    onChange={(e) =>
                      e.target.checked
                        ? saveRequirement(question.id, false)
                        : removeRequirement(question.id)
                    }
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-gray-900 truncate mb-1">{question.label}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded">
                        {question.type}
                      </span>
                    </div>
                    <div className="text-sm text-gray-500">
                      <code className="text-xs bg-gray-100 px-1.5 py-0.5 rounded">
                        {question.name}
                      </code>
                      {question.options.length > 0 && (
                        <span className="ml-2">• {question.options.join(", ")}</span>
                      )}
                      <span className="ml-2">
                        {question.usedBy.length > 0
                          ? `used by ${question.usedBy.join(", ")}`
                          : "not used yet"}
                      </span>
                      <span className="ml-2">{question.answeredCount} answered</span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {requirement && (
                    <select
                      aria-label={`${question.label} required`}
                      className="rounded-lg border border-gray-300 px-2 py-1 text-sm"
                      value={requirement.required ? "required" : "optional"}
                      onChange={(e) =>
                        saveRequirement(question.id, e.target.value === "required")
                      }
                    >
                      <option value="required">required</option>
                      <option value="optional">optional</option>
                    </select>
                  )}
                  {canManageLibrary && (
                    <>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleStartEdit(question)}
                        disabled={!!editingId}
                        aria-label="Edit attribute"
                      >
                        <Edit className="w-4 h-4 text-primary-600" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDelete(question.id)}
                        disabled={!!editingId}
                        aria-label="Delete attribute"
                      >
                        <Trash2 className="w-4 h-4 text-error-600" />
                      </Button>
                    </>
                  )}
                </div>
              </Card>
            );
          })
        )}
      </div>

      <ConfirmDialog
        isOpen={pendingDeleteId !== null}
        onClose={() => setPendingDeleteId(null)}
        onConfirm={confirmDelete}
        title="Remove question from this trade"
        message="Remove this question from this trade? The question stays in the festival library and member answers are kept."
        confirmText="Delete"
        variant="destructive"
      />
    </div>
  );
}
