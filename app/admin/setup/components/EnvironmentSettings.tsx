"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { PasswordSetting } from "@/components/ui/PasswordSetting";
import { useToast } from "@/components/ui/Toast";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useEnvironmentContext, type EnvironmentSummary } from "@/lib/contexts/EnvironmentContext";
import { apiFetch, ApiRequestError } from "@/lib/api/client";
import { useAuthSummary } from "@/lib/auth-client";
import { ScopeBadge } from "@/components/ui/ScopeBadge";

interface FestivalDates {
  id: string;
  startDate: string;
  endDate: string;
}

interface EnvironmentSettingsProps {
  festival: FestivalDates;
  mode: "edit" | "new";
  onDone: () => void;
}

/**
 * The trade editor. In "edit" mode it edits the selected trade of `festival` and renders nothing
 * without one, so no save can go out without a target. In "new" mode it creates a trade in `festival`.
 */
export function EnvironmentSettings({ festival, mode, onDone }: EnvironmentSettingsProps) {
  const { selectedEnvironmentId, environments, loading } = useEnvironmentContext();

  if (loading) {
    return <div className="text-gray-500">Loading trades...</div>;
  }

  if (mode === "new") {
    return <TradeEditor key={`new-${festival.id}`} festival={festival} trade={null} onDone={onDone} />;
  }

  const trade =
    environments.find(
      (environment) => environment.id === selectedEnvironmentId && environment.festivalId === festival.id,
    ) ?? null;
  if (!trade) return null;

  // Keyed by trade: a switch to another trade starts from that trade's values, never the previous one's.
  return <TradeEditor key={trade.id} festival={festival} trade={trade} onDone={onDone} />;
}

function TradeEditor({
  festival,
  trade,
  onDone,
}: {
  festival: FestivalDates;
  trade: EnvironmentSummary | null;
  onDone: () => void;
}) {
  const toast = useToast();
  const { refreshEnvironments, setSelectedEnvironmentId } = useEnvironmentContext();
  const { roles, festivalAdminIds, tradeAdminIds } = useAuthSummary();
  const isCreating = trade === null;
  const isFestivalLevel = roles.includes("global") || festivalAdminIds.includes(festival.id);
  const canSetTradePasswords = !!trade && (isFestivalLevel || tradeAdminIds.includes(trade.id));
  const [saving, setSaving] = useState(false);
  const [adminPassword, setAdminPassword] = useState("");
  const [memberPassword, setMemberPassword] = useState("");
  const [savedCount, setSavedCount] = useState(0);
  const [deleteDialog, setDeleteDialog] = useState({ isOpen: false, isLoading: false });
  const [formData, setFormData] = useState(() =>
    trade
      ? {
          name: trade.name,
          startDate: trade.startDate.split("T")[0],
          endDate: trade.endDate.split("T")[0],
        }
      : {
          name: "",
          startDate: festival.startDate.slice(0, 10),
          endDate: festival.endDate.slice(0, 10),
        },
  );

  async function handleSave() {
    if (!formData.name || !formData.startDate || !formData.endDate) {
      toast.error("Please fill in all required fields");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: formData.name,
        startDate: formData.startDate,
        endDate: formData.endDate,
        ...(isCreating ? { festivalId: festival.id } : {}),
        ...(!isCreating && adminPassword ? { adminPassword } : {}),
        ...(!isCreating && memberPassword ? { memberPassword } : {}),
      };

      const result = await apiFetch<{ id: string }>(
        trade ? `/api/environments/${trade.id}` : "/api/environments",
        {
          method: trade ? "PUT" : "POST",
          body: payload,
        },
      );
      toast.success(isCreating ? "Trade created" : "Trade updated");
      setAdminPassword("");
      setMemberPassword("");
      setSavedCount((n) => n + 1);
      await refreshEnvironments();
      if (isCreating) {
        if (result?.id) setSelectedEnvironmentId(result.id);
        onDone();
      }
    } catch (error) {
      toast.error(
        error instanceof ApiRequestError
          ? error.message || "Failed to save trade"
          : "Failed to save trade",
      );
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!trade) return;
    setDeleteDialog((prev) => ({ ...prev, isLoading: true }));

    try {
      await apiFetch(`/api/environments/${trade.id}`, { method: "DELETE" });
      toast.success("Trade deleted");
      setSelectedEnvironmentId(null);
      await refreshEnvironments();
      setDeleteDialog({ isOpen: false, isLoading: false });
      onDone();
    } catch (error) {
      if (error instanceof ApiRequestError) {
        toast.error(error.message || "Failed to delete trade");
      } else {
        toast.error("Failed to delete trade. Please try again.");
      }
      setDeleteDialog((prev) => ({ ...prev, isLoading: false }));
    }
  }

  return (
    <>
      <ConfirmDialog
        isOpen={deleteDialog.isOpen}
        onClose={() => {
          if (!deleteDialog.isLoading) setDeleteDialog({ isOpen: false, isLoading: false });
        }}
        onConfirm={confirmDelete}
        title="Delete Trade"
        message={`This will permanently delete "${trade?.name}" along with all its shifts, assignments, preferences, and registrations. This cannot be undone.`}
        confirmText="Delete Trade"
        cancelText="Cancel"
        variant="destructive"
        isLoading={deleteDialog.isLoading}
      />
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold text-gray-900">
              {trade ? `Editing: ${trade.name}` : "Create New Trade"}
            </h2>
            <ScopeBadge level="trade" />
          </div>
          {isCreating && (
            <button
              type="button"
              onClick={onDone}
              className="text-sm font-medium text-primary-600 hover:text-primary-700"
            >
              Cancel
            </button>
          )}
        </div>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Input
              label="Trade Name"
              placeholder="e.g., Bar"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              required
            />
            <div className="space-y-1">
              <label className="block text-sm font-semibold text-gray-700">Status</label>
              <div className="flex items-center gap-2 px-4 py-2.5 bg-gray-50 border border-gray-100 rounded-lg">
                <span className="text-sm font-medium text-gray-900 capitalize">
                  {(trade?.status ?? "PLANNING").replace(/_/g, " ").toLowerCase()}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <Input
              label="Start Date"
              type="date"
              value={formData.startDate}
              onChange={(e) => setFormData({ ...formData, startDate: e.target.value })}
              required
            />
            <Input
              label="End Date"
              type="date"
              value={formData.endDate}
              onChange={(e) => setFormData({ ...formData, endDate: e.target.value })}
              required
            />
          </div>
        </div>

        {canSetTradePasswords && trade && (
          <div className="grid grid-cols-2 gap-4">
            <PasswordSetting
              key={`admin-${savedCount}`}
              label="Trade admin password"
              isSet={!!trade.adminPasswordSet}
              value={adminPassword}
              onChange={setAdminPassword}
            />
            <PasswordSetting
              key={`member-${savedCount}`}
              label="Member password"
              isSet={!!trade.memberPasswordSet}
              value={memberPassword}
              onChange={setMemberPassword}
            />
          </div>
        )}

        <div className="flex justify-between pt-4">
          {trade && isFestivalLevel && (trade.status === "PLANNING" || trade.status === "COMPLETED") && (
            <Button
              variant="destructive"
              onClick={() => setDeleteDialog({ isOpen: true, isLoading: false })}
              disabled={saving || deleteDialog.isLoading}
            >
              Delete Trade
            </Button>
          )}
          <div className="ml-auto">
            <Button onClick={handleSave} disabled={saving}>
              {saving ? "Saving..." : isCreating ? "Create Trade" : "Update Trade"}
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}
