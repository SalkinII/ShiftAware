"use client";

import { useState, useEffect } from "react";
import { Plus, Edit, Trash2, Save, X, Clock, Users, Check } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { TimePicker } from "@/components/ui/TimePicker";

import { useToast } from "@/components/ui/Toast";
import { apiFetch, apiGet, ApiRequestError } from "@/lib/api/client";
import { useEnvironmentContext } from "@/lib/contexts/EnvironmentContext";
import { useAuthSummary } from "@/lib/auth-client";
import { ScopeBadge } from "@/components/ui/ScopeBadge";
import { cn } from "@/lib/utils";

interface ShiftTemplate {
  id: string;
  name: string;
  durationMinutes: number;
  startTime: string;
  capacity: number;
  color?: string;
  isAssigned?: boolean;
}

export function TemplateManager({ festivalId }: { festivalId?: string | null }) {
  const toast = useToast();
  const { selectedEnvironmentId, selectedEnvironment } = useEnvironmentContext(); // Admin mode
  const auth = useAuthSummary();
  const roles = auth.roles ?? [];
  const festivalAdminIds = auth.festivalAdminIds ?? [];
  // Creating, editing and deleting templates belongs to the festival admin of this festival, or the global admin
  const canManageLibrary =
    roles.includes("global") || (festivalId != null && festivalAdminIds.includes(festivalId));
  const [globalTemplates, setGlobalTemplates] = useState<ShiftTemplate[]>([]);
  const [assignedTemplateIds, setAssignedTemplateIds] = useState<Set<string>>(
    new Set(),
  );
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | "new" | null>(null);
  const [formData, setFormData] = useState({
    name: "",
    durationMinutes: 360,
    startTime: "08:00",
    capacity: 0,
  });

  useEffect(() => {
    loadTemplates();
  }, [selectedEnvironmentId, festivalId]);

  async function loadTemplates() {
    try {
      // Load the festival's template library; without a festival there is no library to show
      if (festivalId) {
        const data = await apiGet<ShiftTemplate[]>(`/api/shifts/templates?festivalId=${festivalId}`);
        setGlobalTemplates(data || []);
      } else {
        setGlobalTemplates([]);
      }

      // Load assigned templates for this environment
      if (selectedEnvironmentId) {
        const response = await apiGet<{
          assigned?: any[];
          eventSpecific?: any[];
        }>(`/api/environments/${selectedEnvironmentId}/templates`);
        const assignedList = response?.assigned || [];
        setAssignedTemplateIds(
          new Set(assignedList.map((a: any) => a.id || a.templateId)),
        );
      }
    } catch (error) {
      console.error("Failed to load templates:", error);
    } finally {
      setLoading(false);
    }
  }

  async function handleToggleAssignment(
    templateId: string,
    isCurrentlyAssigned: boolean,
  ) {
    if (!selectedEnvironmentId) return;

    try {
      if (isCurrentlyAssigned) {
        // Unassign
        try {
          await apiFetch(
            `/api/environments/${selectedEnvironmentId}/templates/${templateId}`,
            {
              method: "DELETE",
            },
          );
          toast.success("Template unassigned from trade");
          loadTemplates();
        } catch (error) {
          if (error instanceof ApiRequestError) {
            toast.error(error.message || "Failed to unassign template");
          } else {
            toast.error("Failed to update template assignment");
          }
        }
      } else {
        // Assign
        try {
          await apiFetch(`/api/environments/${selectedEnvironmentId}/templates`, {
            method: "POST",
            body: { templateId },
          });
          toast.success("Template assigned to trade");
          loadTemplates();
        } catch (error) {
          if (error instanceof ApiRequestError) {
            toast.error(error.message || "Failed to assign template");
          } else {
            toast.error("Failed to update template assignment");
          }
        }
      }
    } catch {
      toast.error("Failed to update template assignment");
    }
  }

  function handleStartNew() {
    setEditingId("new");
    setFormData({
      name: "",
      durationMinutes: 360,
      startTime: "08:00",
        capacity: 0,
    });
  }

  function handleStartEdit(template: ShiftTemplate) {
    setEditingId(template.id);
    setFormData({
      name: template.name,
      durationMinutes: template.durationMinutes,
      startTime: template.startTime,
      capacity: template.capacity,
    });
  }

  function handleCancel() {
    setEditingId(null);
  }

  async function handleSave() {
    if (!formData.name) {
      toast.error("Template name is required");
      return;
    }

    const payload = {
      ...formData,
      requiredRoles: [{ role: "TEAM_MEMBER", count: formData.capacity }],
      ...(editingId === "new" ? { festivalId: festivalId ?? null } : {}),
    };

    try {
      const url =
        editingId === "new"
          ? "/api/shifts/templates"
          : `/api/shifts/templates/${editingId}`;

      const method = editingId === "new" ? "POST" : "PUT";

      await apiFetch(url, {
        method,
        body: payload,
      });
      toast.success(
        editingId === "new" ? "Template created" : "Template updated",
      );
      loadTemplates();
      handleCancel();
    } catch (error) {
      toast.error(
        error instanceof ApiRequestError
          ? error.message || "Failed to save template"
          : "Failed to save template",
      );
    }
  }

  async function handleDelete(id: string) {
    if (!confirm("Delete this template?")) return;

    try {
      await apiFetch(`/api/shifts/templates/${id}`, {
        method: "DELETE",
      });
      toast.success("Template deleted");
      loadTemplates();
    } catch (error) {
      toast.error(
        error instanceof ApiRequestError
          ? error.message || "Failed to delete template"
          : "Failed to delete template",
      );
    }
  }

  if (!selectedEnvironmentId) {
    return (
      <div className="text-center py-8 text-gray-500">
        Please select a trade from the header dropdown to manage templates.
      </div>
    );
  }

  if (loading) {
    return <div className="text-gray-500">Loading templates...</div>;
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-gray-900 mb-2">
            Shift Templates
          </h3>
          <p className="text-sm text-gray-500">
            Assign templates from the festival library to this trade, or add new ones to the library
          </p>
        </div>
        {!editingId && festivalId && canManageLibrary && (
          <Button onClick={handleStartNew}>
            <Plus className="w-4 h-4 mr-2" />
            New Template
          </Button>
        )}
      </div>

      {editingId && (
        <Card className="p-6 bg-gray-50">
          <h4 className="text-md font-bold text-gray-900 mb-4">
            {editingId === "new" ? "Create Template" : "Edit Template"}
          </h4>
          <div className="space-y-4">
            <Input
              label="Template Name"
              placeholder="e.g., Mobile Team - Morning"
              value={formData.name}
              onChange={(e) =>
                setFormData({ ...formData, name: e.target.value })
              }
            />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <TimePicker
                label="Start Time"
                value={formData.startTime}
                onChange={(startTime) =>
                  setFormData({ ...formData, startTime })
                }
              />
              <Input
                label="Duration (hours)"
                type="number"
                min="1"
                max="24"
                value={formData.durationMinutes / 60}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    durationMinutes: parseInt(e.target.value) * 60 || 60,
                  })
                }
              />
              <Input
                label="Capacity"
                type="number"
                min="0"
                value={formData.capacity}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    capacity: Math.max(0, parseInt(e.target.value) || 0),
                  })
                }
              />
            </div>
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

      {/* Festival library, assigned per trade */}
      <div>
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <h4 className="text-md font-semibold text-gray-900">
            Template library
          </h4>
          <ScopeBadge level="festival" />
          {selectedEnvironment && (
            <>
              <span className="text-gray-400">→</span>
              <ScopeBadge level="trade" />
              <span className="text-sm font-bold text-gray-700 bg-gray-50 px-3 py-1 rounded-lg">
                {selectedEnvironment.name}
              </span>
            </>
          )}
        </div>
        <p className="text-sm text-gray-500 mb-4">
          Checked templates are active in this trade. Editing a template changes it in the festival library.
        </p>
        <div className="space-y-2">
          {globalTemplates.length === 0 ? (
            <Card className="p-4 text-center text-sm text-gray-500">
              {festivalId
                ? "No templates in this festival's library yet"
                : "Select a festival to see its template library"}
            </Card>
          ) : (
            globalTemplates.map((template) => {
              const isAssigned = assignedTemplateIds.has(template.id);
              return (
                <Card
                  key={template.id}
                  className={cn(
                    "p-4 flex items-center gap-4 cursor-pointer transition-all",
                    isAssigned
                      ? "bg-primary-50 border-primary-300"
                      : "hover:bg-gray-50",
                  )}
                  onClick={() =>
                    handleToggleAssignment(template.id, isAssigned)
                  }
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={cn(
                        "w-5 h-5 rounded border-2 flex items-center justify-center transition-all",
                        isAssigned
                          ? "bg-primary-600 border-primary-600"
                          : "bg-white border-gray-300",
                      )}
                    >
                      {isAssigned && <Check className="w-3 h-3 text-white" />}
                    </div>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-bold text-gray-900 break-words">
                      {template.name}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-gray-500 mt-1">
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {template.startTime} ({template.durationMinutes / 60}h)
                      </span>
                      <span className="flex items-center gap-1">
                        <Users className="w-3 h-3" />
                        {template.capacity} people
                      </span>
                    </div>
                  </div>
                  {canManageLibrary && (
                    <div className="flex gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleStartEdit(template);
                        }}
                        disabled={!!editingId}
                      >
                        <Edit className="w-4 h-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDelete(template.id);
                        }}
                        disabled={!!editingId}
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  )}
                </Card>
              );
            })
          )}
        </div>
      </div>

    </div>
  );
}
