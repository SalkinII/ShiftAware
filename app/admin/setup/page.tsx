"use client";

import { useEffect, useState } from "react";
import { Settings, Calendar, Users } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { cn } from "@/lib/utils";
import { useEnvironmentContext } from "@/lib/contexts/EnvironmentContext";
import { EnvironmentSettings } from "./components/EnvironmentSettings";
import { FestivalForm } from "./components/FestivalForm";
import { TemplateManager } from "./components/TemplateManager";
import { AttributeDefinitions } from "./components/AttributeDefinitions";

type TabType = "event" | "templates" | "attributes";

export default function SetupPage() {
  const [activeTab, setActiveTab] = useState<TabType>("event");
  const [selectedFestivalId, setSelectedFestivalId] = useState<string | null>(null);
  const { selectedEnvironment } = useEnvironmentContext();
  const headerFestivalId = selectedEnvironment?.festivalId;

  // The festival of the environment selected in the header; the dropdown can still pick another
  useEffect(() => {
    if (headerFestivalId) setSelectedFestivalId(headerFestivalId);
  }, [headerFestivalId]);

  const tabs = [
    { id: "event" as TabType, label: "Event Settings", icon: Calendar },
    { id: "templates" as TabType, label: "Shift Templates", icon: Settings },
    { id: "attributes" as TabType, label: "Team Attributes", icon: Users },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-gray-900 tracking-tight">
          Event Setup
        </h1>
        <p className="text-gray-500 font-medium">
          Configure event settings, shift templates, and team attributes
        </p>
      </div>

      {/* Tab Navigation */}
      <div className="border-b border-gray-200">
        <nav className="flex gap-1 flex-wrap">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "flex items-center gap-2 py-3 px-3 border-b-2 font-medium text-sm transition-colors min-h-[44px]",
                  activeTab === tab.id
                    ? "border-primary-600 text-primary-600"
                    : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300",
                )}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Tab Content */}
      <div className="py-6">
        {activeTab === "event" && (
          <Card className="p-6 space-y-8">
            <FestivalForm selectedFestivalId={selectedFestivalId} onSelect={setSelectedFestivalId} />
            {selectedFestivalId && <EnvironmentSettings festivalId={selectedFestivalId} />}
          </Card>
        )}

        {activeTab === "templates" && (
          <Card className="p-6">
            <TemplateManager festivalId={selectedFestivalId} />
          </Card>
        )}

        {activeTab === "attributes" && (
          <Card className="p-6">
            <AttributeDefinitions />
          </Card>
        )}
      </div>
    </div>
  );
}
