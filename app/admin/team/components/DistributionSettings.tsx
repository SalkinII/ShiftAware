"use client";

import { useState, useEffect } from "react";
import { Plus, Trash2, Info } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { ScopeBadge } from "@/components/ui/ScopeBadge";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { useEnvironmentContext } from "@/lib/contexts/EnvironmentContext";
import { resolveShiftLimits } from "@/lib/domain/shift-limits";
import { apiFetch, apiGet, ApiRequestError } from "@/lib/api/client";
import {
  getValidOperators,
  isBalanceModeAvailable,
} from "@/lib/algorithm/rule-compatibility";

interface AttributeRule {
  id: string;
  ruleKind?: "FILTER" | "BALANCE";
  shiftType: string;
  attribute: string;
  operator: "EQUALS" | "NOT_EQUALS" | "CONTAINS" | "ONE_OF";
  value: string;
  balanceMode?: "REQUIRE_ONE" | "REQUIRE_RATIO";
  minRatio?: number;
  maxRatio?: number;
}

interface DistributionConfig {
  fairnessWeight: number; // 0-100
  preferenceWeight: number; // 0-100
  minShiftsPerPerson: number;
  /** null means unlimited */
  maxShiftsPerPerson: number | null;
  minRestHours: number;
  attributeRules: AttributeRule[];
}

