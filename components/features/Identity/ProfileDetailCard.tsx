"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { humanize } from "@/lib/utils/humanize";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { EmojiPicker } from "@/components/ui/EmojiPicker";
import { useToast } from "@/components/ui/Toast";
import { apiFetch, ApiRequestError } from "@/lib/api/client";
import { AttributeValueField } from "./AttributeValueField";
import { parseStoredAttributeValue } from "@/lib/utils/attribute-value";
interface RawAttribute {
  name?: string;
  value?: unknown;
  definition?: {
    name?: string;
    label?: string;
    type?: string;
    options?: string[];
  } | null;
}

interface ProfileMember {
  id?: string;
  alias: string;
  avatarId?: string;
  capabilities?: string[];
  attributes?: RawAttribute[];
}

function attributeName(attr: RawAttribute): string {
  return attr.name || attr.definition?.name || attr.definition?.label || "";
}

function formatAttributeValue(value: unknown): string {
  let parsed = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return value;
    }
  }
  if (parsed === null || parsed === undefined) return "";
  if (Array.isArray(parsed)) return parsed.map(String).join(", ");
  if (typeof parsed === "object") return JSON.stringify(parsed);
  return String(parsed);
}

interface AttributeDefinition {
  id: string;
  name: string;
  label: string;
  type: "BOOLEAN" | "SELECT" | "MULTISELECT" | "TEXT" | "TIME_CONSTRAINT";
  required: boolean;
  options?: string[];
}

interface ProfileDetailCardProps {
  member: ProfileMember | null;
  onClose: () => void;
  editable?: boolean;
  onUpdate?: (updates: Partial<ProfileMember>) => Promise<void>;
  environmentId?: string;
  attributeDefinitions?: AttributeDefinition[];
  variant?: "modal" | "inline";
  tradeWindow?: { start: string; end: string };
}

function AttributeList({
  attributes,
  definitions = [],
}: {
  attributes: RawAttribute[];
  definitions?: AttributeDefinition[];
}) {
  return (
    <div className="space-y-1">
      {attributes.map((attr, index) => {
        const name = attributeName(attr);
        const definition = attr.definition;
        const def =
          definitions.find((d) => d.name === name) ??
          (definition?.type === "TIME_CONSTRAINT"
            ? {
                id: name,
                name,
                label: definition.label || humanize(name || "attribute"),
                type: "TIME_CONSTRAINT" as const,
                required: false,
              }
            : undefined);
        const label = def?.label || humanize(name || "attribute");
        if (def?.type === "TIME_CONSTRAINT") {
          const rawValue =
            typeof attr.value === "string"
              ? attr.value
              : JSON.stringify(attr.value ?? "");
          return (
            <div key={`${name || "attribute"}-${index}`} className="px-3 py-1.5 bg-gray-50 rounded-lg">
              <span className="text-xs font-medium text-gray-600 block mb-1">
                {label}
              </span>
              <AttributeValueField attr={def} value={rawValue} readOnly />
            </div>
          );
        }
        return (
          <div
            key={`${name || "attribute"}-${index}`}
            className="flex justify-between items-center px-3 py-1.5 bg-gray-50 rounded-lg"
          >
            <span className="text-xs font-medium text-gray-600">
              {label}
            </span>
            <span className="text-xs font-bold text-gray-900">{formatAttributeValue(attr.value)}</span>
          </div>
        );
      })}
    </div>
  );
}

