"use client";

import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import { formatEnvironmentDateRange, useEnvironmentContext } from "@/lib/contexts/EnvironmentContext";

/** The festival's trades. A click selects the trade in the shared header selection. */
export function TradeList({ festivalId, onNew }: { festivalId: string; onNew: () => void }) {
  const { environments, selectedEnvironmentId, setSelectedEnvironmentId } = useEnvironmentContext();
  const trades = environments.filter((environment) => environment.festivalId === festivalId);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-bold text-gray-900">Trades</h3>
        <Button type="button" variant="secondary" size="sm" onClick={onNew}>
          + New trade
        </Button>
      </div>
      {trades.length === 0 ? (
        <p className="text-sm text-gray-500">No trades yet.</p>
      ) : (
        <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
          {trades.map((trade) => {
            const selected = trade.id === selectedEnvironmentId;
            return (
              <li key={trade.id}>
                <button
                  type="button"
                  aria-current={selected ? "true" : undefined}
                  onClick={() => setSelectedEnvironmentId(trade.id)}
                  className={cn(
                    "flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm min-h-[44px]",
                    selected ? "bg-primary-50 text-primary-700" : "hover:bg-gray-50 text-gray-900",
                  )}
                >
                  <span className="font-medium">{trade.name}</span>
                  <span className="flex items-center gap-3 text-gray-500">
                    <span>{formatEnvironmentDateRange(trade.startDate, trade.endDate)}</span>
                    <span className="capitalize">{trade.status.replace(/_/g, " ").toLowerCase()}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