export function DistributionSettings() {
  const toast = useToast();
  const { selectedEnvironmentId, selectedEnvironment } = useEnvironmentContext();
  const [config, setConfig] = useState<DistributionConfig>({
    fairnessWeight: 50,
    preferenceWeight: 50,
    minShiftsPerPerson: 2,
    maxShiftsPerPerson: null,
    minRestHours: 8,
    attributeRules: [],
  });

  const [minShiftsError, setMinShiftsError] = useState<string | null>(null);
  const [, setShowAddRule] = useState(false);
  const [attributeDefinitions, setAttributeDefinitions] = useState<
    Array<{
      id: string;
      name: string;
      label: string;
      type: string;
      options: string[];
    }>
  >([]);
  const [templates, setTemplates] = useState<
    Array<{ id: string; name: string }>
  >([]);

  // Load config when event changes
  useEffect(() => {
    if (!selectedEnvironmentId) return;
    const ac = new AbortController();
    const signal = ac.signal;

    (async () => {
      try {
        const [attrData, tplData] = await Promise.all([
          apiGet<any[]>(`/api/environments/${selectedEnvironmentId}/attributes`, { signal }).catch(() => null),
          apiGet<{ assigned?: any[]; eventSpecific?: any[] }>(`/api/environments/${selectedEnvironmentId}/templates`, { signal }).catch(() => null),
        ]);
        if (signal.aborted) return;
        if (attrData) {
          setAttributeDefinitions(attrData || []);
        }
        if (tplData) {
          const all = [
            ...(tplData.assigned || []),
            ...(tplData.eventSpecific || []),
          ];
          setTemplates(all);
        }

        const cfg = await apiGet<any>(`/api/environments/${selectedEnvironmentId}/config`, {
          signal,
        }).catch(() => null);
        if (signal.aborted) return;
        if (cfg) {
            const weights = cfg.algorithmWeights || {};
            let fairness = weights._uiFairness ?? 50;
            let preferences = weights._uiPreferences ?? 30;
            if (
              weights._uiFairness === undefined &&
              weights.preferenceMatch !== undefined
            ) {
              const wb = weights.workloadFairness || 0;
              const pm = weights.preferenceMatch || 0;
              const total = wb + pm;
              fairness = total > 0 ? Math.round((wb / total) * 100) : 50;
              preferences = total > 0 ? Math.round((pm / total) * 100) : 30;
            }
            const limits = resolveShiftLimits(cfg);
            setConfig({
              fairnessWeight: fairness,
              preferenceWeight: preferences,
              minShiftsPerPerson: limits.minShifts,
              maxShiftsPerPerson: limits.maxShifts,
              minRestHours: limits.minRestHours,
              attributeRules: (cfg.allocationRules || []).map(
                (r: AttributeRule) => ({
                  ...r,
                  ruleKind: r.ruleKind || "FILTER",
                }),
              ),
            });
        }
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
        console.error("Failed to fetch attribute definitions:", error);
      }
    })();

    return () => {
      ac.abort();
    };
  }, [selectedEnvironmentId]);

  async function loadConfig() {
    if (!selectedEnvironmentId) return;

    try {
      const cfg = await apiGet<any>(`/api/environments/${selectedEnvironmentId}/config`);
      if (cfg) {
          // Reverse-map: check for preserved UI values first, fallback to derivation
          const weights = cfg.algorithmWeights || {};
          let fairness = weights._uiFairness ?? 50;
          let preferences = weights._uiPreferences ?? 30;

          // If no UI values stored, derive from 4-factor weights
          if (
            weights._uiFairness === undefined &&
            weights.preferenceMatch !== undefined
          ) {
            const wb = weights.workloadFairness || 0;
            const pm = weights.preferenceMatch || 0;
            const total = wb + pm;
            fairness = total > 0 ? Math.round((wb / total) * 100) : 50;
            preferences = total > 0 ? Math.round((pm / total) * 100) : 30;
          }

          const limits = resolveShiftLimits(cfg);
          setConfig({
            fairnessWeight: fairness,
            preferenceWeight: preferences,
            minShiftsPerPerson: limits.minShifts,
            maxShiftsPerPerson: limits.maxShifts,
            minRestHours: limits.minRestHours,
            attributeRules: (cfg.allocationRules || []).map(
              (r: AttributeRule) => ({
                ...r,
                ruleKind: r.ruleKind || "FILTER",
              }),
            ),
          });
      }
    } catch (error) {
      console.error("Failed to load config:", error);
    }
  }

  const handleWeightChange = (
    key: "fairnessWeight" | "preferenceWeight",
    value: number,
  ) => {
    setConfig({ ...config, [key]: value });
  };

  const handleAddRule = () => {
    const newRule: AttributeRule = {
      id: Date.now().toString(),
      ruleKind: "FILTER",
      shiftType: templates[0]?.id || "",
      attribute: "",
      operator: "EQUALS",
      value: "",
    };
    setConfig({
      ...config,
      attributeRules: [...config.attributeRules, newRule],
    });
    setShowAddRule(false);
  };

  const handleDeleteRule = (id: string) => {
    setConfig({
      ...config,
      attributeRules: config.attributeRules.filter((rule) => rule.id !== id),
    });
  };

  const handleUpdateRule = (
    id: string,
    field: keyof AttributeRule,
    value: string | number,
  ) => {
    setConfig({
      ...config,
      attributeRules: config.attributeRules.map((rule) => {
        if (rule.id !== id) return rule;
        if (field === "minRatio" || field === "maxRatio") {
          return {
            ...rule,
            [field]: typeof value === "number" ? value : parseFloat(value),
          };
        }
        return { ...rule, [field]: value };
      }),
    });
  };

  const handleSave = async () => {
    if (!selectedEnvironmentId) {
      toast.error("Please select a trade first");
      return;
    }

    try {
      // Map UI sliders to 2-factor weights
      const total = config.fairnessWeight + config.preferenceWeight;
      const fairnessNorm = config.fairnessWeight / total;
      const prefNorm = config.preferenceWeight / total;

      await apiFetch(`/api/environments/${selectedEnvironmentId}/config`, {
        method: "PUT",
        body: {
          minShiftsPerPerson: config.minShiftsPerPerson,
          algorithmWeights: {
            preferenceMatch: Math.round(prefNorm * 100) / 100,
            workloadFairness: Math.round(fairnessNorm * 100) / 100,
            _uiFairness: config.fairnessWeight,
            _uiPreferences: config.preferenceWeight,
          },
          balanceThresholds: {
            // Empty max = unlimited = key omitted (stored thresholds are numbers only)
            ...(config.maxShiftsPerPerson !== null
              ? { maxShiftsPerPerson: config.maxShiftsPerPerson }
              : {}),
            minRestHours: config.minRestHours,
          },
          allocationRules: config.attributeRules,
        },
      });
      setMinShiftsError(null);
      toast.success("Distribution settings saved");
    } catch (error) {
      if (error instanceof ApiRequestError) {
        const minIssue = Array.isArray(error.details)
          ? error.details.find(
              (d: { path?: string; message?: string }) =>
                d.path === "minShiftsPerPerson",
            )
          : undefined;
        setMinShiftsError(minIssue?.message ?? null);
        toast.error(error.message || "Failed to save settings");
      } else {
        toast.error("Failed to save settings");
      }
    }
  };

  if (!selectedEnvironmentId) {
    return (
      <div className="text-center py-8 text-gray-500">
        Please select a trade from the header dropdown to configure allocation
        settings.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <h3 className="text-lg font-bold text-gray-900">
            Distribution Logic
          </h3>
          <ScopeBadge level="trade" />
          {selectedEnvironment && (
            <span className="text-sm font-bold text-gray-700 bg-gray-50 px-3 py-1 rounded-lg">
              {selectedEnvironment.name}
            </span>
          )}
        </div>
        <p className="text-sm text-gray-500">
          Configure how the algorithm assigns team members to shifts in this trade
        </p>
      </div>

      {/* Weights Section */}
      <Card className="p-6">
        <h4 className="text-md font-bold text-gray-900 mb-4 flex items-center gap-2">
          Algorithm Weights
          <Info className="w-4 h-4 text-gray-400" />
        </h4>

        <div className="space-y-6">
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-sm font-medium text-gray-700">
                Fairness Weight
              </label>
              <span className="text-sm font-bold text-primary-600">
                {config.fairnessWeight}%
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="100"
              value={config.fairnessWeight}
              onChange={(e) =>
                handleWeightChange("fairnessWeight", Number(e.target.value))
              }
              className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-primary-500"
            />
            <p className="text-xs text-gray-500 mt-1">
              How much to prioritize equal distribution of shifts among team
              members
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-sm font-medium text-gray-700">
                Preference Weight
              </label>
              <span className="text-sm font-bold text-primary-600">
                {config.preferenceWeight}%
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="100"
              value={config.preferenceWeight}
              onChange={(e) =>
                handleWeightChange("preferenceWeight", Number(e.target.value))
              }
              className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-primary-500"
            />
            <p className="text-xs text-gray-500 mt-1">
              How much to prioritize team member preferences for specific shifts
            </p>
          </div>
        </div>
      </Card>

      {/* Constraints Section */}
      <Card className="p-6">
        <h4 className="text-md font-bold text-gray-900 mb-4">Constraints</h4>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="min-shifts-per-person"
              className="block text-sm font-medium text-gray-700 mb-2"
            >
              Min shifts per person
            </label>
            <input
              id="min-shifts-per-person"
              type="number"
              min="0"
              max="50"
              value={config.minShiftsPerPerson}
              onChange={(e) => {
                setMinShiftsError(null);
                setConfig({
                  ...config,
                  minShiftsPerPerson: Number(e.target.value),
                });
              }}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
            />
            {minShiftsError && (
              <p className="text-xs text-red-600 mt-1">{minShiftsError}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="max-shifts-per-person"
              className="block text-sm font-medium text-gray-700 mb-2"
            >
              Max shifts per person
            </label>
            <input
              id="max-shifts-per-person"
              type="number"
              min="0"
              max="50"
              placeholder="Unlimited"
              value={config.maxShiftsPerPerson ?? ""}
              onChange={(e) =>
                setConfig({
                  ...config,
                  maxShiftsPerPerson:
                    e.target.value === "" ? null : Number(e.target.value),
                })
              }
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Min Rest Hours
            </label>
            <input
              type="number"
              min="0"
              max="24"
              value={config.minRestHours}
              onChange={(e) =>
                setConfig({ ...config, minRestHours: Number(e.target.value) })
              }
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
            />
          </div>
        </div>
      </Card>

      {/* Attribute Rules Section */}
      <Card className="p-6">
        <div className="flex items-center justify-between mb-4">
          <h4 className="text-md font-bold text-gray-900">Attribute Rules</h4>
          <Button size="sm" onClick={handleAddRule}>
            <Plus className="w-4 h-4 mr-1" />
            Add Rule
          </Button>
        </div>

        <div className="space-y-3">
          {config.attributeRules.length === 0 ? (
            <p className="text-sm text-gray-500 text-center py-4">
              No attribute rules defined. Click "Add Rule" to create one.
            </p>
          ) : (
            config.attributeRules.map((rule) => {
              const selectedAttr = attributeDefinitions.find(
                (a) => a.name === rule.attribute,
              );
              const attrType = selectedAttr?.type || "TEXT";
              const canBalance = isBalanceModeAvailable(attrType);
              const validOperators = getValidOperators(
                attrType,
                rule.ruleKind || "FILTER",
              );

              return (
                <div
                  key={rule.id}
                  className="flex items-center gap-3 p-3 bg-gray-50 rounded border border-gray-200"
                >
                  <div className="flex-1 flex flex-col gap-2">
                    <div className="grid grid-cols-5 gap-2">
                      <select
                        value={rule.ruleKind || "FILTER"}
                        onChange={(e) => {
                          const newKind = e.target.value as
                            | "FILTER"
                            | "BALANCE";
                          const updates: Partial<AttributeRule> = {
                            ruleKind: newKind,
                          };
                          if (newKind === "FILTER") {
                            updates.balanceMode = undefined;
                          }
                          const newValidOps = getValidOperators(
                            attrType,
                            newKind,
                          );
                          if (!newValidOps.includes(rule.operator)) {
                            updates.operator = (newValidOps[0] ||
                              "EQUALS") as AttributeRule["operator"];
                          }
                          setConfig({
                            ...config,
                            attributeRules: config.attributeRules.map((r) =>
                              r.id === rule.id ? { ...r, ...updates } : r,
                            ),
                          });
                        }}
                        className="px-2 py-1.5 text-sm border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-primary-500"
                      >
                        <option value="FILTER">Filter</option>
                        {canBalance && <option value="BALANCE">Balance</option>}
                      </select>

                      <select
                        value={rule.shiftType}
                        onChange={(e) =>
                          handleUpdateRule(rule.id, "shiftType", e.target.value)
                        }
                        className="px-2 py-1.5 text-sm border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-primary-500"
                      >
                        {templates.length === 0 ? (
                          <option value="">No templates loaded</option>
                        ) : (
                          templates.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))
                        )}
                      </select>

                      <select
                        value={rule.attribute}
                        onChange={(e) => {
                          const newAttrName = e.target.value;
                          const newAttr = attributeDefinitions.find(
                            (a) => a.name === newAttrName,
                          );
                          const newType = newAttr?.type || "TEXT";
                          const newKind = rule.ruleKind || "FILTER";
                          const updates: Partial<AttributeRule> = {
                            attribute: newAttrName,
                          };
                          if (
                            newKind === "BALANCE" &&
                            !isBalanceModeAvailable(newType)
                          ) {
                            updates.ruleKind = "FILTER";
                            updates.balanceMode = undefined;
                          }
                          const ops = getValidOperators(
                            newType,
                            updates.ruleKind || newKind,
                          );
                          if (!ops.includes(rule.operator)) {
                            updates.operator = (ops[0] ||
                              "EQUALS") as AttributeRule["operator"];
                          }
                          setConfig({
                            ...config,
                            attributeRules: config.attributeRules.map((r) =>
                              r.id === rule.id ? { ...r, ...updates } : r,
                            ),
                          });
                        }}
                        className="px-2 py-1.5 text-sm border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-primary-500"
                      >
                        <option value="">Select attribute...</option>
                        {attributeDefinitions.map((attr) => (
                          <option key={attr.id} value={attr.name}>
                            {attr.label}
                          </option>
                        ))}
                      </select>

                      <select
                        value={
                          validOperators.includes(rule.operator)
                            ? rule.operator
                            : validOperators[0] || ""
                        }
                        onChange={(e) =>
                          handleUpdateRule(
                            rule.id,
                            "operator",
                            e.target.value as AttributeRule["operator"],
                          )
                        }
                        className="px-2 py-1.5 text-sm border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-primary-500"
                      >
                        {validOperators.map((op) => (
                          <option key={op} value={op}>
                            {op === "EQUALS"
                              ? "Equals"
                              : op === "NOT_EQUALS"
                                ? "Not Equals"
                                : op === "CONTAINS"
                                  ? "Contains"
                                  : "One Of"}
                          </option>
                        ))}
                      </select>

                      {(() => {
                        if (selectedAttr?.type === "BOOLEAN") {
                          return (
                            <select
                              value={rule.value}
                              onChange={(e) =>
                                handleUpdateRule(
                                  rule.id,
                                  "value",
                                  e.target.value,
                                )
                              }
                              className="px-2 py-1.5 text-sm border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-primary-500"
                            >
                              <option value="">Select...</option>
                              <option value="true">Yes</option>
                              <option value="false">No</option>
                            </select>
                          );
                        }
                        if (rule.operator === "ONE_OF") {
                          return (
                            <input
                              type="text"
                              value={rule.value}
                              onChange={(e) =>
                                handleUpdateRule(
                                  rule.id,
                                  "value",
                                  e.target.value,
                                )
                              }
                              placeholder="e.g. FINTA, M (comma-separated)"
                              className="px-2 py-1.5 text-sm border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-primary-500 flex-1 min-w-0"
                            />
                          );
                        }
                        if (
                          selectedAttr &&
                          selectedAttr.options &&
                          selectedAttr.options.length > 0
                        ) {
                          return (
                            <select
                              value={rule.value}
                              onChange={(e) =>
                                handleUpdateRule(
                                  rule.id,
                                  "value",
                                  e.target.value,
                                )
                              }
                              className="px-2 py-1.5 text-sm border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-primary-500"
                            >
                              <option value="">Select value...</option>
                              {selectedAttr.options.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          );
                        }
                        return (
                          <input
                            type="text"
                            value={rule.value}
                            onChange={(e) =>
                              handleUpdateRule(rule.id, "value", e.target.value)
                            }
                            placeholder="Value..."
                            className="px-2 py-1.5 text-sm border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-primary-500"
                          />
                        );
                      })()}
                    </div>

                    {(rule.ruleKind || "FILTER") === "BALANCE" && (
                      <div className="flex items-center gap-3">
                        <select
                          value={rule.balanceMode || "REQUIRE_ONE"}
                          onChange={(e) =>
                            handleUpdateRule(
                              rule.id,
                              "balanceMode",
                              e.target.value,
                            )
                          }
                          className="px-2 py-1.5 text-sm border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-primary-500"
                        >
                          <option value="REQUIRE_ONE">Require One</option>
                          <option value="REQUIRE_RATIO">Require Ratio</option>
                        </select>
                        {rule.balanceMode === "REQUIRE_RATIO" && (
                          <div className="flex gap-2 items-center">
                            <input
                              type="number"
                              min="0"
                              max="100"
                              value={Math.round((rule.minRatio ?? 0) * 100)}
                              onChange={(e) =>
                                handleUpdateRule(
                                  rule.id,
                                  "minRatio",
                                  Number(e.target.value) / 100,
                                )
                              }
                              placeholder="Min %"
                              className="w-20 px-2 py-1.5 text-sm border border-gray-300 rounded"
                            />
                            <span className="text-sm text-gray-500">–</span>
                            <input
                              type="number"
                              min="0"
                              max="100"
                              value={Math.round((rule.maxRatio ?? 1) * 100)}
                              onChange={(e) =>
                                handleUpdateRule(
                                  rule.id,
                                  "maxRatio",
                                  Number(e.target.value) / 100,
                                )
                              }
                              placeholder="Max %"
                              className="w-20 px-2 py-1.5 text-sm border border-gray-300 rounded"
                            />
                            <span className="text-sm text-gray-500">
                              % ratio
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleDeleteRule(rule.id)}
                  >
                    <Trash2 className="w-4 h-4 text-error-600" />
                  </Button>
                </div>
              );
            })
          )}
        </div>

        <p className="text-xs text-gray-500 mt-3">
          <strong>Filter</strong> rules gate individual candidates (e.g.,
          &quot;Driver requires can_drive = YES&quot;). <strong>Balance</strong>{" "}
          rules enforce shift composition (e.g., &quot;At least one FINTA member
          per shift&quot;).
        </p>
      </Card>

      {/* Actions */}
      <div className="flex gap-3 flex-wrap">
        <Button onClick={handleSave} variant="primary">
          Save Configuration
        </Button>
      </div>
    </div>
  );
}
