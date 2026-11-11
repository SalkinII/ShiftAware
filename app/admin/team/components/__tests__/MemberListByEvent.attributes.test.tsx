/**
 * @vitest-environment jsdom
 */
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

vi.mock("@/components/ui/Toast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));
vi.mock("@/lib/api-errors", () => ({
  unwrapApiResponse: (d: any) => (d?.data !== undefined ? d.data : d),
}));
vi.mock("@/components/features/Identity/ProfileDetailCard", () => ({
  ProfileDetailCard: () => null,
}));
vi.mock("@/app/(routes)/app/identity/components/CreateProfileForm", () => ({
  CreateProfileForm: () => null,
}));
vi.mock("@/components/features/Team/PoolSearch", () => ({
  PoolSearch: ({ onPick }: any) => (
    <button onClick={() => onPick({ id: "m2", alias: "Bob" })}>Pick Bob</button>
  ),
}));
vi.mock("@/components/features/Identity/AttributeValueField", () => ({
  AttributeValueField: ({ attr, value, onChange }: any) => (
    <input
      aria-label={`value-${attr.name}`}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

const definitions = [
  { id: "d1", name: "license", label: "License", type: "TEXT", required: true },
  { id: "d2", name: "shirt", label: "Shirt size", type: "TEXT", required: false },
];

const fetchMock = vi.fn();
const calls = (pred: (url: string, init?: any) => boolean) =>
  fetchMock.mock.calls.filter(([url, init]) => pred(String(url), init));
const memberLoads = () =>
  calls((u, i) => u.includes("/api/members") && !i?.method && !u.includes("/attributes"));

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init?: any) => {
    const u = String(url);
    if (u.endsWith("/attributes") && u.includes("/api/environments/"))
      return { ok: true, json: async () => ({ data: definitions }) };
    if (init?.method === "POST") return { ok: true, json: async () => ({ data: {} }) };
    return { ok: true, json: async () => ({ data: [] }) };
  });
  vi.stubGlobal("fetch", fetchMock);
});

import { MemberListByEvent } from "../MemberListByEvent";

async function openPrompt() {
  render(<MemberListByEvent environmentId="evt-1" eventName="Test Event" />);
  await waitFor(() =>
    expect(calls((u) => u === "/api/environments/evt-1/attributes")).toHaveLength(1),
  );
  fireEvent.click(await screen.findByRole("button", { name: /add existing member/i }));
  fireEvent.click(await screen.findByText("Pick Bob"));
  return screen.findByText("Complete Your Profile");
}

describe("MemberListByEvent – attribute prompt after adding a member", () => {
  it("shows the shared AttributePromptModal, not an inline dialog", async () => {
    await openPrompt();
    expect(screen.getByText("Complete Your Profile")).toBeInTheDocument();
    expect(screen.queryByText(/Trade Attributes for/)).not.toBeInTheDocument();
    expect(screen.getByLabelText("value-license")).toBeInTheDocument();
    expect(screen.getByLabelText("value-shirt")).toBeInTheDocument();
  });

  it("closing the prompt skips saving and reloads members", async () => {
    await openPrompt();
    const before = memberLoads().length;
    fireEvent.click(screen.getByRole("button", { name: /^(cancel|skip)$/i }));
    await waitFor(() =>
      expect(screen.queryByText("Complete Your Profile")).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(memberLoads().length).toBeGreaterThan(before));
    expect(calls((u, i) => u.includes("/api/members/m2/attributes") && i?.method === "POST")).toHaveLength(0);
  });

  it("submitting posts each entered value and reloads members", async () => {
    await openPrompt();
    fireEvent.change(screen.getByLabelText("value-license"), { target: { value: "B2" } });
    fireEvent.change(screen.getByLabelText("value-shirt"), { target: { value: "L" } });
    const before = memberLoads().length;
    fireEvent.click(screen.getByRole("button", { name: /^(continue|save)/i }));

    await waitFor(() =>
      expect(calls((u, i) => u === "/api/members/m2/attributes" && i?.method === "POST")).toHaveLength(2),
    );
    const bodies = calls((u, i) => u === "/api/members/m2/attributes" && i?.method === "POST").map(
      ([, i]) => JSON.parse(i.body),
    );
    expect(bodies).toContainEqual({ environmentId: "evt-1", key: "license", value: "B2" });
    expect(bodies).toContainEqual({ environmentId: "evt-1", key: "shirt", value: "L" });
    await waitFor(() => expect(screen.queryByText("Complete Your Profile")).not.toBeInTheDocument());
    await waitFor(() => expect(memberLoads().length).toBeGreaterThan(before));
  });
});
