"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { EmojiPicker } from "@/components/ui/EmojiPicker";
import { AttributeValueField } from "@/components/features/Identity/AttributeValueField";
interface CreateProfileFormProps {
  onSubmit: (profileData: ProfileData) => void;
  // The trade the new profile is registered into
  environmentId: string;
  tradeWindow?: { start: string; end: string };
}

export interface ProfileData {
  alias: string;
  avatarId: string;
  capabilities: string[];
  environmentId: string;
  attributes?: Record<string, any>;
}

type FormState = Omit<ProfileData, "environmentId">;

interface AttributeDefinition {
  id: string;
  name: string;
  label: string;
  type: "BOOLEAN" | "SELECT" | "MULTISELECT" | "TEXT" | "TIME_CONSTRAINT";
  required: boolean;
  options?: string[];
}

export function CreateProfileForm({
  onSubmit,
  environmentId,
  tradeWindow,
}: CreateProfileFormProps) {
  const [formData, setFormData] = useState<FormState>({
    alias: "",
    avatarId: "😊",
    capabilities: ["TEAM_MEMBER"],
    attributes: {},
  });

  const [attributeDefinitions, setAttributeDefinitions] = useState<
    AttributeDefinition[]
  >([]);
  const [loadingAttributes, setLoadingAttributes] = useState(false);

  useEffect(() => {
    async function fetchEventAttributes() {
      setLoadingAttributes(true);
      try {
        const res = await fetch(`/api/environments/${environmentId}/attributes`);
        if (res.ok) {
          const data = await res.json();
          setAttributeDefinitions(data.data || []);
        }
      } catch (error) {
        console.error("Failed to fetch attribute definitions:", error);
      } finally {
        setLoadingAttributes(false);
      }
    }

    setFormData((prev) => ({ ...prev, attributes: {} }));
    fetchEventAttributes();
  }, [environmentId]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit({ ...formData, environmentId });
  };

  const handleAttributeChange = (key: string, value: any) => {
    setFormData((prev) => ({
      ...prev,
      attributes: { ...prev.attributes, [key]: value },
    }));
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div>
        <label
          htmlFor="alias"
          className="block text-sm font-medium text-gray-700 mb-2"
        >
          Display Name (Alias)
        </label>
        <Input
          id="alias"
          type="text"
          value={formData.alias}
          onChange={(e) => setFormData({ ...formData, alias: e.target.value })}
          placeholder="Enter your preferred name"
          required
          className="w-full"
        />
        <p className="text-xs text-gray-500 mt-1">
          This is how you'll appear in the shift calendar
        </p>
      </div>

      <EmojiPicker
        label="Avatar"
        value={formData.avatarId}
        onChange={(emoji) => setFormData({ ...formData, avatarId: emoji })}
      />

      {attributeDefinitions.length > 0 && (
        <div className="space-y-4 pt-4 border-t border-gray-200">
          <h3 className="text-sm font-semibold text-gray-900">
            Trade-Specific Attributes
          </h3>
          {loadingAttributes ? (
            <div className="text-sm text-gray-500">Loading attributes...</div>
          ) : (
            attributeDefinitions.map((attr) => (
              <div key={attr.id}>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  {attr.label}
                  {attr.required && (
                    <span className="text-red-500 ml-1">*</span>
                  )}
                </label>
                <AttributeValueField
                  attr={attr}
                  value={formData.attributes?.[attr.name]}
                  onChange={(v) => handleAttributeChange(attr.name, v)}
                  tradeWindow={tradeWindow}
                />
              </div>
            ))
          )}
        </div>
      )}

      <div className="pt-4 border-t border-gray-200">
        <Button type="submit" variant="primary" className="w-full">
          Create Profile
        </Button>
      </div>
    </form>
  );
}
