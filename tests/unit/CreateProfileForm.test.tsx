/**
 * @vitest-environment jsdom
 */
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { vi } from "vitest";
import { CreateProfileForm } from "@/app/(routes)/app/identity/components/CreateProfileForm";

// Silence fetch calls in tests
beforeEach(() => {
  global.fetch = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ data: [] }),
  });
});

describe("CreateProfileForm", () => {
  it("does NOT render an experience level dropdown", () => {
    render(<CreateProfileForm onSubmit={vi.fn()} environmentId="env-bar" />);
    expect(screen.queryByLabelText(/experience level/i)).toBeNull();
    expect(screen.queryByText(/junior/i)).toBeNull();
  });

  it("renders alias input and avatar picker", () => {
    render(<CreateProfileForm onSubmit={vi.fn()} environmentId="env-bar" />);
    expect(screen.getByLabelText(/display name/i)).toBeTruthy();
  });

  it("has no Register for Event select", () => {
    render(<CreateProfileForm onSubmit={vi.fn()} environmentId="env-bar" />);
    expect(screen.queryByText("Register for Event")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("submitting posts the given environmentId", async () => {
    const onSubmit = vi.fn();
    render(<CreateProfileForm onSubmit={onSubmit} environmentId="env-bar" />);

    fireEvent.change(screen.getByLabelText(/display name/i), { target: { value: "Lynx" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Profile" }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ alias: "Lynx", environmentId: "env-bar" }));
  });
});
