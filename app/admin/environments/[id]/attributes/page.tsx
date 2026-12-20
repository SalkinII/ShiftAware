"use client";

import { useState, useEffect } from "react";
import { useParams } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/Toast";
import { unwrapApiResponse } from "@/lib/api-errors";

interface AttributeDefinition {
  id: string;
  name: string;
  label: string;
  type: string;
  options: string[];
  usedBy: string[];
  answeredCount: number;
}

interface Requirement {
  id: string;
  definitionId: string;
  required: boolean;
  definition: { name: string; label: string };
}

export default function EnvironmentAttributesPage() {
  const params = useParams();
  const environmentId = params.id as string;
  const toast = useToast();

  const [environment, setEnvironment] = useState<{ festivalId: string; name: string } | null>(null);
  const [definitions, setDefinitions] = useState<AttributeDefinition[]>([]);
  const [requirements, setRequirements] = useState<Requirement[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newAttr, setNewAttr] = useState({ name: "", label: "", type: "BOOLEAN" });

  useEffect(() => {
    async function load() {
      try {
        const envRes = await fetch(`/api/environments/${environmentId}`);
        const envData = await envRes.json();
        const env = unwrapApiResponse<{ festivalId: string; name: string }>(envData);
        if (!env) return;
        setEnvironment(env);

        const [defsRes, reqsRes] = await Promise.all([
          fetch(`/api/festivals/${env.festivalId}/attribute-definitions`),
          fetch(`/api/environments/${environmentId}/attribute-requirements`),
        ]);
        const defsData = await defsRes.json();
        const reqsData = await reqsRes.json();
        setDefinitions(unwrapApiResponse<AttributeDefinition[]>(defsData) || []);
        setRequirements(unwrapApiResponse<Requirement[]>(reqsData) || []);
      } catch (error) {
        toast.error("Failed to load attribute data");
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [environmentId]);

  const isChecked = (defId: string) => requirements.some((r) => r.definitionId === defId);
  const isRequired = (defId: string) => requirements.find((r) => r.definitionId === defId)?.required ?? false;

  async function toggleRequirement(defId: string, checked: boolean) {
    try {
      if (checked) {
        await fetch(`/api/environments/${environmentId}/attribute-requirements`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ definitionId: defId, required: false }),
        });
      } else {
        await fetch(`/api/environments/${environmentId}/attribute-requirements`, {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ definitionId: defId }),
        });
      }
      const reqsRes = await fetch(`/api/environments/${environmentId}/attribute-requirements`);
      const reqsData = await reqsRes.json();
      setRequirements(unwrapApiResponse<Requirement[]>(reqsData) || []);
    } catch {
      toast.error("Failed to update requirement");
    }
  }

  async function toggleRequired(defId: string) {
    const current = isRequired(defId);
    try {
      await fetch(`/api/environments/${environmentId}/attribute-requirements`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ definitionId: defId, required: !current }),
      });
      const reqsRes = await fetch(`/api/environments/${environmentId}/attribute-requirements`);
      const reqsData = await reqsRes.json();
      setRequirements(unwrapApiResponse<Requirement[]>(reqsData) || []);
    } catch {
      toast.error("Failed to update requirement");
    }
  }

  async function handleCreateAttribute() {
    if (!environment || !newAttr.name || !newAttr.label) return;
    try {
      const res = await fetch(`/api/festivals/${environment.festivalId}/attribute-definitions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...newAttr, options: [] }),
      });
      if (res.ok) {
        toast.success("Attribute created");
        setShowCreateForm(false);
        setNewAttr({ name: "", label: "", type: "BOOLEAN" });
        const defsRes = await fetch(`/api/festivals/${environment.festivalId}/attribute-definitions`);
        const defsData = await defsRes.json();
        setDefinitions(unwrapApiResponse<AttributeDefinition[]>(defsData) || []);
      } else {
        const err = await res.json();
        toast.error(err.message || "Failed to create attribute");
      }
    } catch {
      toast.error("Failed to create attribute");
    }
  }

  if (loading) return <div className="p-6 text-gray-500">Loading...</div>;

  return (
    <div className="p-6 max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">
          Set up environment &quot;{environment?.name}&quot; — which questions apply?
        </h1>
        <p className="text-sm text-gray-500 mt-1">Festival question library</p>
      </div>

      <div className="space-y-2">
        {definitions.map((def) => (
          <div key={def.id} className="flex items-center gap-4 p-3 border border-gray-200 rounded-lg">
            <input
              type="checkbox"
              checked={isChecked(def.id)}
              onChange={(e) => toggleRequirement(def.id, e.target.checked)}
              className="w-4 h-4 text-primary-600 rounded"
            />
            <div className="flex-1">
              <span className="font-medium text-gray-900">{def.name}</span>
              <span className="text-xs text-gray-500 ml-2">{def.type}</span>
              {def.usedBy.length > 0 && (
                <span className="text-xs text-gray-400 ml-2">· used by {def.usedBy.join(", ")}</span>
              )}
              <span className="text-xs text-gray-400 ml-2">· {def.answeredCount} answered</span>
            </div>
            {isChecked(def.id) && (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={isRequired(def.id)}
                  onChange={() => toggleRequired(def.id)}
                  className="w-4 h-4 text-primary-600 rounded"
                />
                required
              </label>
            )}
          </div>
        ))}
      </div>

      {showCreateForm ? (
        <div className="p-4 border border-gray-200 rounded-lg space-y-3">
          <Input label="Name" value={newAttr.name} onChange={(e) => setNewAttr({ ...newAttr, name: e.target.value })} placeholder="e.g., can_drive" />
          <Input label="Label" value={newAttr.label} onChange={(e) => setNewAttr({ ...newAttr, label: e.target.value })} placeholder="e.g., Can Drive" />
          <select
            value={newAttr.type}
            onChange={(e) => setNewAttr({ ...newAttr, type: e.target.value })}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg"
          >
            <option value="BOOLEAN">Boolean</option>
            <option value="SELECT">Select</option>
            <option value="MULTISELECT">Multiselect</option>
            <option value="TEXT">Text</option>
            <option value="TIME_CONSTRAINT">Time Constraint</option>
          </select>
          <div className="flex gap-2">
            <Button onClick={handleCreateAttribute} variant="primary" size="sm">Create</Button>
            <Button onClick={() => setShowCreateForm(false)} variant="ghost" size="sm">Cancel</Button>
          </div>
        </div>
      ) : (
        <button
          onClick={() => setShowCreateForm(true)}
          className="text-sm text-primary-600 hover:text-primary-700"
        >
          + Add a new question to the festival library
        </button>
      )}
    </div>
  );
}
