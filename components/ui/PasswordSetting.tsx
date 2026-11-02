"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

interface PasswordSettingProps {
  label: string;
  isSet: boolean;
  value: string;
  onChange: (value: string) => void;
}

export function PasswordSetting({ label, isSet, value, onChange }: PasswordSettingProps) {
  const [resetting, setResetting] = useState(false);

  // A saved password changes isSet; the field then starts from its resting state again.
  useEffect(() => {
    setResetting(false);
  }, [isSet]);

  if (!isSet || resetting) {
    return (
      <div className="space-y-1">
        <Input
          label={label}
          type="password"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={isSet ? "New password" : "Not set"}
          autoComplete="new-password"
        />
        {isSet && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setResetting(false);
              onChange("");
            }}
          >
            Cancel
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <span className="block text-sm font-semibold text-gray-700">{label}</span>
      <div className="flex items-center gap-3">
        <span className="text-sm text-gray-900">Set ✓</span>
        <Button type="button" variant="secondary" size="sm" onClick={() => setResetting(true)}>
          Reset
        </Button>
      </div>
    </div>
  );
}
