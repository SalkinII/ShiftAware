"use client";

import { useEffect, useState } from "react";
import { invalidateCache } from "@/lib/cache/invalidateCache";
import { useKeyboardShortcuts } from "@/lib/hooks/useKeyboardShortcuts";
import { Download, Search, UserCircle2, UserX, UserCheck, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Skeleton, SkeletonList } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useCache } from "@/lib/cache/useCache";
import { apiFetch, apiGet, ApiRequestError } from "@/lib/api/client";
import type { Role } from "@prisma/client";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { useAuthSummary } from "@/lib/auth-client";
import { useEnvironmentContext } from "@/lib/contexts/EnvironmentContext";
import { ProfileDetailCard } from "@/components/features/Identity/ProfileDetailCard";
import { ScopeBadge } from "@/components/ui/ScopeBadge";
import { formatTimestamp } from "@/lib/utils/date-format";

interface TeamMember {
  id: string;
  alias: string;
  avatarId: string;
  capabilities: Role[];
  isActive: boolean;
}

interface AttributeDefinition {
  id: string;
  name: string;
  label: string;
  type: "BOOLEAN" | "SELECT" | "MULTISELECT" | "TEXT" | "TIME_CONSTRAINT";
  required: boolean;
  options?: string[];
}

export function MemberManagement() {
  const toast = useToast();
  const auth = useAuthSummary();
  const { selectedEnvironmentId, selectedEnvironment } = useEnvironmentContext();
  const isGlobal = auth.roles.includes("global");
  const [profileCardMember, setProfileCardMember] = useState<TeamMember | null>(null);
  const [attributeDefinitions, setAttributeDefinitions] = useState<AttributeDefinition[]>([]);
  const [isExporting, setIsExporting] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [deleteDialog, setDeleteDialog] = useState<{
    isOpen: boolean;
    memberId: string | null;
    memberName: string;
    isLoading: boolean;
  }>({
    isOpen: false,
    memberId: null,
    memberName: "",
    isLoading: false,
  });
  const [permanentDeleteDialog, setPermanentDeleteDialog] = useState<{
    isOpen: boolean;
    memberId: string | null;
    memberName: string;
    isLoading: boolean;
  }>({
    isOpen: false,
    memberId: null,
    memberName: "",
    isLoading: false,
  });

  const {
    data: members,
    loading,
    refetch: refetchMembers,
  } = useCache<TeamMember[]>({
    key: isGlobal ? "members-all" : `members-${selectedEnvironmentId}`,
    // Only the global admin may list every member; others list the selected trade.
    enabled: !auth.loading && (isGlobal || !!selectedEnvironmentId),
    fetchFn: async () => {
      const url = isGlobal
        ? "/api/members?includeInactive=true"
        : `/api/members?environmentId=${encodeURIComponent(selectedEnvironmentId ?? "")}`;
      return await apiGet<TeamMember[]>(url);
    },
  });

  useEffect(() => {
    let cancelled = false;
    if (!selectedEnvironmentId) {
      setAttributeDefinitions([]);
      return;
    }
    (async () => {
      try {
        const data = await apiGet<AttributeDefinition[]>(
          `/api/environments/${selectedEnvironmentId}/attributes`,
        );
        if (!cancelled) setAttributeDefinitions(data || []);
      } catch (error) {
        console.error("Failed to load attribute definitions:", error);
        if (!cancelled) setAttributeDefinitions([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedEnvironmentId]);

  useEffect(() => {
    const handleCacheInvalidate = (e: CustomEvent) => {
      const keys = e.detail?.keys || [];
      if (
        keys.some((k: string) => k === "members" || k.startsWith("members"))
      ) {
        refetchMembers();
      }
    };

    window.addEventListener(
      "shiftaware:cache-invalidate",
      handleCacheInvalidate as EventListener,
    );
    return () => {
      window.removeEventListener(
        "shiftaware:cache-invalidate",
        handleCacheInvalidate as EventListener,
      );
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleDeleteMember(memberId: string) {
    const member = members?.find((m) => m.id === memberId);
    if (!member) return;

    setDeleteDialog({
      isOpen: true,
      memberId,
      memberName: member.alias,
      isLoading: false,
    });
  }

  async function confirmDelete() {
    if (!deleteDialog.memberId) return;

    setDeleteDialog((prev) => ({ ...prev, isLoading: true }));

    try {
      await apiFetch(`/api/members/${deleteDialog.memberId}`, { method: "DELETE" });
      toast.success("Member deactivated successfully");
      invalidateCache("members", "members*", "preferences", "preferences*", "assignments", "assignments*");
      setDeleteDialog({
        isOpen: false,
        memberId: null,
        memberName: "",
        isLoading: false,
      });
    } catch (error) {
      if (error instanceof ApiRequestError) {
        toast.error(error.message || "Failed to deactivate member");
      } else {
        console.error("Failed to deactivate member:", error);
        toast.error("Failed to deactivate member. Please try again.");
      }
      setDeleteDialog((prev) => ({ ...prev, isLoading: false }));
    }
  }

  async function handleReactivateMember(memberId: string) {
    try {
      await apiFetch(`/api/members/${memberId}`, {
        method: "PUT",
        body: { isActive: true },
      });
      toast.success("Member reactivated successfully");
      invalidateCache("members", "members*");
    } catch (error) {
      if (error instanceof ApiRequestError) {
        toast.error(error.message || "Failed to reactivate member");
      } else {
        console.error("Failed to reactivate member:", error);
        toast.error("Failed to reactivate member. Please try again.");
      }
    }
  }

  function handlePermanentDeleteMember(memberId: string) {
    const member = members?.find((m) => m.id === memberId);
    if (!member) return;

    setPermanentDeleteDialog({
      isOpen: true,
      memberId,
      memberName: member.alias,
      isLoading: false,
    });
  }

  async function confirmPermanentDelete() {
    if (!permanentDeleteDialog.memberId) return;

    setPermanentDeleteDialog((prev) => ({ ...prev, isLoading: true }));

    try {
      await apiFetch(
        `/api/members/${permanentDeleteDialog.memberId}/permanent`,
        { method: "DELETE" },
      );
      toast.success("Member permanently deleted");
      invalidateCache("members", "members*", "assignments", "assignments*", "preferences", "preferences*");
      setPermanentDeleteDialog({
        isOpen: false,
        memberId: null,
        memberName: "",
        isLoading: false,
      });
    } catch (error) {
      if (error instanceof ApiRequestError) {
        toast.error(error.message || "Failed to permanently delete member");
      } else {
        toast.error("Failed to permanently delete member. Please try again.");
      }
      setPermanentDeleteDialog((prev) => ({ ...prev, isLoading: false }));
    }
  }

  useKeyboardShortcuts([
    {
      key: "Escape",
      handler: () => {
        if (deleteDialog.isOpen && !deleteDialog.isLoading) {
          setDeleteDialog({
            isOpen: false,
            memberId: null,
            memberName: "",
            isLoading: false,
          });
        }
        if (permanentDeleteDialog.isOpen && !permanentDeleteDialog.isLoading) {
          setPermanentDeleteDialog({
            isOpen: false,
            memberId: null,
            memberName: "",
            isLoading: false,
          });
        }
      },
    },
  ]);

  async function loadMembers() {
    await refetchMembers();
  }

  function handleExportMapping() {
    setIsExporting(true);
    try {
      const doc = new jsPDF();
      doc.setFontSize(18);
      doc.text("Pseudonym Conversion Table", 14, 20);

      doc.setFontSize(10);
      doc.setTextColor(100);
      doc.text("CONFIDENTIAL - FOR INTERNAL USE ONLY", 14, 28);
      doc.text(`Generated on: ${formatTimestamp(new Date())}`, 14, 34);

      const tableData = (members || []).map((m) => [
        m.alias,
        "____________________",
      ]);

      autoTable(doc, {
        startY: 40,
        head: [["Alias (System Name)", "Real Name (Fill Manually)"]],
        body: tableData,
        headStyles: { fillColor: [30, 41, 59] },
        styles: { fontSize: 10, cellPadding: 5 },
      });

      doc.save("ShiftAware_Pseudonym_Mapping_Template.pdf");
    } catch (error) {
      console.error("Export failed:", error);
      toast.error("Failed to generate mapping template");
    } finally {
      setIsExporting(false);
    }
  }

  if (!auth.loading && !isGlobal && !selectedEnvironmentId) {
    return (
      <div className="text-center py-8 text-gray-500">Select a trade in the header</div>
    );
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-64" variant="text" />
        <SkeletonList count={5} />
      </div>
    );
  }

  const filteredMembers = (members || []).filter((m) =>
    m.alias.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  return (
    <>
      <ConfirmDialog
        isOpen={deleteDialog.isOpen}
        onClose={() => {
          if (!deleteDialog.isLoading) {
            setDeleteDialog({
              isOpen: false,
              memberId: null,
              memberName: "",
              isLoading: false,
            });
          }
        }}
        onConfirm={confirmDelete}
        title="Deactivate Member"
        message={`Are you sure you want to deactivate "${deleteDialog.memberName}"? This will remove all their shift assignments, preferences, and trade registrations for active trades. Completed trade history is preserved. This action can be reversed by reactivating the member, but assignments will need to be replanned.`}
        confirmText="Deactivate"
        cancelText="Cancel"
        variant="destructive"
        isLoading={deleteDialog.isLoading}
      />
      <ConfirmDialog
        isOpen={permanentDeleteDialog.isOpen}
        onClose={() => {
          if (!permanentDeleteDialog.isLoading) {
            setPermanentDeleteDialog({
              isOpen: false,
              memberId: null,
              memberName: "",
              isLoading: false,
            });
          }
        }}
        onConfirm={confirmPermanentDelete}
        title="Permanently Delete Member"
        message={`This will permanently delete "${permanentDeleteDialog.memberName}" and remove all their preferences, assignments, and trade registrations. This cannot be undone.`}
        confirmText="Delete Permanently"
        cancelText="Cancel"
        variant="destructive"
        isLoading={permanentDeleteDialog.isLoading}
      />
      <div className="space-y-8">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-3xl font-bold text-gray-900 tracking-tight">
                Team Members
              </h1>
              <ScopeBadge level={isGlobal ? "global" : "trade"} />
              {!isGlobal && selectedEnvironment && (
                <span className="text-sm font-bold text-gray-700 bg-gray-50 px-3 py-1 rounded-lg">
                  {selectedEnvironment.name}
                </span>
              )}
            </div>
            <p className="text-gray-500 font-medium">
              {isGlobal
                ? "Manage global member profiles shared across every festival and trade"
                : `Manage members registered in ${selectedEnvironment?.name ?? "the selected trade"}`}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Button
              variant="secondary"
              onClick={handleExportMapping}
              disabled={isExporting || !members || members.length === 0}
              className="flex items-center gap-2 bg-white border-gray-200 text-gray-700 hover:bg-gray-50 shadow-sm"
            >
              <Download className="w-4 h-4" />
              {isExporting ? "Generating..." : "Export Mapping"}
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 space-y-6">
            <Card className="shadow-sm p-2">
              <div className="relative">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
                <input
                  type="text"
                  placeholder="Search by alias..."
                  className="w-full pl-12 pr-4 py-3 bg-transparent focus:outline-none text-gray-900 font-medium placeholder:text-gray-400"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
            </Card>

            <div className="grid gap-4 md:grid-cols-2">
              {filteredMembers.map((member) => (
                <Card
                  key={member.id}
                  className="shadow-sm hover:shadow-md transition-all p-6 group"
                >
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-4">
                      <button
                        onClick={() => setProfileCardMember(member)}
                        className="w-14 h-14 rounded-2xl bg-gray-50 flex items-center justify-center text-3xl shadow-inner border border-gray-100 group-hover:scale-110 transition-transform cursor-pointer"
                        title={`View ${member.alias}'s profile`}
                      >
                        {member.avatarId}
                      </button>
                      <div>
                        <h3 className="text-lg font-bold text-gray-900 leading-tight">
                          {member.alias}
                        </h3>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {!member.isActive && (
                        <div className="flex items-center gap-1">
                          <span className="text-[10px] font-bold text-red-500 bg-red-50 px-2 py-0.5 rounded-full uppercase tracking-wider">
                            Inactive
                          </span>
                          <button
                            onClick={() => handleReactivateMember(member.id)}
                            className="p-1.5 rounded-lg text-green-600 hover:bg-green-50 transition-colors"
                            aria-label={`Reactivate ${member.alias}`}
                            title="Reactivate member"
                          >
                            <UserCheck className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handlePermanentDeleteMember(member.id)}
                            className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                            aria-label={`Permanently delete ${member.alias}`}
                            title="Permanently delete member"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                      {member.isActive && (
                        <button
                          onClick={() => handleDeleteMember(member.id)}
                          className="p-2 rounded-lg text-gray-400 hover:text-amber-600 hover:bg-amber-50 transition-colors"
                          aria-label={`Deactivate ${member.alias}`}
                          title="Deactivate member"
                        >
                          <UserX className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          </div>

          <div className="space-y-6">
            <Card className="bg-gradient-to-br from-primary-600 to-primary-700 text-white p-8 border-none shadow-xl">
              <div className="w-12 h-12 rounded-2xl bg-white/20 flex items-center justify-center mb-6">
                <UserCircle2 className="w-6 h-6" />
              </div>
              <h3 className="text-2xl font-black mb-2 leading-tight">
                Privacy First Staffing
              </h3>
              <p className="text-sm text-primary-100 leading-relaxed opacity-90">
                Team members use aliases to protect their real identities in
                the system. Use the mapping template to keep local track of
                real names.
              </p>
            </Card>

            <Card className="bg-white border-none shadow-sm p-6">
              <h4 className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-4">
                Quick Stats
              </h4>
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-gray-600">
                    Total Records
                  </span>
                  <span className="text-sm font-black text-gray-900">
                    {members?.length || 0}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-gray-600">
                    Active Duty
                  </span>
                  <span className="text-sm font-black text-success-600">
                    {(members || []).filter((m) => m.isActive).length}
                  </span>
                </div>
              </div>
            </Card>
          </div>
        </div>
      </div>

      <ProfileDetailCard
        member={profileCardMember}
        onClose={() => setProfileCardMember(null)}
        editable
        onUpdate={loadMembers}
        environmentId={selectedEnvironmentId ?? undefined}
        attributeDefinitions={attributeDefinitions}
        tradeWindow={
          selectedEnvironment?.startDate && selectedEnvironment?.endDate
            ? { start: selectedEnvironment.startDate, end: selectedEnvironment.endDate }
            : undefined
        }
      />
    </>
  );
}
