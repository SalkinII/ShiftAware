"use client";

import { useState } from "react";
import { Settings, Calendar, Users } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { cn } from "@/lib/utils";
import { useAuthSummary } from "@/lib/auth-client";
import { useEnvironmentContext } from "@/lib/contexts/EnvironmentContext";
import { EnvironmentSettings } from "./components/EnvironmentSettings";
import { FestivalForm, type FestivalListItem } from "./components/FestivalForm";
import { TradeList } from "./components/TradeList";
import { TemplateManager } from "./components/TemplateManager";
import { AttributeDefinitions } from "./components/AttributeDefinitions";
import { useSetupFestival } from "./useSetupFestival";

type TabType = "event" | "templates" | "attributes";

export default function SetupPage() {
  const [activeTab, setActiveTab] = useState<TabType>("event");
  const { festivalId, selectFestival } = useSetupFestival();
  const { roles, festivalAdminIds, tradeAdminIds, loading: authLoading } = useAuthSummary();
  // Festival bar and trade list belong to the global admin and the festival's admin;
  // anyone else (a trade admin) gets only their trade's editor.
  const isFestivalLevel =
    roles.includes("global") ||
    (festivalId ? festivalAdminIds.includes(festivalId) : festivalAdminIds.length > 0);

  const tabs = [
    { id: "event" as TabType, label: "Festival and trades", icon: Calendar },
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
            {authLoading ? (
              <div className="text-gray-500">Loading...</div>
            ) : isFestivalLevel ? (
              <FestivalForm selectedFestivalId={festivalId} onSelect={selectFestival}>
                {(festival) => (
                  <FestivalTrades key={`trades-${festival.id}`} festival={festival} onSelectFestival={selectFestival} />
                )}
              </FestivalForm>
            ) : (
              <OwnTradeEditor tradeAdminIds={tradeAdminIds} />
            )}
          </Card>
        )}

        {activeTab === "templates" && (
          <Card className="p-6">
            <TemplateManager festivalId={festivalId} />
          </Card>
        )}

        {activeTab === "attributes" && (
          <Card className="p-6">
            <AttributeDefinitions festivalId={festivalId} />
          </Card>
        )}
      </div>
    </div>
  );
}

/** The festival's trade list and, below it, the editor for the selected trade or a new one. */
function FestivalTrades({
  festival,
  onSelectFestival,
}: {
  festival: FestivalListItem;
  onSelectFestival: (id: string) => void;
}) {
  const { selectedEnvironmentId } = useEnvironmentContext();
  const [creating, setCreating] = useState(false);
  const [creatingFrom, setCreatingFrom] = useState(selectedEnvironmentId);

  // Selecting a trade (here or in the header) while "New trade" is open switches to editing it.
  if (creatingFrom !== selectedEnvironmentId) {
    setCreatingFrom(selectedEnvironmentId);
    setCreating(false);
  }

  return (
    <div className="space-y-6 border-t border-gray-100 pt-6">
      <TradeList festivalId={festival.id} onNew={() => setCreating(true)} />
      <EnvironmentSettings
        festival={festival}
        mode={creating ? "new" : "edit"}
        onDone={() => {
          setCreating(false);
          // Stay on this festival after a trade is created or deleted.
          onSelectFestival(festival.id);
        }}
      />
    </div>
  );
}

/** A trade admin's view: their selected trade's editor, nothing else. */
function OwnTradeEditor({ tradeAdminIds }: { tradeAdminIds: string[] }) {
  const { selectedEnvironmentId, environments } = useEnvironmentContext();
  const trade = environments.find((environment) => environment.id === selectedEnvironmentId);

  if (!trade || !tradeAdminIds.includes(trade.id)) {
    return <p className="text-sm text-gray-500">Select your trade in the header to edit it.</p>;
  }

  return (
    <EnvironmentSettings
      // Edit mode reads only the festival id; the dates matter only for a new trade.
      festival={{ id: trade.festivalId, startDate: trade.startDate, endDate: trade.endDate }}
      mode="edit"
      onDone={() => {}}
    />
  );
}
