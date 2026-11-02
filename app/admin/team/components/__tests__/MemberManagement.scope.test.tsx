/**
 * @vitest-environment jsdom
 */
import React, { useEffect, useState } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

vi.mock("@/components/ui/Toast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));
vi.mock("@/components/features/Identity/ProfileDetailCard", () => ({
  ProfileDetailCard: () => null,
}));

const auth = { roles: ["envAdmin"] as string[], loading: false };
const env = { selectedEnvironmentId: "env-a" as string | null };

vi.mock("@/lib/auth-client", () => ({ useAuthSummary: () => auth }));
vi.mock("@/lib/contexts/EnvironmentContext", () => ({ useEnvironmentContext: () => env }));

// Runs the page's fetchFn like the real hook, without the cache provider.
vi.mock("@/lib/cache/useCache", () => ({
  useCache: ({ key, fetchFn, enabled = true }: any) => {
    const [data, setData] = useState<any>(null);
    useEffect(() => {
      if (enabled) fetchFn().then(setData);
    }, [key, enabled]);
    return { data, loading: false, error: null, refetch: vi.fn() };
  },
}));

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

import { MemberManagement } from "../MemberManagement";

describe("MemberManagement scope", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ data: [] }) });
  });

  it("a trade admin loads the selected trade's members", async () => {
    auth.roles = ["envAdmin"];
    env.selectedEnvironmentId = "env-a";
    render(<MemberManagement />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0][0]).toContain("environmentId=env-a");
  });

  it("the global admin loads every member", async () => {
    auth.roles = ["global"];
    env.selectedEnvironmentId = "env-a";
    render(<MemberManagement />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const url = fetchMock.mock.calls[0][0] as string;
    expect(url).toContain("includeInactive=true");
    expect(url).not.toContain("environmentId");
  });

  it("asks for a trade when a non-global admin has none selected", async () => {
    auth.roles = ["envAdmin"];
    env.selectedEnvironmentId = null;
    render(<MemberManagement />);
    expect(await screen.findByText("Select a trade in the header")).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