export function ProfileDetailCard({
  member,
  onClose,
  editable = false,
  onUpdate,
  environmentId,
  attributeDefinitions = [],
  variant = "modal",
  tradeWindow,
}: ProfileDetailCardProps) {
  const isInline = variant === "inline";
  const toast = useToast();
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState<ProfileMember | null>(null);
  const [attributeValues, setAttributeValues] = useState<
    Record<string, unknown>
  >({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!member) return;
    setDraft(member);
    const attrs: Record<string, unknown> = {};
    for (const a of member.attributes || []) {
      const name = attributeName(a);
      if (!name) continue;
      attrs[name] = parseStoredAttributeValue(a.value);
    }
    setAttributeValues(attrs);
  }, [member]);

  useEffect(() => {
    if (!member) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (isEditing) setIsEditing(false);
        else onClose();
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [member, isEditing, onClose]);

  if (!member) return null;

  async function handleSave() {
    if (!draft?.id || !onUpdate) return;
    setSaving(true);
    try {
      const updateBody: { id: string; alias: string; avatarId?: string } = {
        id: draft.id,
        alias: draft.alias,
      };
      // Send the avatar only when changed: an existing seeded avatar may be reserved.
      if (draft.avatarId && draft.avatarId !== member?.avatarId) {
        updateBody.avatarId = draft.avatarId;
      }
      await apiFetch(`/api/members/${draft.id}`, {
        method: "PUT",
        body: updateBody,
      });
      if (environmentId && attributeDefinitions.length > 0) {
        for (const attr of attributeDefinitions) {
          const val = attributeValues[attr.name];
          if (val === undefined) continue;
          try {
            await apiFetch(`/api/members/${draft.id}/attributes`, {
              method: "POST",
              body: { environmentId, key: attr.name, value: val },
            });
          } catch (err) {
            if (err instanceof ApiRequestError) {
              toast.error(err.message || "Failed to save attributes");
              return;
            }
            throw err;
          }
        }
      }
      await onUpdate(draft);
      setIsEditing(false);
      toast.success("Profile updated");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update");
    } finally {
      setSaving(false);
    }
  }

  const displayMember = isEditing ? draft : member;
  if (!displayMember) return null;

  const content = (
    <div
      className={cn(
        "bg-white rounded-2xl p-8 max-w-xs w-full",
        isInline && "shadow-none border-none",
        !isInline && "shadow-2xl",
      )}
      onClick={(e) => !isInline && e.stopPropagation()}
    >
      {/* Avatar */}
      <div className="flex flex-col items-center gap-3 mb-6">
        {isEditing && draft ? (
          <EmojiPicker
            label="Avatar"
            value={draft.avatarId || "👤"}
            onChange={(emoji) => setDraft({ ...draft, avatarId: emoji })}
          />
        ) : (
          <div className="w-20 h-20 rounded-2xl bg-gray-50 flex items-center justify-center text-5xl shadow-inner border border-gray-100">
            {displayMember.avatarId || "👤"}
          </div>
        )}
        {isEditing && draft ? (
          <Input
            value={draft.alias}
            onChange={(e) => setDraft({ ...draft, alias: e.target.value })}
            placeholder="Alias"
            className="text-center text-lg font-bold"
          />
        ) : (
          <h2 className="text-2xl font-black text-gray-900">
            {displayMember.alias}
          </h2>
        )}
      </div>

      {/* Attributes */}
      {isEditing && attributeDefinitions.length > 0 ? (
        <div className="mt-4 space-y-2">
          <p className="text-xs font-black uppercase tracking-widest text-gray-400 text-center">
            Attributes
          </p>
          <div className="space-y-3">
            {attributeDefinitions.map((attr) => (
              <div key={attr.id}>
                <label className="block text-xs font-medium text-gray-600 mb-1">
                  {attr.label}
                  {attr.required && (
                    <span className="text-red-500 ml-1">*</span>
                  )}
                </label>
                <AttributeValueField
                  attr={attr}
                  value={attributeValues[attr.name]}
                  onChange={(v) =>
                    setAttributeValues((prev) => ({ ...prev, [attr.name]: v }))
                  }
                  tradeWindow={tradeWindow}
                />
              </div>
            ))}
          </div>
        </div>
      ) : (
        displayMember.attributes &&
        displayMember.attributes.length > 0 && (
          <div className="mt-4 space-y-2">
            <p className="text-xs font-black uppercase tracking-widest text-gray-400 text-center">
              Attributes
            </p>
            <AttributeList attributes={displayMember.attributes} definitions={attributeDefinitions} />
          </div>
        )
      )}

      {/* Actions */}
      {editable && draft?.id && (
        <div className="mt-6 flex gap-2 justify-center">
          {isEditing ? (
            <>
              <Button
                variant="secondary"
                onClick={() => setIsEditing(false)}
                disabled={saving}
              >
                Cancel
              </Button>
              <Button onClick={handleSave} disabled={saving}>
                {saving ? "Saving..." : "Save"}
              </Button>
            </>
          ) : (
            <Button onClick={() => setIsEditing(true)}>Edit</Button>
          )}
        </div>
      )}

      {/* Close hint */}
      {!isEditing && !isInline && (
        <p className="text-xs text-gray-400 text-center mt-6">
          Click outside or press Esc to close
        </p>
      )}
    </div>
  );

  if (isInline) {
    return <div className="w-full">{content}</div>;
  }

  return (
    <div
      data-testid="profile-card-backdrop"
      className="fixed inset-0 bg-gray-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      {content}
    </div>
  );
}
