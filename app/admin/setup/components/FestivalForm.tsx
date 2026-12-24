"use client";

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { PasswordSetting } from "@/components/ui/PasswordSetting";
import { apiFetch, apiGet, ApiRequestError } from "@/lib/api/client";
import { useAuthSummary } from "@/lib/auth-client";
import { ScopeBadge } from "@/components/ui/ScopeBadge";

export interface FestivalListItem {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  adminPasswordSet?: boolean;
}

interface FestivalFields {
  name: string;
  startDate: string;
  endDate: string;
}

interface FestivalFormProps {
  selectedFestivalId: string | null;
  onSelect: (id: string) => void;
  /** Rendered below the bar for the selected festival, with its current dates. */
  children?: (festival: FestivalListItem) => ReactNode;
}

const emptyFields: FestivalFields = { name: "", startDate: "", endDate: "" };

async function fetchFestivals(): Promise<FestivalListItem[]> {
  try {
    return (await apiGet<FestivalListItem[]>("/api/festivals")) ?? [];
  } catch {
    return [];
  }
}

/** The festival bar: picker, "New festival" for the global admin, and the selected festival's fields. */
export function FestivalForm({ selectedFestivalId, onSelect, children }: FestivalFormProps) {
  const { roles, loading: authLoading } = useAuthSummary();
  const isGlobal = roles.includes("global");
  const [festivals, setFestivals] = useState<FestivalListItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [creatingNew, setCreatingNew] = useState(false);

  const refresh = useCallback(async () => {
    setFestivals(await fetchFestivals());
    setLoaded(true);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  if (!loaded || authLoading) return <div className="text-gray-500">Loading festivals...</div>;

  const selected = festivals.find((festival) => festival.id === selectedFestivalId) ?? null;

  // Only the global admin creates festivals (POST /api/festivals needs global).
  if (isGlobal && (festivals.length === 0 || creatingNew)) {
    return (
      <FestivalCreateForm
        isFirst={festivals.length === 0}
        onCancel={festivals.length === 0 ? undefined : () => setCreatingNew(false)}
        onCreated={async (id) => {
          await refresh();
          setCreatingNew(false);
          onSelect(id);
        }}
      />
    );
  }

  if (festivals.length === 0) return <p className="text-sm text-gray-500">No festival available.</p>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[200px] space-y-1">
          <label htmlFor="festival-select" className="block text-sm font-semibold text-gray-700">
            Festival
          </label>
          <select
            id="festival-select"
            className="w-full rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm text-gray-900"
            value={selectedFestivalId ?? ""}
            onChange={(e) => {
              if (e.target.value) onSelect(e.target.value);
            }}
          >
            <option value="">Choose a festival</option>
            {festivals.map((festival) => (
              <option key={festival.id} value={festival.id}>
                {festival.name}
              </option>
            ))}
          </select>
        </div>
        {isGlobal && (
          <Button type="button" variant="secondary" size="sm" onClick={() => setCreatingNew(true)}>
            + New festival
          </Button>
        )}
      </div>

      {selected && <FestivalEditForm key={selected.id} festival={selected} onSaved={refresh} />}
      {selected && children?.(selected)}
    </div>
  );
}

function FestivalCreateForm({
  isFirst,
  onCreated,
  onCancel,
}: {
  isFirst: boolean;
  onCreated: (id: string) => Promise<void>;
  onCancel?: () => void;
}) {
  const [fields, setFields] = useState<FestivalFields>(emptyFields);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const created = await apiFetch<{ id: string }>("/api/festivals", {
        method: "POST",
        body: fields,
      });
      await onCreated(created.id);
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.message || "Failed to save festival"
          : "Failed to save festival",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="flex items-center gap-2">
        <h2 className="text-lg font-semibold text-gray-900">
          {isFirst ? "Create your first festival" : "New festival"}
        </h2>
        <ScopeBadge level="festival" />
      </div>
      <Input
        label="Festival name"
        placeholder="e.g., Starlight Meadow Festival 2026"
        value={fields.name}
        onChange={(e) => setFields({ ...fields, name: e.target.value })}
      />
      <div className="grid grid-cols-2 gap-4">
        <Input
          label="Start date"
          type="date"
          value={fields.startDate}
          onChange={(e) => setFields({ ...fields, startDate: e.target.value })}
        />
        <Input
          label="End date"
          type="date"
          value={fields.endDate}
          onChange={(e) => setFields({ ...fields, endDate: e.target.value })}
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-error-600">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-3">
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={saving}>
          Create festival
        </Button>
      </div>
    </form>
  );
}

function FestivalEditForm({
  festival,
  onSaved,
}: {
  festival: FestivalListItem;
  onSaved: () => Promise<void>;
}) {
  const [fields, setFields] = useState<FestivalFields>({
    name: festival.name,
    startDate: festival.startDate.slice(0, 10),
    endDate: festival.endDate.slice(0, 10),
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [adminPassword, setAdminPassword] = useState("");
  const [savedCount, setSavedCount] = useState(0);
  const { roles, festivalAdminIds } = useAuthSummary();
  const canSetAdminPassword = roles.includes("global") || festivalAdminIds.includes(festival.id);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/api/festivals/${festival.id}`, {
        method: "PUT",
        body: { ...fields, ...(adminPassword ? { adminPassword } : {}) },
      });
      setAdminPassword("");
      setSavedCount((n) => n + 1);
      await onSaved();
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.message || "Failed to save festival"
          : "Failed to save festival",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold text-gray-900">
          Editing: {festival.name}
        </h2>
        <ScopeBadge level="festival" />
      </div>
      <Input
        label="Festival name"
        value={fields.name}
        onChange={(e) => setFields({ ...fields, name: e.target.value })}
      />
      <div className="grid grid-cols-2 gap-4">
        <Input
          label="Start date"
          type="date"
          value={fields.startDate}
          onChange={(e) => setFields({ ...fields, startDate: e.target.value })}
        />
        <Input
          label="End date"
          type="date"
          value={fields.endDate}
          onChange={(e) => setFields({ ...fields, endDate: e.target.value })}
        />
      </div>
      {canSetAdminPassword && (
        <PasswordSetting
          key={savedCount}
          label="Festival admin password"
          isSet={!!festival.adminPasswordSet}
          value={adminPassword}
          onChange={setAdminPassword}
        />
      )}
      {error && (
        <p role="alert" className="text-sm text-error-600">
          {error}
        </p>
      )}
      <div className="flex justify-end">
        <Button type="submit" disabled={saving}>
          Save festival
        </Button>
      </div>
    </form>
  );
}
