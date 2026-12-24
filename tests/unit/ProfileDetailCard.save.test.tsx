/**
 * @vitest-environment jsdom
 */
import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { ToastProvider } from "@/components/ui/Toast";
import { ProfileDetailCard } from "@/components/features/Identity/ProfileDetailCard";
import { apiFetch } from "@/lib/api/client";

vi.mock("@/lib/api/client", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/client")>("@/lib/api/client");
  return { ...actual, apiFetch: vi.fn() };
});

const mockedFetch = vi.mocked(apiFetch);

describe("ProfileDetailCard save", () => {
  beforeEach(() => {
    mockedFetch.mockReset();
    mockedFetch.mockResolvedValue({});
  });

  it("does not resend an unchanged reserved avatar when saving alias or attributes", async () => {
    const onUpdate = vi.fn().mockResolvedValue(undefined);
    render(
      <ToastProvider>
        <ProfileDetailCard
          member={{ id: "cmy1fm0sw000961lsrq6al23c", alias: "Bear", avatarId: "🐻" }}
          onClose={() => {}}
          editable
          onUpdate={onUpdate}
        />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(mockedFetch).toHaveBeenCalledTimes(1));
    expect(mockedFetch).toHaveBeenCalledWith("/api/members/cmy1fm0sw000961lsrq6al23c", {
      method: "PUT",
      body: { id: "cmy1fm0sw000961lsrq6al23c", alias: "Bear" },
    });
    await waitFor(() => expect(onUpdate).toHaveBeenCalled());
  });
});
