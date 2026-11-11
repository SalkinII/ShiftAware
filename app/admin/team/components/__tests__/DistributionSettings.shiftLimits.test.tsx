/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

vi.mock("@/lib/contexts/EnvironmentContext", () => ({
  useEnvironmentContext: () => ({
    selectedEnvironmentId: "evt-1",
    selectedEnvironment: { id: "evt-1", name: "Test Event", status: "ASSIGNING" },
  }),
}));
vi.mock("@/components/ui/Toast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));
vi.mock("@/components/features/AlgorithmResultsModal", () => ({
  AlgorithmResultsModal: () => null,
}));
vi.mock("@/lib/api-errors", () => ({
  unwrapApiResponse: (d: any) => (d?.data !== undefined ? d.data : d),
}));

import { DistributionSettings } from "../DistributionSettings";

let putBody: any;
let putResponse: any;

beforeEach(() => {
  putBody = undefined;
  putResponse = { ok: true, status: 200, json: async () => ({ data: {} }) };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "PUT") {
        putBody = JSON.parse(init.body as string);
        return putResponse;
      }
      if (String(url).endsWith("/config")) {
        return {
          ok: true,
          json: async () => ({
            data: { minShiftsPerPerson: 0, balanceThresholds: { minRestHours: 8 }, algorithmWeights: {}, allocationRules: [] },
          }),
        };
      }
      return { ok: true, json: async () => ({ data: [] }) };
    }),
  );
});

describe("DistributionSettings shift limits", () => {
  it("sends minShiftsPerPerson (0 survives) and omits max when empty", async () => {
    render(<DistributionSettings />);
    const min = (await screen.findByLabelText(/min shifts per person/i)) as HTMLInputElement;
    await waitFor(() => expect(min.value).toBe("0"));
    const max = screen.getByLabelText(/max shifts per person/i) as HTMLInputElement;
    expect(max.value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(putBody).toBeDefined());
    expect(putBody.minShiftsPerPerson).toBe(0);
    expect("maxShiftsPerPerson" in putBody.balanceThresholds).toBe(false);
  });

  it("shows the zod message under the min field on a 400", async () => {
    putResponse = {
      ok: false,
      status: 400,
      json: async () => ({
        message: "Request validation failed",
        details: [{ path: "minShiftsPerPerson", message: "Min shifts cannot exceed max shifts" }],
      }),
    };
    render(<DistributionSettings />);
    const min = (await screen.findByLabelText(/min shifts per person/i)) as HTMLInputElement;
    fireEvent.change(min, { target: { value: "6" } });
    fireEvent.change(screen.getByLabelText(/max shifts per person/i), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: /save/i }));
    expect(await screen.findByText("Min shifts cannot exceed max shifts")).toBeInTheDocument();
    expect(putBody.minShiftsPerPerson).toBe(6);
  });
});
